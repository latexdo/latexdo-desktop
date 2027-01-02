// Extensions: small programs by other people, from latexdo/latexdo-extensions.
//
// An extension is one function from the files of a paper to an answer. It runs
// in a page of its own without internet, files or Node, so the worst it can do
// is answer nonsense. Nothing it answers is written before the person saw it.

import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { crc32, deflateRawSync } from "node:zlib";

export const extensionsWebsiteUrl = "https://latexdo.github.io/latexdo-extensions/";
export const extensionTimeLimitMs = 10_000;

const idPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const textFile =
  /\.(tex|ltx|bib|bbl|bst|cls|sty|tikz|pgf|csv|tsv|txt|md|json|dat|aux|log)$/i;
const maxTextBytes = 2e6;
const maxPaperBytes = 200e6;
const maxFiles = 5_000;

export interface ExtensionOption {
  id: string;
  label: string;
  type: "switch" | "text" | "choice" | "file";
  value?: string | boolean;
  choices?: string[];
  accept?: string[];
}

/** An extension as the window knows it: everything but its code. */
export interface PaperExtension {
  id: string;
  name: string;
  description: string;
  author: string;
  /** What is drawn inside its 24 × 24 line icon. */
  iconSvg: string;
  options: ExtensionOption[];
  support?: string;
}

interface StoredExtension extends PaperExtension {
  code: string;
}

export interface ExtensionNote {
  path: string;
  line: number;
  text: string;
}

export interface ExtensionAnswer {
  summary: string;
  notes: ExtensionNote[];
  edits: Record<string, string>;
  download?: { name: string; files: Record<string, string | true> };
}

/** An answer as the window shows it. */
export interface ExtensionRun {
  summary: string;
  notes: ExtensionNote[];
  /** `before` is null for a new file. */
  changes: Array<{ path: string; before: string | null; after: string }>;
  leftOut: string[];
  /** Something can be saved under this name. */
  saveName: string | null;
  /** The changes are for the paper itself. */
  canApply: boolean;
}

export interface ExtensionPaper {
  main: string;
  files: Array<{ path: string; size: number; text?: string }>;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown, most: number): value is string =>
  typeof value === "string" && value.trim() !== "" && value.length <= most;

function readOption(value: unknown): ExtensionOption | null {
  if (!isRecord(value) || !isText(value.id, 40) || !isText(value.label, 40))
    return null;
  const { id, label, type } = value;
  if (type !== "switch" && type !== "text" && type !== "choice" && type !== "file")
    return null;
  const texts = (list: unknown) =>
    Array.isArray(list)
      ? list.filter((each): each is string => isText(each, 60))
      : undefined;
  const choices = texts(value.choices);
  if (type === "choice" && !choices?.length) return null;
  const accept = texts(value.accept);
  return {
    id,
    label,
    type,
    ...(typeof value.value === (type === "switch" ? "boolean" : "string")
      ? { value: value.value as string | boolean }
      : {}),
    ...(type === "choice" ? { choices } : {}),
    ...(type === "file" && accept ? { accept } : {}),
  };
}

/** The extensions of a catalog. One that is not right is left out. */
export function readCatalog(value: unknown): StoredExtension[] {
  if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.extensions))
    throw new Error("The list of extensions could not be read.");
  const found = new Map<string, StoredExtension>();
  for (const each of value.extensions) {
    if (
      !isRecord(each) ||
      !isText(each.id, 60) ||
      !idPattern.test(each.id) ||
      !isText(each.name, 30) ||
      !isText(each.description, 100) ||
      !isText(each.author, 39) ||
      !isText(each.iconSvg, 10_000) ||
      !isText(each.code, 100_000) ||
      createHash("sha256").update(each.code).digest("hex") !== each.sha256
    )
      continue;
    const options = (Array.isArray(each.options) ? each.options : []).map(readOption);
    if (options.includes(null)) continue;
    found.set(each.id, {
      id: each.id,
      name: each.name,
      description: each.description,
      author: each.author,
      iconSvg: each.iconSvg,
      options: options as ExtensionOption[],
      ...(isText(each.support, 300) && each.support.startsWith("https://")
        ? { support: each.support }
        : {}),
      code: each.code,
    });
  }
  return [...found.values()];
}

const withoutCode = ({ code: _code, ...rest }: StoredExtension): PaperExtension => rest;

/** Fetches the catalog, and keeps a copy so that extensions also work offline. */
export function createExtensionStore(options: {
  copyPath: () => string;
  fetchCatalog: () => Promise<unknown>;
}) {
  let known: StoredExtension[] | null = null;
  const saved = async () => {
    try {
      return readCatalog(JSON.parse(await readFile(options.copyPath(), "utf8")));
    } catch {
      return null;
    }
  };
  return {
    async list(): Promise<PaperExtension[]> {
      try {
        const catalog = await options.fetchCatalog();
        known = readCatalog(catalog);
        await mkdir(path.dirname(options.copyPath()), { recursive: true });
        await writeFile(options.copyPath(), JSON.stringify(catalog), "utf8").catch(
          () => undefined,
        );
      } catch (error) {
        known ??= await saved();
        if (!known) throw error;
      }
      return known.map(withoutCode);
    },
    async get(id: string): Promise<StoredExtension> {
      known ??= await saved();
      const extension = known?.find((each) => each.id === id);
      if (!extension) throw new Error("This extension is no longer available.");
      return extension;
    },
  };
}

/** The files of a paper. `places` says where each one is on the disk. */
export async function readPaperFolder(
  root: string,
  main: string,
): Promise<{ paper: ExtensionPaper; places: Map<string, string> }> {
  const places = new Map<string, string>();
  const files: ExtensionPaper["files"] = [];
  let total = 0;
  const add = async (relative: string, place: string) => {
    const { size } = await stat(place);
    total += size;
    if (total > maxPaperBytes || files.length >= maxFiles)
      throw new Error("This folder is too large for extensions.");
    places.set(relative, place);
    files.push({
      path: relative,
      size,
      ...(textFile.test(relative) && size < maxTextBytes
        ? { text: await readFile(place, "utf8") }
        : {}),
    });
  };
  const walk = async (folder: string) => {
    const entries = await readdir(path.join(root, folder), { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
      const relative = folder ? `${folder}/${entry.name}` : entry.name;
      if (entry.isDirectory()) await walk(relative);
      // A link could lead out of the paper.
      else if (entry.isFile()) await add(relative, path.join(root, relative));
    }
  };
  await walk("");
  if (!places.has(main)) throw new Error("Open the paper's main .tex file first.");

  // LatexDo compiles out of sight, and so the references are not in the folder.
  const bbl = main.replace(/\.[^.]+$/, ".bbl");
  const built = places.has(bbl) ? null : await newestBuilt(root, path.basename(bbl));
  if (built) await add(bbl, built);
  files.sort((a, b) => (a.path < b.path ? -1 : 1));
  return { paper: { main, files }, places };
}

async function newestBuilt(root: string, name: string): Promise<string | null> {
  const folder = path.join(root, ".latexdo", "build");
  const jobs = await readdir(folder).catch(() => []);
  const found = await Promise.all(
    jobs.map(async (job) => {
      const place = path.join(folder, job, name);
      const made = await stat(place).catch(() => null);
      return made?.isFile() ? { place, time: made.mtimeMs } : null;
    }),
  );
  return (
    found.filter((each) => each !== null).sort((a, b) => b.time - a.time)[0]?.place ??
    null
  );
}

/** True for a path that stays inside the paper, and out of hidden folders. */
export function isPaperPath(value: string): boolean {
  return (
    value.length > 0 &&
    value.length < 500 &&
    !/^[A-Za-z]:|[\\:\0-\x1f]/.test(value) &&
    value.split("/").every((part) => part !== "" && !part.startsWith("."))
  );
}

/** Takes only what an extension may answer with. */
export function readAnswer(value: unknown, paper: ExtensionPaper): ExtensionAnswer {
  const wrong = () => new Error("The extension gave an answer LatexDo cannot use.");
  if (!isRecord(value) || typeof value.summary !== "string") throw wrong();
  const known = new Set(paper.files.map((file) => file.path));
  const files = (list: unknown, copies: boolean): Record<string, string | true> => {
    if (list === undefined || list === null) return {};
    if (!isRecord(list)) throw wrong();
    for (const [name, text] of Object.entries(list)) {
      const copied = copies && text === true && known.has(name);
      if (!isPaperPath(name) || (typeof text !== "string" && !copied)) throw wrong();
    }
    return list as Record<string, string | true>;
  };
  const download = isRecord(value.download) ? value.download : null;
  return {
    summary: value.summary.slice(0, 500),
    notes: (Array.isArray(value.notes) ? value.notes : [])
      .filter((note) => isRecord(note) && typeof note.text === "string")
      .slice(0, 500)
      .map((note) => ({
        path: known.has(note.path) ? note.path : "",
        line: Number.isInteger(note.line) && note.line > 0 ? note.line : 0,
        text: note.text.slice(0, 500),
      })),
    edits: files(value.edits, false) as Record<string, string>,
    ...(download
      ? {
          download: {
            name:
              (typeof download.name === "string" ? download.name : "")
                .replace(/[^\w.-]+/g, "-")
                .replace(/^[.-]+/, "") || "paper.zip",
            files: files(download.files, true),
          },
        }
      : {}),
  };
}

export function describeRun(
  answer: ExtensionAnswer,
  paper: ExtensionPaper,
): ExtensionRun {
  const before = new Map(paper.files.map((file) => [file.path, file.text ?? ""]));
  const { download, edits } = answer;
  const changes = Object.entries({ ...download?.files, ...edits }).flatMap(
    ([name, after]) =>
      after === true || after === before.get(name)
        ? []
        : [{ path: name, before: before.get(name) ?? null, after }],
  );
  return {
    summary: answer.summary,
    notes: answer.notes,
    changes,
    leftOut: download
      ? [...before.keys()].filter((name) => !(name in download.files))
      : [],
    saveName: download ? download.name : null,
    canApply: changes.some(({ path: name }) => name in edits),
  };
}

/** A .zip, or the file itself when the download is a single other file. */
export async function packDownload(
  download: NonNullable<ExtensionAnswer["download"]>,
  places: ReadonlyMap<string, string>,
): Promise<Buffer> {
  const files = await Promise.all(
    Object.entries(download.files).map(
      async ([name, text]) =>
        [
          name,
          text === true ? await readFile(places.get(name)!) : Buffer.from(text, "utf8"),
        ] as const,
    ),
  );
  if (files.length === 1 && !/\.zip$/i.test(download.name)) return files[0]![1];
  const parts: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const [name, bytes] of files) {
    const nameBytes = Buffer.from(name, "utf8");
    const packed = deflateRawSync(bytes);
    const head = Buffer.alloc(26);
    // Version, UTF-8 names, deflate, and a fixed date: 1 January 2026.
    [20, 0x0800, 8, 0, 0x5c21].forEach((each, at) => head.writeUInt16LE(each, at * 2));
    head.writeUInt32LE(crc32(bytes), 10);
    head.writeUInt32LE(packed.length, 14);
    head.writeUInt32LE(bytes.length, 18);
    head.writeUInt16LE(nameBytes.length, 22);
    const place = Buffer.alloc(14);
    place.writeUInt32LE(offset, 10);
    parts.push(Buffer.from("PK\x03\x04", "latin1"), head, nameBytes, packed);
    directory.push(Buffer.from("PK\x01\x02\x14\x00", "latin1"), head, place, nameBytes);
    offset += 30 + nameBytes.length + packed.length;
  }
  const end = Buffer.alloc(22);
  end.write("PK\x05\x06", "latin1");
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(
    directory.reduce((sum, part) => sum + part.length, 0),
    12,
  );
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, ...directory, end]);
}
