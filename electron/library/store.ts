/*
 * The library on disk: one JSON file (library.json, with the previous version
 * kept as library.json.bak) and a storage folder holding the PDFs a person
 * chose to keep a copy of, one folder per attachment (storage/<id>/<file>),
 * the layout Zotero uses so files never clash by name.
 *
 * Every change is written atomically (temporary file, then rename) and in
 * order; listeners hear about each change so the window stays current.
 */
import { createHash, randomInt } from "node:crypto";
import { createReadStream } from "node:fs";
import {
  copyFile,
  mkdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { baseCitationKey, uniqueCitationKey, validCitationKey } from "./citekey.js";
import { DuplicateIndex, findDuplicate } from "./duplicates.js";
import { cleanArxiv, cleanDoi, cleanIsbn } from "./identifiers.js";
import { normalizeDate, normalizePages } from "./text.js";
import {
  annotationColors,
  creatorRoles,
  editableFields,
  itemTypes,
  mainLibraryId,
  type Annotation,
  type Attachment,
  type AttachmentKind,
  type Collection,
  type Creator,
  type Item,
  type ItemChanges,
  type ItemDraft,
  type ItemMove,
  type ItemType,
  type LibraryInfo,
  type LibrarySettings,
  type LibrarySnapshot,
  readThrough,
  type Reading,
} from "./types.js";

// 2: several libraries, highlights and reading progress.
const schemaVersion = 2;
const idAlphabet = "23456789ABCDEFGHIJKLMNPQRSTUVWXYZ";
const maxItems = 100_000;
const maxAnnotations = 5000;
const maxLibraries = 200;

export function newId(): string {
  let id = "";
  for (let index = 0; index < 8; index += 1)
    id += idAlphabet[randomInt(idAlphabet.length)];
  return id;
}

function text(value: unknown, max: number): string {
  return typeof value === "string"
    ? value
        // NUL bytes would end strings early in other tools reading the file.
        // eslint-disable-next-line no-control-regex
        .replace(/\u0000/g, "")
        .trim()
        .slice(0, max)
    : "";
}

function cleanCreators(value: unknown): Creator[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 1000).flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const record = entry as Record<string, unknown>;
    const role = creatorRoles.includes(record.role as Creator["role"])
      ? (record.role as Creator["role"])
      : "author";
    const literal = text(record.literal, 300);
    const family = text(record.family, 200);
    const given = text(record.given, 200);
    if (literal) return [{ role, family: "", given: "", literal }];
    return family || given
      ? [{ role, family: family || given, given: family ? given : "" }]
      : [];
  });
}

function cleanTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((tag) => text(tag, 100)).filter(Boolean))].slice(0, 200);
}

/**
 * Documents only: attachments are opened with the system's default app, so a
 * program or script must never be one.
 */
export const documentExtensions = new Set([
  "pdf",
  "epub",
  "djvu",
  "ps",
  "txt",
  "md",
  "tex",
  "bib",
  "html",
  "htm",
  "doc",
  "docx",
  "odt",
  "rtf",
  "ppt",
  "pptx",
  "odp",
  "xls",
  "xlsx",
  "ods",
  "csv",
  "png",
  "jpg",
  "jpeg",
  "gif",
  "svg",
  "webp",
  "tif",
  "tiff",
]);

export function isDocument(filePath: string): boolean {
  return documentExtensions.has(path.extname(filePath).slice(1).toLowerCase());
}

/** Most systems allow 255 bytes; this leaves room for a temporary suffix. */
const maxFileNameBytes = 200;

/** A safe file name on every system. Long names are cut before the extension. */
export function safeFileName(name: string): string {
  const cleaned = name
    .normalize("NFC")
    // Control characters are not allowed in file names on every system.
    // eslint-disable-next-line no-control-regex
    .replace(/[/\\?%*:|"<>\u0000-\u001f]/g, "-")
    .replace(/^[.\s]+|[.\s]+$/g, "")
    // Names Windows keeps for devices, whatever their extension.
    .replace(/^(?=(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$))/i, "_");
  const extension = /\.[a-z0-9]{1,10}$/i.exec(cleaned)?.[0] ?? "";
  let base = "";
  let bytes = extension.length;
  for (const character of cleaned.slice(0, cleaned.length - extension.length)) {
    bytes += Buffer.byteLength(character);
    if (bytes > maxFileNameBytes) break;
    base += character;
  }
  return `${base.trimEnd()}${extension}` || "file.pdf";
}

/**
 * Puts a finished temporary file in place. On Windows another program, often
 * the antivirus, can hold the old file for a moment, so it is tried again.
 */
export async function replaceFile(temporary: string, target: string): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await rename(temporary, target);
    } catch (error) {
      const { code } = error as NodeJS.ErrnoException;
      if (attempt === 6 || !["EPERM", "EACCES", "EBUSY"].includes(code ?? ""))
        throw error;
      await new Promise((resolve) => setTimeout(resolve, attempt * 40));
    }
  }
}

const isId = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Z0-9]{8}$/.test(value);

function number(value: unknown, min: number, max: number): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(max, Math.max(min, value))
    : min;
}

const maxPages = 100_000;

export function cleanReading(value: unknown, now: string): Reading | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const pages = Math.round(number(record.pages, 0, maxPages));
  if (!pages) return null;
  const body = Math.round(number(record.body, 0, pages));
  return {
    ...(body ? { body } : {}),
    page: Math.round(number(record.page, 1, pages)),
    offset: number(record.offset, 0, 1),
    pages,
    seen: Array.isArray(record.seen)
      ? [...new Set(record.seen as unknown[])]
          .filter(
            (page): page is number =>
              Number.isInteger(page) && Number(page) >= 1 && Number(page) <= pages,
          )
          .sort((a, b) => a - b)
      : [],
    openedAt: text(record.openedAt, 40) || now,
  };
}

export function cleanAnnotation(value: unknown, now: string): Annotation | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const quote = text(record.quote, 5000);
  const comment = text(record.comment, 20_000);
  if (!isId(record.attachmentId) || !(quote || comment)) return null;
  return {
    id: isId(record.id) ? record.id : newId(),
    attachmentId: record.attachmentId,
    page: Math.round(number(record.page, 1, maxPages)),
    color:
      annotationColors.find((color) => color === record.color) ?? annotationColors[0],
    quote,
    comment,
    rects: Array.isArray(record.rects)
      ? record.rects.slice(0, 500).flatMap((entry: unknown) => {
          if (!entry || typeof entry !== "object") return [];
          const rect = entry as Record<string, unknown>;
          return [
            {
              x: number(rect.x, 0, 1),
              y: number(rect.y, 0, 1),
              width: number(rect.width, 0, 1),
              height: number(rect.height, 0, 1),
            },
          ];
        })
      : [],
    createdAt: text(record.createdAt, 40) || now,
    modifiedAt: text(record.modifiedAt, 40) || now,
  };
}

function cleanAttachment(value: unknown): Attachment | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const kind = (["link", "stored", "file"] as const).find(
    (entry) => entry === record.kind,
  );
  if (!kind) return null;
  const attachment: Attachment = {
    id: /^[A-Z0-9]{8}$/.test(String(record.id)) ? String(record.id) : newId(),
    kind,
    title: text(record.title, 300) || "PDF",
    contentType: text(record.contentType, 100) || "application/pdf",
    source:
      (["doi", "url", "oa", "arxiv", "pmc", "user"] as const).find(
        (entry) => entry === record.source,
      ) ?? "user",
    addedAt: text(record.addedAt, 40) || new Date().toISOString(),
  };
  const url = text(record.url, 4096);
  if (url) attachment.url = url;
  const filePath = text(record.path, 4096);
  if (filePath) attachment.path = filePath;
  if (typeof record.size === "number" && Number.isFinite(record.size))
    attachment.size = record.size;
  if (
    record.version === "submittedVersion" ||
    record.version === "acceptedVersion" ||
    record.version === "publishedVersion"
  ) {
    attachment.version = record.version;
  }
  const reading = cleanReading(record.reading, attachment.addedAt);
  if (reading) attachment.reading = reading;
  if (kind === "link" && !attachment.url) return null;
  if (kind !== "link" && !attachment.path) return null;
  // Stored files live in the storage folder: a relative path, no climbing out.
  if (
    kind === "stored" &&
    (path.isAbsolute(attachment.path!) ||
      attachment.path!.split(/[\\/]/).includes(".."))
  ) {
    return null;
  }
  return attachment;
}

/** Any record (from disk, an import, the window) → a valid item. */
export function sanitizeItem(
  raw: unknown,
  now = new Date().toISOString(),
): Item | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  const type: ItemType = itemTypes.includes(record.type as ItemType)
    ? (record.type as ItemType)
    : "other";
  const item: Item = {
    id: /^[A-Z0-9]{8}$/.test(String(record.id)) ? String(record.id) : newId(),
    libraryId: isId(record.libraryId) ? record.libraryId : mainLibraryId,
    type,
    title: text(record.title, 1000),
    creators: cleanCreators(record.creators),
    date: normalizeDate(text(record.date, 40)),
    containerTitle: text(record.containerTitle, 500),
    volume: text(record.volume, 40),
    issue: text(record.issue, 40),
    pages: normalizePages(text(record.pages, 60)),
    publisher: text(record.publisher, 300),
    place: text(record.place, 200),
    edition: text(record.edition, 40),
    doi: cleanDoi(text(record.doi, 300)),
    isbn: cleanIsbn(text(record.isbn, 40)),
    issn: text(record.issn, 40),
    arxiv: cleanArxiv(`arXiv:${text(record.arxiv, 60)}`),
    pmid: /^\d{1,9}$/.test(text(record.pmid, 20)) ? text(record.pmid, 20) : "",
    url: text(record.url, 4096),
    abstract: text(record.abstract, 20_000),
    language: text(record.language, 30),
    note: text(record.note, 20_000),
    tags: cleanTags(record.tags),
    collections: cleanTags(record.collections),
    citationKey: validCitationKey(text(record.citationKey, 120))
      ? text(record.citationKey, 120)
      : "",
    attachments: Array.isArray(record.attachments)
      ? record.attachments
          .slice(0, 100)
          .map(cleanAttachment)
          .filter((entry): entry is Attachment => Boolean(entry))
      : [],
    annotations: Array.isArray(record.annotations)
      ? record.annotations
          .slice(0, maxAnnotations)
          .map((entry) => cleanAnnotation(entry, now))
          .filter((entry): entry is Annotation => Boolean(entry))
      : [],
    finishedAt: text(record.finishedAt, 40),
    addedAt: text(record.addedAt, 40) || now,
    modifiedAt: text(record.modifiedAt, 40) || now,
    deleted: record.deleted === true,
    source: text(record.source, 60),
  };
  return item;
}

/** Of the first `size` bytes: information added at the end does not count. */
async function fileHash(file: string, size: number): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file, { end: Math.max(0, size - 1) }))
    hash.update(chunk as Buffer);
  return hash.digest("hex");
}

/** Throws on anything that is not a saved library, valid JSON or not. */
function readLibrary(raw: string): Record<string, unknown> {
  const parsed = JSON.parse(raw) as Record<string, unknown> | null;
  if (!Array.isArray(parsed?.items) && typeof parsed?.schemaVersion !== "number")
    throw new Error("Not a library file.");
  return parsed!;
}

export interface StoreOptions {
  /** Where library.json and storage/ live. */
  directory: string;
  citationKeyPattern?: () => LibrarySettings["citationKeyPattern"];
  now?: () => Date;
}

export class LibraryStore {
  private items: Item[] = [];
  private collections: Collection[] = [];
  private libraries: LibraryInfo[] = [{ id: mainLibraryId, name: "My library" }];
  private writing: Promise<void> = Promise.resolve();
  private listeners = new Set<() => void>();

  constructor(private readonly options: StoreOptions) {}

  get libraryPath() {
    return path.join(this.options.directory, "library.json");
  }

  get storagePath() {
    return path.join(this.options.directory, "storage");
  }

  private now() {
    return (this.options.now?.() ?? new Date()).toISOString();
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async load(): Promise<void> {
    let raw: string | null;
    try {
      raw = await readFile(this.libraryPath, "utf8");
    } catch (error) {
      // Only a missing file is a new library: starting empty on one that
      // cannot be read would replace it at the next change.
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      raw = null;
    }
    let parsed: Record<string, unknown> | null = null;
    let recovered = false;
    if (raw !== null) {
      try {
        parsed = readLibrary(raw);
      } catch {
        // A damaged file: fall back to the backup, and keep the damaged one.
        await copyFile(
          this.libraryPath,
          `${this.libraryPath}.damaged-${Date.now()}`,
        ).catch(() => undefined);
        try {
          parsed = readLibrary(await readFile(`${this.libraryPath}.bak`, "utf8"));
          recovered = true;
        } catch {
          throw new Error(
            `The library file ${this.libraryPath} is damaged and has no usable backup. It was kept as is.`,
          );
        }
      }
    }
    if (
      typeof parsed?.schemaVersion === "number" &&
      parsed.schemaVersion > schemaVersion
    )
      throw new Error(
        "Your reference library was saved by a newer LatexDo. Update LatexDo to open it.",
      );
    const now = this.now();
    const libraries = new Map([[mainLibraryId, "My library"]]);
    if (Array.isArray(parsed?.libraries))
      for (const entry of parsed.libraries.slice(0, maxLibraries)) {
        const { id, name } = (entry ?? {}) as Record<string, unknown>;
        if (isId(id) && text(name, 200)) libraries.set(id, text(name, 200));
      }
    this.libraries = [...libraries].map(([id, name]) => ({ id, name }));
    this.items = Array.isArray(parsed?.items)
      ? parsed.items
          .slice(0, maxItems)
          .map((item) => sanitizeItem(item, now))
          .filter((item): item is Item => Boolean(item))
      : [];
    this.collections = Array.isArray(parsed?.collections)
      ? parsed.collections.flatMap((entry) => {
          if (!entry || typeof entry !== "object") return [];
          const record = entry as Record<string, unknown>;
          const name = text(record.name, 200);
          const id = String(record.id);
          return name && /^[A-Z0-9]{8}$/.test(id)
            ? [
                {
                  id,
                  libraryId:
                    isId(record.libraryId) && libraries.has(record.libraryId)
                      ? record.libraryId
                      : mainLibraryId,
                  name,
                  parentId:
                    typeof record.parentId === "string" ? record.parentId : null,
                },
              ]
            : [];
        })
      : [];
    const byId = new Map(this.collections.map((entry) => [entry.id, entry]));
    for (const collection of this.collections) {
      // A collection is in the library of the one it is inside.
      const parent = byId.get(collection.parentId ?? "");
      if (parent?.libraryId !== collection.libraryId) collection.parentId = null;
    }
    for (const item of this.items) {
      if (!libraries.has(item.libraryId)) item.libraryId = mainLibraryId;
      item.collections = item.collections.filter(
        (id) => byId.get(id)?.libraryId === item.libraryId,
      );
    }
    // Every item gets a citation key once, then keeps it.
    const taken = new Set(this.items.map((item) => item.citationKey).filter(Boolean));
    let changed = false;
    for (const item of this.items) {
      if (!item.citationKey) {
        item.citationKey = uniqueCitationKey(
          baseCitationKey(item, this.pattern()),
          taken,
        );
        taken.add(item.citationKey);
        changed = true;
      }
    }
    if (recovered) {
      // Put the good content back now, and leave the backup alone: the next change
      // would copy the damaged file over the only good one.
      await this.persist(false);
    } else if (changed) await this.persist();
  }

  private pattern() {
    return this.options.citationKeyPattern?.() ?? "authorYear";
  }

  snapshot(): LibrarySnapshot {
    return {
      libraries: this.libraries,
      items: this.items,
      collections: this.collections,
      storagePath: this.storagePath,
    };
  }

  get(id: string): Item | undefined {
    return this.items.find((item) => item.id === id);
  }

  private require(id: string): Item {
    const item = this.get(id);
    if (!item) throw new Error("That item is no longer in the library.");
    return item;
  }

  /** Writes the library; changes queue up so the file is never half-written. */
  private persist(backUp = true): Promise<void> {
    const content = `${JSON.stringify(
      {
        schemaVersion,
        libraries: this.libraries,
        items: this.items,
        collections: this.collections,
      },
      null,
      1,
    )}\n`;
    const write = this.writing.then(async () => {
      await mkdir(this.options.directory, { recursive: true });
      if (backUp)
        await copyFile(this.libraryPath, `${this.libraryPath}.bak`).catch(
          () => undefined,
        );
      const temporary = `${this.libraryPath}.${process.pid}.${Date.now()}.tmp`;
      await writeFile(temporary, content, { encoding: "utf8", mode: 0o600 });
      await replaceFile(temporary, this.libraryPath);
    });
    this.writing = write.catch(() => undefined);
    return write;
  }

  private async changed(): Promise<void> {
    await this.persist();
    for (const listener of this.listeners) listener();
  }

  // --- Items ------------------------------------------------------------------

  /** The items of one library, its trash included. */
  itemsIn(libraryId: string): Item[] {
    return this.items.filter((item) => item.libraryId === libraryId);
  }

  /** Where something new goes: a collection decides the library. */
  place(collectionId: string | null, libraryId = mainLibraryId) {
    const collection = this.collections.find((entry) => entry.id === collectionId);
    if (!collection && !this.libraries.some((entry) => entry.id === libraryId))
      throw new Error("That library no longer exists.");
    return {
      libraryId: collection?.libraryId ?? libraryId,
      collectionId: collection?.id ?? null,
    };
  }

  /** The same paper in that library; other libraries may have it too. */
  duplicateOf(draft: ItemDraft, libraryId = mainLibraryId): Item | null {
    return findDuplicate(this.itemsIn(libraryId), draft);
  }

  async add(
    draft: ItemDraft,
    collectionId: string | null = null,
    libraryId = mainLibraryId,
  ): Promise<Item> {
    const item = this.insert(
      draft,
      this.place(collectionId, libraryId),
      new Set(this.items.map((entry) => entry.citationKey)),
    );
    await this.changed();
    return item;
  }

  /** Many at once (an import): duplicates are skipped, the file written once. */
  async addAll(
    drafts: ItemDraft[],
    collectionId: string | null = null,
    libraryId = mainLibraryId,
  ): Promise<{ added: number; duplicates: number }> {
    const place = this.place(collectionId, libraryId);
    const known = new DuplicateIndex(this.itemsIn(place.libraryId));
    const taken = new Set(this.items.map((entry) => entry.citationKey));
    let added = 0;
    let duplicates = 0;
    for (const draft of drafts) {
      const existing = known.find(draft);
      if (existing) {
        duplicates += 1;
        // Importing into a collection files what was already here, too.
        if (place.collectionId && !existing.collections.includes(place.collectionId)) {
          existing.collections.push(place.collectionId);
        }
        continue;
      }
      const item = this.insert(draft, place, taken);
      known.add(item);
      taken.add(item.citationKey);
      added += 1;
    }
    await this.changed();
    return { added, duplicates };
  }

  private insert(
    draft: ItemDraft,
    place: { libraryId: string; collectionId: string | null },
    taken: Set<string>,
  ): Item {
    if (this.items.length >= maxItems) throw new Error("The library is full.");
    const now = this.now();
    const { pdfUrls: _pdfUrls, ...fields } = draft;
    const item = sanitizeItem(
      { ...fields, id: newId(), addedAt: now, modifiedAt: now, deleted: false },
      now,
    )!;
    if (!item.title) item.title = "Untitled";
    item.libraryId = place.libraryId;
    item.collections = place.collectionId ? [place.collectionId] : [];
    item.citationKey = uniqueCitationKey(
      item.citationKey || baseCitationKey(item, this.pattern()),
      taken,
    );
    this.items.unshift(item);
    return item;
  }

  async update(id: string, changes: ItemChanges): Promise<Item> {
    const item = this.require(id);
    const next: Record<string, unknown> = { ...item };
    for (const field of editableFields) {
      if (changes[field] !== undefined) next[field] = changes[field];
    }
    if (changes.creators) next.creators = changes.creators;
    if (changes.tags) next.tags = changes.tags;
    if (changes.collections) {
      const known = new Set(
        this.collections
          .filter((collection) => collection.libraryId === item.libraryId)
          .map((collection) => collection.id),
      );
      next.collections = changes.collections.filter((collectionId) =>
        known.has(collectionId),
      );
    }
    const clean = sanitizeItem(next, item.addedAt)!;
    if (changes.citationKey !== undefined) {
      const key = changes.citationKey.trim();
      if (!validCitationKey(key)) {
        throw new Error(
          "A citation key is letters, digits and _ : . - + / (no spaces).",
        );
      }
      if (this.items.some((entry) => entry.id !== id && entry.citationKey === key)) {
        throw new Error(`Another item already uses the key ${key}.`);
      }
      clean.citationKey = key;
    } else {
      clean.citationKey = item.citationKey;
    }
    clean.id = item.id;
    clean.attachments = item.attachments;
    clean.deleted = item.deleted;
    clean.source = item.source;
    clean.addedAt = item.addedAt;
    clean.modifiedAt = this.now();
    Object.assign(item, clean);
    await this.changed();
    return item;
  }

  async regenerateCitationKey(id: string): Promise<Item> {
    const item = this.require(id);
    const taken = new Set(
      this.items.filter((entry) => entry.id !== id).map((entry) => entry.citationKey),
    );
    item.citationKey = uniqueCitationKey(baseCitationKey(item, this.pattern()), taken);
    item.modifiedAt = this.now();
    await this.changed();
    return item;
  }

  async setDeleted(ids: string[], deleted: boolean): Promise<void> {
    const wanted = new Set(ids);
    for (const item of this.items) {
      if (wanted.has(item.id)) {
        item.deleted = deleted;
        item.modifiedAt = this.now();
      }
    }
    await this.changed();
  }

  /** Removes trashed items for good, with the copies kept in storage. */
  async emptyTrash(ids?: string[]): Promise<number> {
    const wanted = ids ? new Set(ids) : null;
    const removed = this.items.filter(
      (item) => item.deleted && (!wanted || wanted.has(item.id)),
    );
    this.items = this.items.filter((item) => !removed.includes(item));
    await this.changed();
    for (const item of removed) {
      for (const attachment of item.attachments)
        await this.removeStoredFile(attachment);
    }
    return removed.length;
  }

  /**
   * Makes one item of several that are the same paper. The one kept gets what
   * it lacks from the others, with their tags, collections, files and
   * comments; the others go to the trash.
   */
  async mergeItems(keepId: string, ids: string[]): Promise<Item> {
    const keep = this.require(keepId);
    const others = [...new Set(ids)]
      .filter((id) => id !== keepId)
      .map((id) => this.require(id));
    if (others.some((item) => item.libraryId !== keep.libraryId))
      throw new Error("Only items of the same library can be merged.");
    for (const other of others) {
      for (const field of editableFields) {
        if (field === "type" || field === "citationKey" || field === "note") continue;
        if (!keep[field]) keep[field] = other[field];
      }
      if (!keep.creators.length) keep.creators = other.creators;
      if (other.note && !keep.note.includes(other.note))
        keep.note = [keep.note, other.note].filter(Boolean).join("\n\n");
      keep.tags = [...new Set([...keep.tags, ...other.tags])];
      keep.collections = [...new Set([...keep.collections, ...other.collections])];
      const urls = new Set(keep.attachments.map(({ url }) => url).filter(Boolean));
      // The files are the kept item's now: emptying the trash must not take them.
      keep.attachments.push(
        ...other.attachments.filter(
          (entry) => entry.kind !== "link" || !urls.has(entry.url),
        ),
      );
      keep.annotations.push(...other.annotations);
      keep.finishedAt ||= other.finishedAt;
      other.attachments = [];
      other.annotations = [];
      other.deleted = true;
      other.modifiedAt = this.now();
    }
    keep.deleted = false;
    keep.modifiedAt = this.now();
    await this.changed();
    return keep;
  }

  // --- Reading ----------------------------------------------------------------

  /** Where the person is in a PDF, and which pages they have read. */
  async saveReading(
    itemId: string,
    attachmentId: string,
    value: Omit<Reading, "openedAt">,
  ): Promise<void> {
    const item = this.require(itemId);
    const attachment = item.attachments.find((entry) => entry.id === attachmentId);
    if (!attachment) throw new Error("That attachment is gone.");
    const now = this.now();
    const reading = cleanReading({ ...value, openedAt: now }, now);
    if (!reading) return;
    attachment.reading = reading;
    if (readThrough(reading)) item.finishedAt ||= now;
    await this.changed();
  }

  /** Marks items as read, or as not read yet (which starts them over). */
  async setFinished(ids: string[], finished: boolean): Promise<void> {
    for (const id of new Set(ids)) {
      const item = this.require(id);
      if (finished) item.finishedAt ||= this.now();
      else {
        item.finishedAt = "";
        for (const { reading } of item.attachments) if (reading) reading.seen = [];
      }
    }
    await this.changed();
  }

  /** Adds a highlight or comment, or changes the one with the same id. */
  async saveAnnotation(itemId: string, value: unknown): Promise<Annotation> {
    const item = this.require(itemId);
    const now = this.now();
    const annotation = cleanAnnotation(value, now);
    if (!annotation) throw new Error("A comment needs some text.");
    if (!item.attachments.some(({ id }) => id === annotation.attachmentId))
      throw new Error("That attachment is gone.");
    const index = item.annotations.findIndex(({ id }) => id === annotation.id);
    if (index < 0 && item.annotations.length >= maxAnnotations)
      throw new Error("This paper has too many comments.");
    if (index >= 0) annotation.createdAt = item.annotations[index].createdAt;
    annotation.modifiedAt = now;
    if (index < 0) item.annotations.push(annotation);
    else item.annotations[index] = annotation;
    await this.changed();
    return annotation;
  }

  async deleteAnnotation(itemId: string, annotationId: string): Promise<void> {
    const item = this.require(itemId);
    item.annotations = item.annotations.filter(({ id }) => id !== annotationId);
    await this.changed();
  }

  // --- Libraries ----------------------------------------------------------------

  async createLibrary(name: string): Promise<LibraryInfo> {
    const clean = text(name, 200);
    if (!clean) throw new Error("A library needs a name.");
    if (this.libraries.length >= maxLibraries)
      throw new Error("There are too many libraries.");
    const library = { id: newId(), name: clean };
    this.libraries.push(library);
    await this.changed();
    return library;
  }

  async renameLibrary(id: string, name: string): Promise<void> {
    const library = this.libraries.find((entry) => entry.id === id);
    const clean = text(name, 200);
    if (!library || !clean) throw new Error("That library cannot be renamed.");
    library.name = clean;
    await this.changed();
  }

  /**
   * Deletes a library, never what is in it: its items and collections go to
   * the main library, inside a collection with the deleted library's name.
   */
  async deleteLibrary(id: string): Promise<void> {
    const library = this.libraries.find((entry) => entry.id === id);
    if (!library) return;
    if (id === mainLibraryId) throw new Error("The first library cannot be deleted.");
    const items = this.itemsIn(id);
    const collections = this.collections.filter((entry) => entry.libraryId === id);
    if (items.some((item) => !item.deleted) || collections.length) {
      const folder: Collection = {
        id: newId(),
        libraryId: mainLibraryId,
        name: library.name,
        parentId: null,
      };
      for (const collection of collections) {
        collection.libraryId = mainLibraryId;
        collection.parentId ??= folder.id;
      }
      this.collections.push(folder);
      for (const item of items)
        if (!item.collections.length) item.collections = [folder.id];
    }
    for (const item of items) item.libraryId = mainLibraryId;
    this.libraries = this.libraries.filter((entry) => entry !== library);
    await this.changed();
  }

  // --- Collections ------------------------------------------------------------

  async createCollection(
    name: string,
    parentId: string | null,
    libraryId = mainLibraryId,
  ): Promise<Collection> {
    const clean = text(name, 200);
    if (!clean) throw new Error("A collection needs a name.");
    const place = this.place(parentId, libraryId);
    const collection: Collection = {
      id: newId(),
      libraryId: place.libraryId,
      name: clean,
      parentId: place.collectionId,
    };
    this.collections.push(collection);
    await this.changed();
    return collection;
  }

  async renameCollection(id: string, name: string): Promise<void> {
    const collection = this.collections.find((entry) => entry.id === id);
    const clean = text(name, 200);
    if (!collection || !clean) throw new Error("That collection cannot be renamed.");
    collection.name = clean;
    await this.changed();
  }

  /**
   * Puts a collection inside another one, or (null) at the top level. To
   * another library it goes with everything inside, items included.
   */
  async moveCollection(
    id: string,
    parentId: string | null,
    toLibrary?: string,
  ): Promise<void> {
    const byId = new Map(this.collections.map((entry) => [entry.id, entry]));
    const collection = byId.get(id);
    if (!collection || (parentId && !byId.has(parentId)))
      throw new Error("That folder no longer exists.");
    const above = new Set<string>();
    for (let next = parentId; next && !above.has(next); ) {
      above.add(next);
      next = byId.get(next)?.parentId ?? null;
    }
    if (above.has(id)) throw new Error("A folder cannot be moved inside itself.");
    const { libraryId } = this.place(parentId, toLibrary ?? collection.libraryId);
    collection.parentId = parentId;
    if (collection.libraryId !== libraryId) {
      const inside = this.withDescendants([id]);
      for (const entry of this.collections)
        if (inside.has(entry.id)) entry.libraryId = libraryId;
      for (const item of this.items) {
        const kept = item.collections.filter((entry) => inside.has(entry));
        if (!kept.length) continue;
        item.collections = kept;
        item.libraryId = libraryId;
      }
    }
    await this.changed();
  }

  /**
   * Files items in one step: first out of `from` (a folder with everything
   * inside it, or "all" folders), then into the folders given. With `from`
   * null they also stay where they are.
   */
  async fileItems(moves: ItemMove[], from: string | null): Promise<void> {
    const known = new Set(this.collections.map((entry) => entry.id));
    if (moves.some(({ to }) => to && !known.has(to)))
      throw new Error("That folder no longer exists.");
    const leaving = this.withDescendants(from === "all" ? known : from ? [from] : []);
    const targets = new Map<string, Set<string>>();
    const libraries = new Map<string, string>();
    for (const { ids, to, libraryId } of moves) {
      const place = to || libraryId ? this.place(to, libraryId) : null;
      for (const id of ids) {
        if (place) libraries.set(id, place.libraryId);
        const folders = targets.get(id) ?? new Set<string>();
        if (to) folders.add(to);
        targets.set(id, folders);
      }
    }
    for (const item of this.items) {
      const folders = targets.get(item.id);
      if (!folders) continue;
      const libraryId = libraries.get(item.id) ?? item.libraryId;
      // The folders of the library it leaves stay behind.
      const stay = libraryId === item.libraryId ? item.collections : [];
      item.libraryId = libraryId;
      item.collections = [
        ...new Set([...stay.filter((entry) => !leaving.has(entry)), ...folders]),
      ];
    }
    await this.changed();
  }

  private withDescendants(ids: Iterable<string>): Set<string> {
    const found = new Set(ids);
    for (let grew = found.size > 0; grew; ) {
      const before = found.size;
      for (const { id, parentId } of this.collections)
        if (parentId && found.has(parentId)) found.add(id);
      grew = found.size > before;
    }
    return found;
  }

  /** Deletes a collection (not its items); its subcollections move up a level. */
  async deleteCollection(id: string): Promise<void> {
    const collection = this.collections.find((entry) => entry.id === id);
    if (!collection) return;
    for (const child of this.collections) {
      if (child.parentId === id) child.parentId = collection.parentId;
    }
    this.collections = this.collections.filter((entry) => entry.id !== id);
    for (const item of this.items)
      item.collections = item.collections.filter((entry) => entry !== id);
    await this.changed();
  }

  async addToCollection(ids: string[], collectionId: string): Promise<void> {
    const collection = this.collections.find((entry) => entry.id === collectionId);
    if (!collection) throw new Error("That collection no longer exists.");
    const wanted = new Set(ids);
    for (const item of this.items) {
      if (
        wanted.has(item.id) &&
        item.libraryId === collection.libraryId &&
        !item.collections.includes(collectionId)
      ) {
        item.collections.push(collectionId);
      }
    }
    await this.changed();
  }

  async removeFromCollection(ids: string[], collectionId: string): Promise<void> {
    const wanted = new Set(ids);
    for (const item of this.items) {
      if (wanted.has(item.id))
        item.collections = item.collections.filter((entry) => entry !== collectionId);
    }
    await this.changed();
  }

  // --- Attachments ------------------------------------------------------------

  private async attach(id: string, attachment: Attachment): Promise<Attachment> {
    const item = this.require(id);
    item.attachments.push(attachment);
    item.modifiedAt = this.now();
    await this.changed();
    return attachment;
  }

  hasLink(id: string, url: string): boolean {
    return Boolean(
      this.get(id)?.attachments.some((attachment) => attachment.url === url),
    );
  }

  /** The default: the PDF's address only, nothing downloaded. */
  addLink(
    id: string,
    link: {
      url: string;
      source: Attachment["source"];
      version?: Attachment["version"];
      title?: string;
    },
  ): Promise<Attachment> {
    return this.attach(id, {
      id: newId(),
      kind: "link",
      title: link.title ?? "PDF",
      url: link.url,
      contentType: "application/pdf",
      source: link.source,
      ...(link.version ? { version: link.version } : {}),
      addedAt: this.now(),
    });
  }

  /** A folder of its own in storage/ for a new copy. */
  async prepareStorage(
    fileName: string,
  ): Promise<{ id: string; relative: string; absolute: string }> {
    const id = newId();
    // "/" on every system, so a library copied from Windows still works.
    const relative = `${id}/${safeFileName(fileName)}`;
    const absolute = path.join(this.storagePath, relative);
    await mkdir(path.dirname(absolute), { recursive: true });
    return { id, relative, absolute };
  }

  /** Registers a copy already written by prepareStorage's caller. */
  async addStored(
    id: string,
    stored: {
      id: string;
      relative: string;
      size: number;
      url?: string;
      source: Attachment["source"];
      version?: Attachment["version"];
      title?: string;
      contentType?: string;
    },
  ): Promise<Attachment> {
    return this.attach(id, {
      id: stored.id,
      kind: "stored",
      title: stored.title ?? "PDF",
      path: stored.relative,
      ...(stored.url ? { url: stored.url } : {}),
      contentType: stored.contentType ?? "application/pdf",
      source: stored.source,
      ...(stored.version ? { version: stored.version } : {}),
      size: stored.size,
      addedAt: this.now(),
    });
  }

  /** A file from this computer: copied into storage, or only linked. */
  async addFile(
    id: string,
    filePath: string,
    kind: Exclude<AttachmentKind, "link">,
  ): Promise<Attachment> {
    this.require(id);
    if (!isDocument(filePath)) {
      throw new Error(
        `${path.basename(filePath)} is not a document (PDF, EPUB, Word, image…).`,
      );
    }
    const info = await stat(filePath);
    if (!info.isFile()) throw new Error("Only files can be attached.");
    const name = path.basename(filePath);
    const contentType = /\.pdf$/i.test(name)
      ? "application/pdf"
      : "application/octet-stream";
    if (kind === "stored" && info.size > 300 * 1024 * 1024) {
      throw new Error(`${name} is larger than 300 MB.`);
    }
    if (kind === "file") {
      return this.attach(id, {
        id: newId(),
        kind: "file",
        title: name,
        path: path.resolve(filePath),
        contentType,
        source: "user",
        size: info.size,
        addedAt: this.now(),
      });
    }
    const target = await this.prepareStorage(name);
    await copyFile(filePath, target.absolute);
    return this.addStored(id, {
      id: target.id,
      relative: target.relative,
      size: info.size,
      source: "user",
      title: name,
      contentType,
    });
  }

  /** Turns a link attachment into a stored copy, once it is downloaded. */
  async replaceWithStored(
    itemId: string,
    attachmentId: string,
    relative: string,
    size: number,
    storedId: string,
  ) {
    const item = this.require(itemId);
    const index = item.attachments.findIndex(
      (attachment) => attachment.id === attachmentId,
    );
    if (index < 0) throw new Error("That attachment is gone.");
    const previous = item.attachments[index];
    item.attachments[index] = {
      ...previous,
      id: storedId,
      kind: "stored",
      path: relative,
      size,
    };
    item.modifiedAt = this.now();
    await this.changed();
    return item.attachments[index];
  }

  async removeAttachment(itemId: string, attachmentId: string): Promise<void> {
    const item = this.require(itemId);
    const attachment = item.attachments.find((entry) => entry.id === attachmentId);
    if (!attachment) return;
    item.attachments = item.attachments.filter((entry) => entry !== attachment);
    item.annotations = item.annotations.filter(
      (entry) => entry.attachmentId !== attachmentId,
    );
    item.modifiedAt = this.now();
    await this.changed();
    await this.removeStoredFile(attachment);
  }

  private async removeStoredFile(attachment: Attachment): Promise<void> {
    if (attachment.kind !== "stored" || !attachment.path) return;
    const folder = path.join(this.storagePath, path.dirname(attachment.path));
    // Only ever a folder directly inside storage/.
    if (path.dirname(folder) !== this.storagePath) return;
    await rm(folder, { recursive: true, force: true });
  }

  /** The file on disk for a stored or linked file, or null for a link. */
  filePath(itemId: string, attachmentId: string): string | null {
    const attachment = this.get(itemId)?.attachments.find(
      (entry) => entry.id === attachmentId,
    );
    if (!attachment?.path || !isDocument(attachment.path)) return null;
    if (attachment.kind === "file") return attachment.path;
    const absolute = path.resolve(this.storagePath, attachment.path);
    return absolute.startsWith(this.storagePath + path.sep) ? absolute : null;
  }

  /** An item of that library which already keeps a copy of this very file. */
  async itemWithFile(file: string, libraryId: string): Promise<Item | null> {
    const { size } = await stat(file);
    let hash = "";
    for (const item of this.itemsIn(libraryId)) {
      if (item.deleted) continue;
      for (const attachment of item.attachments) {
        // Details written into our copy make it longer than what was added.
        if (attachment.kind !== "stored" || attachment.size !== size) continue;
        const copy = this.filePath(item.id, attachment.id);
        const other = copy && (await fileHash(copy, size).catch(() => null));
        hash ||= await fileHash(file, size);
        if (other === hash) return item;
      }
    }
    return null;
  }

  attachment(itemId: string, attachmentId: string): Attachment | undefined {
    return this.get(itemId)?.attachments.find((entry) => entry.id === attachmentId);
  }

  /** Items in the order given, for export. */
  pick(ids: string[] | null): Item[] {
    if (!ids) return this.items.filter((item) => !item.deleted);
    const byId = new Map(this.items.map((item) => [item.id, item]));
    return ids.map((id) => byId.get(id)).filter((item): item is Item => Boolean(item));
  }
}
