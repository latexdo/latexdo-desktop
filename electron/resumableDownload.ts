import { createWriteStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { setTimeout as delay } from "node:timers/promises";
import type { ReadableStream as NodeReadableStream } from "node:stream/web";

export interface ResumableDownload {
  url: string;
  headers: Record<string, string>;
  /** Must not exist yet. The caller removes it when the download fails. */
  destination: string;
  maxBytes: number;
  /** Checks where redirects ended. */
  isTrustedUrl: (url: string) => boolean;
  onProgress?: (transferredBytes: number, totalBytes: number | null) => void;
  /** Give up on a connection that delivers nothing for this long. */
  stallMs?: number;
  /** Tries in a row that brought nothing new. */
  maxFruitlessAttempts?: number;
  retryDelayMs?: number;
}

/** A failure another try cannot change. */
class FinalDownloadError extends Error {}

function isDiskError(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException | null)?.code;
  return ["ENOSPC", "EACCES", "EPERM", "EROFS", "EEXIST", "EDQUOT"].includes(
    code ?? "",
  );
}

/**
 * Downloads a large file over a connection that may be slow or drop. There is
 * no limit on the total time, only on silence, and a dropped connection goes
 * on from the bytes already saved. The caller verifies the checksum.
 */
export async function downloadResumably(options: ResumableDownload): Promise<void> {
  const {
    destination,
    maxBytes,
    onProgress,
    stallMs = 60_000,
    maxFruitlessAttempts = 5,
    retryDelayMs = 2_000,
  } = options;
  let saved = 0;
  let fruitless = 0;
  // Ties the parts of one file together when the server replaces it midway.
  let validator: string | null = null;

  for (;;) {
    const before = saved;
    const controller = new AbortController();
    let stalled = false;
    const stall = setTimeout(() => {
      stalled = true;
      controller.abort();
    }, stallMs);
    try {
      const response: Response = await fetch(options.url, {
        headers: {
          ...options.headers,
          ...(saved ? { Range: `bytes=${saved}-` } : {}),
          ...(saved && validator ? { "If-Range": validator } : {}),
        },
        redirect: "follow",
        signal: controller.signal,
      });
      if (!response.ok) {
        const message = `Update installer download returned ${response.status}.`;
        const temporary =
          response.status >= 500 || [408, 429].includes(response.status);
        throw temporary ? new Error(message) : new FinalDownloadError(message);
      }
      if (!response.body) {
        throw new FinalDownloadError(
          "Update installer download did not include a response body.",
        );
      }
      if (!options.isTrustedUrl(response.url)) {
        throw new FinalDownloadError(
          "Update installer redirected to an untrusted host.",
        );
      }
      const resumed: boolean =
        response.status === 206 &&
        response.headers.get("content-range")?.startsWith(`bytes ${saved}-`) === true;
      if (response.status === 206 && !resumed) {
        throw new FinalDownloadError(
          "Update installer download returned the wrong part of the file.",
        );
      }
      // A server without ranges sends the whole file again.
      if (!resumed) saved = 0;
      const etag: string | null = response.headers.get("etag");
      validator = etag && !etag.startsWith("W/") ? etag : null;
      const length = Number.parseInt(response.headers.get("content-length") ?? "", 10);
      const totalBytes = length > 0 ? saved + length : null;
      if (totalBytes !== null && totalBytes > maxBytes) {
        throw new FinalDownloadError(
          "Update installer exceeds the maximum download size.",
        );
      }
      onProgress?.(saved, totalBytes);
      await pipeline(
        Readable.fromWeb(response.body as unknown as NodeReadableStream<Uint8Array>),
        new Transform({
          transform(chunk: Uint8Array, _encoding, callback) {
            stall.refresh();
            saved += chunk.byteLength;
            if (saved > maxBytes) {
              callback(
                new FinalDownloadError(
                  "Update installer exceeds the maximum download size.",
                ),
              );
              return;
            }
            onProgress?.(saved, totalBytes);
            callback(null, chunk);
          },
        }),
        createWriteStream(destination, {
          flags: resumed ? "a" : before === 0 && fruitless === 0 ? "wx" : "w",
        }),
      );
      if (totalBytes !== null && saved < totalBytes) {
        throw new Error("Update installer download ended early.");
      }
      return;
    } catch (error) {
      if (error instanceof FinalDownloadError || isDiskError(error)) throw error;
      // Count what reached the disk, not what was still on its way there.
      saved = await stat(destination).then(
        (file) => file.size,
        () => 0,
      );
      fruitless = saved > before ? 0 : fruitless + 1;
      if (fruitless >= maxFruitlessAttempts) {
        if (stalled) throw new Error("Update installer download timed out.");
        throw error;
      }
      await delay(retryDelayMs * Math.max(1, fruitless));
    } finally {
      clearTimeout(stall);
    }
  }
}
