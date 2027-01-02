/*
 * The LaTeX its authors gave to arXiv, for a PDF that came from there: the real
 * source beats anything rebuilt from the page.
 */
import { mkdir, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { cleanArxiv } from "./library/identifiers.js";

const maxDownload = 100 * 1024 * 1024;
const maxUnpacked = 400 * 1024 * 1024;
const maxFiles = 3000;

export interface SourceFile {
  /** Relative, with forward slashes, and never outside the folder. */
  path: string;
  data: Uint8Array;
}

/**
 * The arXiv ID a PDF names: in its file name as arXiv gives it, or in the stamp
 * down the margin of its first page.
 */
export function arxivIdOf(fileName: string, firstPage: string): string | null {
  const named = /^(\d{4}\.\d{4,5}(?:v\d+)?)(?: ?\(\d+\))?\.pdf$/i.exec(fileName)?.[1];
  // The stamp is "arXiv:1706.03762v7 [cs.CL] 2 Aug 2023". The bracket sets it
  // apart from an arXiv paper that is only cited.
  const stamp = /arXiv:\s*(\S+?v\d+)\s*\[[\w.-]+\]/i.exec(firstPage)?.[1];
  const id = named ?? stamp;
  const known = id ? cleanArxiv(`arXiv:${id}`) : "";
  if (!id || !known) return null;
  // The source of this version: a later one can be another paper.
  return known.replace(/v\d+$/i, "") + (/v\d+$/i.exec(id)?.[0].toLowerCase() ?? "");
}

/** A path from an archive that stays inside the folder it is unpacked in. */
export function safeEntryPath(name: string): string | null {
  const parts = name.split("/").filter((part) => part && part !== ".");
  const bad = (part: string) =>
    part === ".." ||
    part.startsWith(".") ||
    /[\\:*?"<>|]/.test(part) ||
    [...part].some((letter) => letter < " ") ||
    // A project's own build settings are programs, not text.
    /^latexmkrc$/i.test(part);
  if (!parts.length || name.startsWith("/") || parts.some(bad)) return null;
  return parts.join("/");
}

const text = (bytes: Uint8Array) =>
  Buffer.from(bytes).toString("utf8").split("\0", 1)[0];

/** The plain files of a tar archive. Links and devices are left out. */
export function untar(data: Uint8Array): SourceFile[] {
  const files: SourceFile[] = [];
  let longName = "";
  for (let at = 0; at + 512 <= data.length; ) {
    const header = data.subarray(at, at + 512);
    if (header.every((byte) => byte === 0)) break;
    const size = Number.parseInt(text(header.subarray(124, 136)).trim() || "0", 8);
    if (!Number.isSafeInteger(size) || size < 0 || at + 512 + size > data.length)
      throw new Error("The source on arXiv is damaged.");
    const kind = String.fromCharCode(header[156]);
    const content = data.subarray(at + 512, at + 512 + size);
    const prefix = text(header.subarray(257, 263)).startsWith("ustar")
      ? text(header.subarray(345, 500))
      : "";
    const shortName = text(header.subarray(0, 100));
    const name = longName || (prefix ? `${prefix}/${shortName}` : shortName);
    if (kind === "L") longName = text(content);
    else if (kind === "x")
      longName = /(?:^|\n)\d+ path=([^\n]+)\n/.exec(text(content))?.[1] ?? "";
    else {
      longName = "";
      const safe = safeEntryPath(name);
      if ((kind === "0" || kind === "\0") && safe && !name.endsWith("/")) {
        files.push({ path: safe, data: content });
        if (files.length > maxFiles)
          throw new Error("The source on arXiv has too many files.");
      }
    }
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
}

/** The file that is the paper, among a project's .tex files. */
export function mainTexFile(files: SourceFile[]): string | null {
  const candidates = files
    .filter((file) => /\.(?:tex|ltx)$/i.test(file.path))
    .map((file) => ({ path: file.path, text: Buffer.from(file.data).toString("utf8") }))
    .filter((file) => /^[^%\n]*\\document(?:class|style)\b/m.test(file.text));
  const score = (file: { path: string; text: string }) =>
    (/\\begin\s*\{document\}/.test(file.text) ? 4 : 0) +
    (/\\begin\s*\{abstract\}|\\maketitle|\\title\b/.test(file.text) ? 2 : 0) +
    (/^(?:main|paper|ms|article)\.tex$/i.test(file.path) ? 1 : 0) -
    file.path.split("/").length;
  return candidates.sort((a, b) => score(b) - score(a))[0]?.path ?? null;
}

/** What arXiv sends: a tar archive, or a paper that is a single file. */
export function sourceFiles(download: Uint8Array): SourceFile[] {
  const start = Buffer.from(download.subarray(0, 5)).toString("latin1");
  // Some authors gave arXiv only a PDF.
  if (start === "%PDF-") return [];
  const data =
    download[0] === 0x1f && download[1] === 0x8b
      ? new Uint8Array(gunzipSync(download, { maxOutputLength: maxUnpacked }))
      : download;
  const isTar = data.length > 512 && text(data.subarray(257, 263)).startsWith("ustar");
  if (isTar) return untar(data);
  return /\\document(?:class|style)\b/.test(Buffer.from(data).toString("utf8"))
    ? [{ path: "main.tex", data }]
    : [];
}

/** Null when arXiv has no LaTeX for the paper. Throws when it cannot be asked. */
export async function fetchArxivSource(
  id: string,
  userAgent: string,
): Promise<{ files: SourceFile[]; main: string } | null> {
  const response = await fetch(`https://export.arxiv.org/e-print/${id}`, {
    headers: { "User-Agent": userAgent },
    signal: AbortSignal.timeout(60_000),
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`arXiv answered ${response.status}.`);
  if (Number(response.headers.get("content-length") ?? 0) > maxDownload) return null;
  const files = sourceFiles(new Uint8Array(await response.arrayBuffer()));
  const main = mainTexFile(files);
  return main ? { files, main } : null;
}

/** Writes the files into an empty folder that LatexDo just made. */
export async function writeSource(folder: string, files: SourceFile[]): Promise<void> {
  if ((await readdir(folder)).length) throw new Error("The new folder is not empty.");
  for (const file of files) {
    const target = path.join(folder, ...file.path.split("/"));
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, file.data, { flag: "wx" });
  }
}
