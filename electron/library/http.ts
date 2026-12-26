/*
 * Every request the library makes goes through here: web addresses only,
 * a time limit, a size limit, and a plain user agent. No cookies or personal
 * details are sent; a contact address goes only where the person set one.
 */
import { createWriteStream } from "node:fs";
import { rename, unlink } from "node:fs/promises";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as NodeReadableStream } from "node:stream/web";

export type Fetch = typeof fetch;

export interface HttpOptions {
  fetch?: Fetch;
  userAgent: string;
}

const maxTextBytes = 8 * 1024 * 1024;
export const maxPdfBytes = 300 * 1024 * 1024;

export class HttpError extends Error {
  constructor(
    message: string,
    readonly status: number | null = null,
  ) {
    super(message);
  }
}

/** The service answered, but not the question: busy, or out of order. */
export function isUnanswered(error: unknown): boolean {
  if (!(error instanceof HttpError)) return false;
  return error.status === null || error.status === 429 || error.status >= 500;
}

/*
 * Services that refuse requests sent too quickly, and the pause each asks for
 * between two. Crossref counts a search as five lookups of a known DOI.
 */
function pauseFor(url: URL): number {
  if (url.hostname === "api.crossref.org")
    return url.pathname === "/works" ? 1000 : 200;
  return url.hostname === "export.arxiv.org" ? 3000 : 0;
}

const turns = new Map<string, Promise<void>>();

/** Runs one request at a time per slow service, with its pause in between. */
async function inTurn<T>(url: URL, pause: number, work: () => Promise<T>): Promise<T> {
  if (!pause) return work();
  const previous = turns.get(url.hostname) ?? Promise.resolve();
  const answer = previous.then(work);
  turns.set(
    url.hostname,
    answer.then(
      () => sleep(pause),
      () => sleep(pause),
    ),
  );
  return answer;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** http(s) addresses only, never files, data or app schemes. */
export function webUrl(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 4096) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** A page in the character set it names; older publishers do not use UTF-8. */
export function decodePage(bytes: Uint8Array, contentType: string): string {
  const head = Buffer.from(bytes.subarray(0, 2048)).toString("latin1");
  const named =
    /charset\s*=\s*["']?([\w.:-]+)/i.exec(contentType)?.[1] ??
    /<meta\b[^>]*\bcharset\s*=\s*["']?([\w.:-]+)/i.exec(head)?.[1] ??
    /^\s*<\?xml\b[^>]*\bencoding\s*=\s*["']([\w.:-]+)/i.exec(head)?.[1];
  try {
    return new TextDecoder(named ?? "utf-8").decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}

export class Http {
  constructor(private readonly options: HttpOptions) {}

  private get fetch(): Fetch {
    return this.options.fetch ?? fetch;
  }

  async request(
    url: string,
    init: { accept?: string; timeoutMs?: number; method?: string } = {},
  ): Promise<Response> {
    const safe = webUrl(url);
    if (!safe) throw new HttpError(`Not a web address: ${url}`);
    const address = new URL(safe);
    // Tests answer at once and have no limits.
    const pause = this.options.fetch ? 0 : pauseFor(address);
    const send = () => inTurn(address, pause, () => this.send(safe, init));
    const response = await send();
    if (response.status !== 429 && response.status !== 503) return response;
    const wanted = Number(response.headers.get("retry-after")) * 1000 || pause || 1000;
    if (wanted > 10_000) return response;
    void response.body?.cancel().catch(() => undefined);
    await sleep(this.options.fetch ? 0 : wanted);
    return send();
  }

  private async send(
    safe: string,
    init: { accept?: string; timeoutMs?: number; method?: string },
  ): Promise<Response> {
    try {
      return await this.fetch(safe, {
        method: init.method ?? "GET",
        redirect: "follow",
        headers: {
          accept: init.accept ?? "*/*",
          "user-agent": this.options.userAgent,
        },
        signal: AbortSignal.timeout(init.timeoutMs ?? 20_000),
      });
    } catch (error) {
      const reason =
        error instanceof Error && error.name === "TimeoutError"
          ? "took too long to answer"
          : "could not be reached";
      throw new HttpError(`${new URL(safe).hostname} ${reason}.`);
    }
  }

  async text(url: string, accept = "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5") {
    const response = await this.request(url, { accept });
    if (!response.ok) {
      throw new HttpError(
        `${new URL(url).hostname} answered HTTP ${response.status}.`,
        response.status,
      );
    }
    const contentType = response.headers.get("content-type") ?? "";
    const finalUrl = response.url || url;
    if (/application\/pdf/i.test(contentType)) {
      // Not text, however large: the caller sees what it is.
      void response.body?.cancel().catch(() => undefined);
      return { body: "", url: finalUrl, contentType };
    }
    const length = Number(response.headers.get("content-length") ?? 0);
    if (length > maxTextBytes) throw new HttpError("The page is too large.");
    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(await response.arrayBuffer());
    } catch {
      throw new HttpError(`${new URL(url).hostname} stopped answering.`);
    }
    if (bytes.length > maxTextBytes) throw new HttpError("The page is too large.");
    return { body: decodePage(bytes, contentType), url: finalUrl, contentType };
  }

  async json<T>(url: string, accept = "application/json"): Promise<T> {
    const { body } = await this.text(url, accept);
    try {
      return JSON.parse(body) as T;
    } catch {
      throw new HttpError(`${new URL(url).hostname} did not answer with JSON.`);
    }
  }

  /**
   * Whether the address really serves a PDF: its first bytes must be "%PDF".
   * Publishers often answer a PDF link with a login or cookie page instead.
   */
  async isPdf(url: string): Promise<{ ok: boolean; finalUrl: string }> {
    let response: Response;
    try {
      response = await this.request(url, {
        accept: "application/pdf,*/*;q=0.5",
        timeoutMs: 15_000,
      });
    } catch {
      return { ok: false, finalUrl: url };
    }
    const finalUrl = response.url || url;
    if (!response.ok || !response.body) {
      await response.body?.cancel().catch(() => undefined);
      return { ok: false, finalUrl };
    }
    const reader = response.body.getReader();
    try {
      let head = new Uint8Array(0);
      while (head.length < 1024) {
        const { done, value } = await reader.read();
        if (done || !value) break;
        const next = new Uint8Array(head.length + value.length);
        next.set(head);
        next.set(value, head.length);
        head = next;
      }
      return { ok: startsWithPdf(head), finalUrl };
    } catch {
      return { ok: false, finalUrl };
    } finally {
      await reader.cancel().catch(() => undefined);
    }
  }

  /** Downloads a PDF to `target` (written beside it first, then renamed). */
  async downloadPdf(
    url: string,
    target: string,
  ): Promise<{ size: number; finalUrl: string }> {
    const response = await this.request(url, {
      accept: "application/pdf,*/*;q=0.5",
      timeoutMs: 10 * 60_000,
    });
    if (!response.ok || !response.body) {
      throw new HttpError(
        `The PDF download answered HTTP ${response.status}.`,
        response.status,
      );
    }
    const declared = Number(response.headers.get("content-length") ?? 0);
    if (declared > maxPdfBytes) throw new HttpError("The PDF is larger than 300 MB.");
    const temporary = `${target}.${process.pid}.download`;
    let size = 0;
    let head = Buffer.alloc(0);
    try {
      await pipeline(
        Readable.fromWeb(response.body as unknown as NodeReadableStream<Uint8Array>),
        new Transform({
          transform(chunk: Buffer, _encoding, callback) {
            size += chunk.byteLength;
            if (size > maxPdfBytes) {
              callback(new HttpError("The PDF is larger than 300 MB."));
              return;
            }
            if (head.length < 8) head = Buffer.concat([head, chunk]).subarray(0, 8);
            callback(null, chunk);
          },
        }),
        createWriteStream(temporary, { mode: 0o644 }),
      );
      if (!startsWithPdf(head)) {
        throw new HttpError(
          "That address does not serve a PDF (a login page, perhaps).",
        );
      }
      await rename(temporary, target);
    } catch (error) {
      await unlink(temporary).catch(() => undefined);
      throw error;
    }
    return { size, finalUrl: response.url || url };
  }
}

export function startsWithPdf(bytes: Uint8Array): boolean {
  // Some servers send a few bytes (a BOM, whitespace) before the header.
  const text = Buffer.from(bytes.subarray(0, 1024)).toString("latin1");
  return /^[\s\S]{0,16}%PDF-/.test(text);
}
