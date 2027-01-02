// @vitest-environment node
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { downloadResumably, type ResumableDownload } from "./resumableDownload.js";

const content = Buffer.alloc(300_000, "LatexDo installer ");
type Handler = (
  request: IncomingMessage,
  response: ServerResponse,
  attempt: number,
) => void;

describe("downloadResumably", () => {
  let directory = "";
  let destination = "";
  let stop: () => void = () => undefined;
  let ranges: (string | undefined)[] = [];

  beforeEach(async () => {
    directory = await mkdtemp(path.join(os.tmpdir(), "latexdo-download-"));
    destination = path.join(directory, "installer.download");
    ranges = [];
  });
  afterEach(async () => {
    stop();
    await rm(directory, { recursive: true, force: true });
  });

  async function download(handler: Handler, extra: Partial<ResumableDownload> = {}) {
    const server = createServer((request, response) => {
      ranges.push(request.headers.range);
      handler(request, response, ranges.length);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    stop = () => {
      server.closeAllConnections();
      server.close();
    };
    await downloadResumably({
      url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/file`,
      headers: {},
      destination,
      maxBytes: 1_000_000,
      isTrustedUrl: () => true,
      // Long enough for a busy computer to answer: only real silence is a stall.
      stallMs: 1000,
      retryDelayMs: 5,
      ...extra,
    });
  }

  function sendFrom(response: ServerResponse, start: number, end = content.length) {
    response.writeHead(start ? 206 : 200, {
      "Content-Length": content.length - start,
      ...(start
        ? {
            "Content-Range": `bytes ${start}-${content.length - 1}/${content.length}`,
          }
        : {}),
    });
    response.write(content.subarray(start, end));
  }
  const startOf = (request: IncomingMessage) =>
    Number(/bytes=(\d+)-/.exec(request.headers.range ?? "")?.[1] ?? 0);

  it("goes on after dropped and silent connections", async () => {
    const totals: (number | null)[] = [];
    await download(
      (request, response, attempt) => {
        const start = startOf(request);
        if (attempt === 1) {
          sendFrom(response, start, 100_000);
          setTimeout(() => response.destroy(), 40);
        } else if (attempt === 2) {
          sendFrom(response, start, start + 50_000);
        } else {
          sendFrom(response, start);
          response.end();
        }
      },
      { onProgress: (_transferred, total) => totals.push(total) },
    );
    expect(await readFile(destination)).toEqual(content);
    expect(ranges[0]).toBeUndefined();
    expect(ranges.slice(1).every((range) => /^bytes=[1-9]\d*-$/.test(range!))).toBe(
      true,
    );
    expect(new Set(totals)).toEqual(new Set([content.length]));
  });

  it("does not limit the total time while bytes arrive", async () => {
    // Takes longer than the limit on silence, and is never silent that long.
    const startedAt = performance.now();
    await download((_request, response) => {
      response.writeHead(200, { "Content-Length": 15 });
      let sent = 0;
      const timer = setInterval(() => {
        response.write("x");
        if (++sent === 15) {
          clearInterval(timer);
          response.end();
        }
      }, 80);
    });
    expect(performance.now() - startedAt).toBeGreaterThan(1000);
    expect(await readFile(destination, "utf8")).toBe("x".repeat(15));
  });

  it("starts over when the server sends the whole file again", async () => {
    await download((_request, response, attempt) => {
      sendFrom(response, 0, attempt === 1 ? 100_000 : undefined);
      if (attempt === 1) setTimeout(() => response.destroy(), 40);
      else response.end();
    });
    expect(await readFile(destination)).toEqual(content);
  });

  it("gives up when nothing arrives any more", async () => {
    await expect(
      download(() => undefined, { maxFruitlessAttempts: 2 }),
    ).rejects.toThrow("timed out");
    expect(ranges).toHaveLength(2);
    stop();
    await expect(
      download((_request, response) => response.writeHead(503).end(), {
        maxFruitlessAttempts: 2,
      }),
    ).rejects.toThrow("503");
  });

  it("stops at once when another try cannot help", async () => {
    const reject = async (
      handler: Handler,
      message: string,
      extra?: Partial<ResumableDownload>,
    ) => {
      ranges = [];
      await expect(download(handler, extra)).rejects.toThrow(message);
      expect(ranges).toHaveLength(1);
      stop();
    };
    await reject((_request, response) => response.writeHead(404).end(), "404");
    await reject((_request, response) => {
      response.writeHead(206, { "Content-Range": "bytes 5-9/10" }).end("hello");
    }, "wrong part");
    const chunked: Handler = (_request, response) => response.end(content);
    await reject(chunked, "maximum download size", { maxBytes: 1_000 });
    await reject(
      (_request, response) => {
        response.write(content);
        response.end();
      },
      "maximum download size",
      { maxBytes: 1_000 },
    );
    await reject(chunked, "untrusted host", { isTrustedUrl: () => false });
    await rm(destination, { force: true });
    await writeFile(destination, "someone else's file");
    await reject(chunked, "EEXIST");
  });
});
