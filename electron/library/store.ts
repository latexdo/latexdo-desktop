/*
 * The library on disk: one JSON file (library.json, with the previous version
 * kept as library.json.bak) and a storage folder holding the PDFs a person
 * chose to keep a copy of, one folder per attachment (storage/<id>/<file>),
 * the layout Zotero uses so files never clash by name.
 *
 * Every change is written atomically (temporary file, then rename) and in
 * order; listeners hear about each change so the window stays current.
 */
import { randomInt } from "node:crypto";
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
  creatorRoles,
  editableFields,
  itemTypes,
  type Attachment,
  type AttachmentKind,
  type Collection,
  type Creator,
  type Item,
  type ItemChanges,
  type ItemDraft,
  type ItemMove,
  type ItemType,
  type LibrarySettings,
  type LibrarySnapshot,
} from "./types.js";

const schemaVersion = 1;
const idAlphabet = "23456789ABCDEFGHIJKLMNPQRSTUVWXYZ";
const maxItems = 100_000;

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

/** A safe file name for the storage folder. */
export function safeFileName(name: string): string {
  const cleaned = name
    .normalize("NFC")
    // Control characters are not allowed in file names on every system.
    // eslint-disable-next-line no-control-regex
    .replace(/[/\\?%*:|"<>\u0000-\u001f]/g, "-")
    .replace(/^\.+/, "")
    .trim()
    .slice(0, 150);
  return cleaned || "file.pdf";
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
    addedAt: text(record.addedAt, 40) || now,
    modifiedAt: text(record.modifiedAt, 40) || now,
    deleted: record.deleted === true,
    source: text(record.source, 60),
  };
  return item;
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
    if (raw !== null) {
      try {
        parsed = JSON.parse(raw) as Record<string, unknown>;
      } catch {
        // A damaged file: fall back to the backup, and keep the damaged one.
        await copyFile(
          this.libraryPath,
          `${this.libraryPath}.damaged-${Date.now()}`,
        ).catch(() => undefined);
        try {
          parsed = JSON.parse(
            await readFile(`${this.libraryPath}.bak`, "utf8"),
          ) as Record<string, unknown>;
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
                  name,
                  parentId:
                    typeof record.parentId === "string" ? record.parentId : null,
                },
              ]
            : [];
        })
      : [];
    const ids = new Set(this.collections.map((collection) => collection.id));
    for (const collection of this.collections) {
      if (collection.parentId && !ids.has(collection.parentId))
        collection.parentId = null;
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
    if (changed) await this.persist();
  }

  private pattern() {
    return this.options.citationKeyPattern?.() ?? "authorYear";
  }

  snapshot(): LibrarySnapshot {
    return {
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
  private persist(): Promise<void> {
    const content = `${JSON.stringify(
      { schemaVersion, items: this.items, collections: this.collections },
      null,
      1,
    )}\n`;
    const write = this.writing.then(async () => {
      await mkdir(this.options.directory, { recursive: true });
      await copyFile(this.libraryPath, `${this.libraryPath}.bak`).catch(
        () => undefined,
      );
      const temporary = `${this.libraryPath}.${process.pid}.${Date.now()}.tmp`;
      await writeFile(temporary, content, { encoding: "utf8", mode: 0o600 });
      await rename(temporary, this.libraryPath);
    });
    this.writing = write.catch(() => undefined);
    return write;
  }

  private async changed(): Promise<void> {
    await this.persist();
    for (const listener of this.listeners) listener();
  }

  // --- Items ------------------------------------------------------------------

  duplicateOf(draft: ItemDraft): Item | null {
    return findDuplicate(this.items, draft);
  }

  async add(draft: ItemDraft, collectionId: string | null = null): Promise<Item> {
    const item = this.insert(
      draft,
      collectionId,
      new Set(this.items.map((entry) => entry.citationKey)),
    );
    await this.changed();
    return item;
  }

  /** Many at once (an import): duplicates are skipped, the file written once. */
  async addAll(
    drafts: ItemDraft[],
    collectionId: string | null = null,
  ): Promise<{ added: number; duplicates: number }> {
    const known = new DuplicateIndex(this.items);
    const taken = new Set(this.items.map((entry) => entry.citationKey));
    let added = 0;
    let duplicates = 0;
    for (const draft of drafts) {
      const existing = known.find(draft);
      if (existing) {
        duplicates += 1;
        // Importing into a collection files what was already here, too.
        if (
          collectionId &&
          this.collections.some((entry) => entry.id === collectionId) &&
          !existing.collections.includes(collectionId)
        ) {
          existing.collections.push(collectionId);
        }
        continue;
      }
      const item = this.insert(draft, collectionId, taken);
      known.add(item);
      taken.add(item.citationKey);
      added += 1;
    }
    await this.changed();
    return { added, duplicates };
  }

  private insert(
    draft: ItemDraft,
    collectionId: string | null,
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
    item.collections =
      collectionId && this.collections.some((entry) => entry.id === collectionId)
        ? [collectionId]
        : [];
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
      const known = new Set(this.collections.map((collection) => collection.id));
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

  // --- Collections ------------------------------------------------------------

  async createCollection(name: string, parentId: string | null): Promise<Collection> {
    const clean = text(name, 200);
    if (!clean) throw new Error("A collection needs a name.");
    const collection: Collection = {
      id: newId(),
      name: clean,
      parentId:
        parentId && this.collections.some((entry) => entry.id === parentId)
          ? parentId
          : null,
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

  /** Puts a collection inside another one, or (null) at the top level. */
  async moveCollection(id: string, parentId: string | null): Promise<void> {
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
    collection.parentId = parentId;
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
    const leaving = new Set(from === "all" ? known : from ? [from] : []);
    for (let grew = leaving.size > 0; grew; ) {
      const before = leaving.size;
      for (const { id, parentId } of this.collections)
        if (parentId && leaving.has(parentId)) leaving.add(id);
      grew = leaving.size > before;
    }
    const targets = new Map<string, Set<string>>();
    for (const { ids, to } of moves) {
      for (const id of ids) {
        const folders = targets.get(id) ?? new Set<string>();
        if (to) folders.add(to);
        targets.set(id, folders);
      }
    }
    for (const item of this.items) {
      const folders = targets.get(item.id);
      if (!folders) continue;
      item.collections = [
        ...new Set([
          ...item.collections.filter((entry) => !leaving.has(entry)),
          ...folders,
        ]),
      ];
    }
    await this.changed();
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
    if (!this.collections.some((entry) => entry.id === collectionId)) {
      throw new Error("That collection no longer exists.");
    }
    const wanted = new Set(ids);
    for (const item of this.items) {
      if (wanted.has(item.id) && !item.collections.includes(collectionId)) {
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
    const relative = path.join(id, safeFileName(fileName));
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
