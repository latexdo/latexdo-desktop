/*
 * What the window asks of the library: add by identifier or link, find a
 * PDF, keep a copy, import and export. The store keeps the data; this file
 * decides what to fetch and in which order.
 */
import { open, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { itemToBibtex, draftFromBibEntry, parseBibtex } from "./bibtex.js";
import { draftFromCsl, itemToCsl } from "./csl.js";
import { findDuplicate } from "./duplicates.js";
import { Fetchers } from "./fetchers.js";
import { PdfFinder, type PdfCandidate } from "./findPdf.js";
import { Http, webUrl } from "./http.js";
import { commentsText } from "./comments.js";
import { identifyPaper } from "./identify.js";
import { extractIdentifiers } from "./identifiers.js";
import { withPdfInfo } from "./pdfInfo.js";
import { itemToRis } from "./ris.js";
import { LibrarySources } from "./sources.js";
import { exportToFolder } from "./exportFolder.js";
import { LibraryStore, replaceFile, sanitizeItem } from "./store.js";
import { creatorName, yearOf } from "./text.js";
import {
  editableFields,
  type AddOutcome,
  type CommentFormat,
  type PaperMatch,
  type PdfFacts,
  type PdfImport,
  type ExportFolderOptions,
  type ExportFolderResult,
  type ExportFormat,
  type FindPdfResult,
  type ImportResult,
  type Item,
  type ItemChanges,
  type ItemDraft,
  type LibrarySettings,
} from "./types.js";

const maxInputsPerAdd = 50;
const maxPdfBytes = 300 * 1024 * 1024;

export interface LibraryDeps {
  store: LibraryStore;
  http: Http;
  settings: () => LibrarySettings;
  /** Between requests that must not follow at once (tests set 0). */
  arxivPause?: number;
}

export class Library {
  readonly fetchers: Fetchers;
  readonly finder: PdfFinder;
  readonly sources: LibrarySources;

  constructor(private readonly deps: LibraryDeps) {
    const contactEmail = () => deps.settings().contactEmail;
    this.fetchers = new Fetchers({ http: deps.http, contactEmail });
    this.finder = new PdfFinder(deps.http, contactEmail);
    this.sources = new LibrarySources({
      http: deps.http,
      fetchers: this.fetchers,
      store: deps.store,
      parse: (text) => parseReferences(text).drafts,
      wantsPdfLinks: () => deps.settings().findPdfOnAdd,
      arxivPause: deps.arxivPause,
      retryPause: deps.arxivPause,
    });
  }

  private get store() {
    return this.deps.store;
  }

  /**
   * Everything recognisable in what was pasted: one link per line, or any
   * number of DOIs, ISBNs, arXiv and PubMed IDs anywhere in the text.
   */
  static inputs(text: string): Array<{
    input: string;
    kind: "url" | "identifier";
    run: (fetchers: Fetchers) => Promise<ItemDraft>;
  }> {
    const found: Array<ReturnType<typeof Library.inputs>[number] & { at: number }> = [];
    const rest: string[] = [];
    let offset = 0;
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      const url = /^https?:\/\//i.test(trimmed) ? webUrl(trimmed) : null;
      if (url)
        found.push({
          input: trimmed,
          kind: "url",
          at: offset,
          run: (fetchers) => fetchers.url(url),
        });
      else rest.push(line);
      offset += line.length + 1;
    }
    const lower = text.toLowerCase();
    const labels = { doi: "DOI", isbn: "ISBN", pmid: "PMID", arxiv: "arXiv" } as const;
    for (const identifier of extractIdentifiers(rest.join("\n"))) {
      const at = lower.indexOf(identifier.value.toLowerCase());
      found.push({
        input: `${labels[identifier.type]} ${identifier.value}`,
        kind: "identifier",
        // An ISBN written with hyphens is not found as typed: it goes last.
        at: at < 0 ? text.length : at,
        run: (fetchers) => fetchers.lookup(identifier),
      });
    }
    // Results come back in the order things were pasted.
    return found
      .sort((a, b) => a.at - b.at)
      .slice(0, maxInputsPerAdd)
      .map(({ at: _at, ...input }) => input);
  }

  /** `waitForPdf: false` answers as soon as the item is saved. */
  async add(
    text: string,
    collectionId: string | null,
    waitForPdf = true,
    libraryId?: string,
  ): Promise<AddOutcome[]> {
    const inputs = Library.inputs(text);
    if (!inputs.length) {
      return [
        {
          input: text.trim().slice(0, 120),
          status: "failed",
          error:
            "No DOI, ISBN, arXiv ID, PubMed ID or web address was found in that text.",
        },
      ];
    }
    const place = this.store.place(collectionId, libraryId);
    const outcomes: AddOutcome[] = [];
    // A few at a time: registries throttle clients that rush them.
    const queue = [...inputs];
    const workers = Array.from({ length: Math.min(3, queue.length) }, async () => {
      for (let next = queue.shift(); next; next = queue.shift()) {
        outcomes.push(await this.addOne(next, place, waitForPdf));
      }
    });
    await Promise.all(workers);
    return inputs.map(
      ({ input }) => outcomes.find((outcome) => outcome.input === input)!,
    );
  }

  private async addOne(
    input: ReturnType<typeof Library.inputs>[number],
    { collectionId, libraryId }: ReturnType<LibraryStore["place"]>,
    waitForPdf: boolean,
  ): Promise<AddOutcome> {
    let draft: ItemDraft;
    try {
      draft = await input.run(this.fetchers);
    } catch (error) {
      return { input: input.input, status: "failed", error: message(error) };
    }
    const duplicate = this.store.duplicateOf(draft, libraryId);
    if (duplicate) {
      if (collectionId && !duplicate.collections.includes(collectionId)) {
        await this.store
          .addToCollection([duplicate.id], collectionId)
          .catch(() => undefined);
      }
      return {
        input: input.input,
        status: "duplicate",
        itemId: duplicate.id,
        title: duplicate.title,
      };
    }
    const item = await this.store.add(draft, collectionId, libraryId);
    let pdf = false;
    if (this.deps.settings().findPdfOnAdd) {
      const known = (draft.pdfUrls ?? []).map(
        (link): PdfCandidate => ({
          url: link.url,
          source: link.source,
          page: link.source === "pmc",
        }),
      );
      const search = this.findPdf(item.id, known).catch(() => null);
      if (waitForPdf) pdf = (await search)?.found ?? false;
    }
    return {
      input: input.input,
      status: "added",
      itemId: item.id,
      title: item.title,
      pdf,
    };
  }

  /** "Find PDF": link it (default) or keep a copy, per the settings. */
  async findPdf(itemId: string, known: PdfCandidate[] = []): Promise<FindPdfResult> {
    const item = this.store.get(itemId);
    if (!item) throw new Error("That item is no longer in the library.");
    const { found, tried } = await this.finder.find(item, known);
    if (!found) return { item, found: false, tried };
    if (this.deps.settings().pdfMode === "store") {
      const target = await this.store.prepareStorage(pdfFileName(item));
      const { size } = await this.deps.http.downloadPdf(found.url, target.absolute);
      await this.store.addStored(itemId, {
        id: target.id,
        relative: target.relative,
        size,
        url: found.url,
        source: found.source,
        version: found.version,
      });
    } else if (!this.store.hasLink(itemId, found.url)) {
      await this.store.addLink(itemId, found);
    }
    return { item: this.store.get(itemId)!, found: true, tried };
  }

  /** Downloads a linked PDF into storage, so it stays even if the link dies. */
  async keepCopy(itemId: string, attachmentId: string): Promise<string> {
    const item = this.store.get(itemId);
    const attachment = this.store.attachment(itemId, attachmentId);
    if (!item || !attachment || attachment.kind !== "link" || !attachment.url) {
      throw new Error("Only a PDF link can be downloaded into the library.");
    }
    const target = await this.store.prepareStorage(pdfFileName(item));
    const { size } = await this.deps.http.downloadPdf(attachment.url, target.absolute);
    await this.store.replaceWithStored(
      itemId,
      attachmentId,
      target.relative,
      size,
      target.id,
    );
    return target.id;
  }

  /** PDFs from this computer: an item for each, with a copy of the file. */
  async importPdfs(
    files: string[],
    collectionId: string | null,
    libraryId?: string,
  ): Promise<PdfImport[]> {
    const place = this.store.place(collectionId, libraryId);
    const results: PdfImport[] = [];
    for (const file of files) {
      const name = path.basename(file);
      try {
        const { size } = await stat(file);
        if (size > maxPdfBytes) throw new Error("It is larger than 300 MB.");
        if (!(await isPdf(file))) throw new Error("It is not a PDF.");
        const existing = await this.store.itemWithFile(file, place.libraryId);
        if (existing) {
          if (place.collectionId)
            await this.store.addToCollection([existing.id], place.collectionId);
          results.push({ file: name, status: "duplicate", itemId: existing.id });
          continue;
        }
        const item = await this.store.add(
          {
            title: name
              .replace(/\.pdf$/i, "")
              .replace(/[_\s]+/g, " ")
              .trim(),
            type: "article-journal",
            source: "a PDF",
          },
          place.collectionId,
          place.libraryId,
        );
        const attachment = await this.store
          .addFile(item.id, file, "stored")
          .catch(async (error: unknown) => {
            // No copy, no item: it would only be an empty entry.
            await this.store.setDeleted([item.id], true);
            await this.store.emptyTrash([item.id]);
            throw error;
          });
        results.push({
          file: name,
          status: "added",
          itemId: item.id,
          attachmentId: attachment.id,
        });
      } catch (error) {
        results.push({ file: name, status: "failed", error: message(error) });
      }
    }
    return results;
  }

  /** The bytes of a PDF kept in the library or linked on this computer. */
  async readPdf(itemId: string, attachmentId: string): Promise<Buffer> {
    const file = this.store.filePath(itemId, attachmentId);
    if (!file) throw new Error("That file cannot be read here.");
    const info = await stat(file).catch(() => null);
    if (!info) throw new Error(`The file is missing: ${file}`);
    if (info.size > maxPdfBytes) throw new Error("That PDF is larger than 300 MB.");
    if (!(await isPdf(file))) throw new Error("Only PDFs can be read here.");
    return readFile(file);
  }

  /** The published record of an item, if there is one; nothing is changed. */
  async matchOnline(itemId: string, facts: PdfFacts): Promise<PaperMatch | null> {
    const item = this.store.get(itemId);
    if (!item) throw new Error("That item is no longer in the library.");
    const draft = await identifyPaper(this.fetchers, item, facts);
    if (!draft) return null;
    // Checked like any record, so what is shown is what would be saved.
    const clean = sanitizeItem(draft)!;
    const details: ItemChanges = { creators: clean.creators };
    for (const field of editableFields) {
      if (field === "citationKey" || field === "note" || !clean[field]) continue;
      (details as Record<string, string>)[field] = clean[field];
    }
    const others = this.store
      .itemsIn(item.libraryId)
      .filter((entry) => entry.id !== itemId);
    return {
      details,
      service: clean.source,
      duplicateId: findDuplicate(others, draft)?.id ?? null,
    };
  }

  /** Writes an item's details into the copy of a PDF kept in the library. */
  async writePdfInfo(itemId: string, attachmentId: string): Promise<void> {
    const item = this.store.get(itemId);
    const attachment = this.store.attachment(itemId, attachmentId);
    const file = this.store.filePath(itemId, attachmentId);
    if (!item || attachment?.kind !== "stored" || !file)
      throw new Error("Only a PDF kept in the library can be changed.");
    const changed = withPdfInfo(await this.readPdf(itemId, attachmentId), {
      title: item.title,
      author: item.creators
        .filter((creator) => creator.role === "author")
        .map(creatorName)
        .join(", "),
      subject: [
        item.containerTitle,
        yearOf(item.date),
        item.doi ? `doi:${item.doi}` : "",
        item.arxiv ? `arXiv:${item.arxiv}` : "",
      ]
        .filter(Boolean)
        .join(", "),
      keywords: item.tags.join(", "),
    });
    const temporary = `${file}.${process.pid}.tmp`;
    try {
      await writeFile(temporary, changed, { mode: 0o600 });
      await replaceFile(temporary, file);
    } catch (error) {
      await rm(temporary, { force: true });
      throw error;
    }
  }

  exportComments(ids: string[], format: CommentFormat): string {
    const items = this.store.pick(ids).filter((item) => item.annotations.length);
    if (!items.length)
      throw new Error("There are no highlights or comments to export.");
    return commentsText(items, format);
  }

  async addLink(itemId: string, url: string): Promise<void> {
    const safe = webUrl(url);
    if (!safe) throw new Error("That is not a web address.");
    await this.store.addLink(itemId, { url: safe, source: "user" });
  }

  /** BibTeX/biblatex or CSL-JSON text → items (duplicates skipped). */
  async import(
    text: string,
    collectionId: string | null,
    libraryId?: string,
  ): Promise<ImportResult> {
    const parsed = parseReferences(text);
    const { drafts } = parsed;
    let failed = parsed.failed;
    if (parsed.saved)
      return {
        ...(await this.store.addAll(drafts, collectionId, libraryId)),
        failed: 0,
      };
    const usable = drafts.filter((draft) => draft.title).slice(0, 10_000);
    failed += drafts.length - usable.length;
    const { added, duplicates } = await this.store.addAll(
      usable.map((draft) => ({ ...draft, source: draft.source || "import" })),
      collectionId,
      libraryId,
    );
    return { added, duplicates, failed };
  }

  exportFolder(
    ids: string[],
    options: ExportFolderOptions,
    extension: string,
    parent: string,
    name: string,
  ): Promise<ExportFolderResult> {
    return exportToFolder(
      this.store.pick(ids),
      options,
      {
        extension,
        references: (some) => this.export(some, options.format),
        comments: (id) => this.exportComments([id], "markdown"),
        pdfs: ({ id, attachments }) =>
          attachments
            .filter(({ contentType }) => contentType === "application/pdf")
            .flatMap((attachment) => this.store.filePath(id, attachment.id) ?? []),
      },
      parent,
      name,
    );
  }

  export(ids: string[] | null, format: ExportFormat): string {
    const items = this.store.pick(ids);
    switch (format) {
      case "bibtex":
      case "biblatex":
        return items.map((item) => itemToBibtex(item, format)).join("\n");
      case "csl-json":
        return `${JSON.stringify(items.map(itemToCsl), null, 2)}\n`;
      case "ris":
        return items.map(itemToRis).join("\r\n");
    }
  }
}

/** BibTeX/biblatex, CSL-JSON, or a saved library. */
function parseReferences(text: string): {
  drafts: ItemDraft[];
  failed: number;
  saved?: boolean;
} {
  const trimmed = text.trim();
  if (!/^[[{]/.test(trimmed)) {
    const entries = parseBibtex(trimmed);
    if (!entries.length) throw new Error("No BibTeX entries or CSL-JSON were found.");
    return { drafts: entries.map(draftFromBibEntry), failed: 0 };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw new Error("That file is not valid JSON.");
  }
  const saved = savedLibraryItems(parsed);
  if (saved) return { drafts: saved, failed: 0, saved: true };
  const records: unknown[] = Array.isArray(parsed) ? parsed : [parsed];
  const drafts = records.flatMap((record) =>
    record && typeof record === "object"
      ? [draftFromCsl(record as Record<string, unknown>)]
      : [],
  );
  return { drafts, failed: records.length - drafts.length };
}

/**
 * The library.json of the LatexDo Library app, or a backup of this one. Its
 * kept PDFs stay in that library's own folder, so only links come along.
 */
function savedLibraryItems(parsed: unknown): ItemDraft[] | null {
  const items = (parsed as { items?: unknown } | null)?.items;
  if (!Array.isArray(items)) return null;
  return items
    .map((item) => sanitizeItem(item))
    .filter((item): item is Item => Boolean(item?.title) && !item?.deleted)
    .map((item) => ({
      ...item,
      attachments: item.attachments.flatMap((attachment) =>
        attachment.kind !== "stored"
          ? [attachment]
          : attachment.url
            ? [{ ...attachment, kind: "link" as const, path: undefined }]
            : [],
      ),
    }));
}

async function isPdf(file: string): Promise<boolean> {
  const handle = await open(file, "r");
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(1024), 0, 1024, 0);
    return buffer.subarray(0, bytesRead).includes("%PDF-");
  } finally {
    await handle.close();
  }
}

/** "Doe 2024 - A study of things.pdf" */
export function pdfFileName(item: Item): string {
  const author = item.creators[0]?.family || item.creators[0]?.literal || "";
  const year = /^\d{4}/.exec(item.date)?.[0] ?? "";
  const lead = [author, year].filter(Boolean).join(" ");
  const title = item.title.replace(/\s+/g, " ").slice(0, 80).trim();
  return `${lead ? `${lead} - ` : ""}${title || "Document"}.pdf`;
}

export function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
