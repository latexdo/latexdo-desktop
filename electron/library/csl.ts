/*
 * CSL-JSON, the item format citation styles (and Zotero's export) speak, to
 * and from this library's items. DOI registries answer in it (doi.org content
 * negotiation), Crossref's own API is close to it, and it is one of the
 * export formats.
 */
import { cleanArxiv, cleanDoi, cleanIsbn } from "./identifiers.js";
import { normalizeDate, normalizePages, oneLine, plainText } from "./text.js";
import type { Creator, CreatorRole, Item, ItemDraft, ItemType } from "./types.js";

/** CSL and Crossref type names → this library's types. */
const typeMap: Record<string, ItemType> = {
  // CSL
  "article-journal": "article-journal",
  "article-magazine": "article-journal",
  "article-newspaper": "article-journal",
  "paper-conference": "paper-conference",
  article: "preprint",
  preprint: "preprint",
  book: "book",
  chapter: "chapter",
  "entry-encyclopedia": "chapter",
  "entry-dictionary": "chapter",
  thesis: "thesis",
  report: "report",
  dataset: "dataset",
  webpage: "webpage",
  "post-weblog": "webpage",
  post: "webpage",
  manuscript: "manuscript",
  // Crossref
  "journal-article": "article-journal",
  "proceedings-article": "paper-conference",
  "posted-content": "preprint",
  monograph: "book",
  "edited-book": "book",
  "reference-book": "book",
  "book-chapter": "chapter",
  "book-section": "chapter",
  "book-part": "chapter",
  "reference-entry": "chapter",
  dissertation: "thesis",
  "report-component": "report",
  "dataset-component": "dataset",
};

export function itemTypeFrom(value: unknown): ItemType {
  return (typeof value === "string" && typeMap[value]) || "other";
}

function first(value: unknown): string {
  if (Array.isArray(value)) return first(value[0]);
  return typeof value === "string" || typeof value === "number" ? String(value) : "";
}

function creatorsFrom(value: unknown, role: CreatorRole): Creator[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const person = entry as Record<string, unknown>;
    const family = oneLine(person.family, 200);
    const given = oneLine(person.given, 200);
    const literal = oneLine(person.literal ?? person.name, 300);
    if (family) {
      const particle = oneLine(person["non-dropping-particle"], 40);
      return [{ role, family: particle ? `${particle} ${family}` : family, given }];
    }
    return literal ? [{ role, family: "", given: "", literal }] : [];
  });
}

function dateFrom(value: unknown): string {
  if (!value || typeof value !== "object") return "";
  const record = value as Record<string, unknown>;
  const parts = record["date-parts"];
  if (Array.isArray(parts) && Array.isArray(parts[0])) return normalizeDate(parts[0]);
  return normalizeDate(record.raw ?? record.literal);
}

/** A CSL-JSON (or Crossref "message") record → an item draft. */
export function draftFromCsl(record: Record<string, unknown>): ItemDraft {
  const pdfUrls: ItemDraft["pdfUrls"] = [];
  // Crossref lists full-text links; only PDFs meant for anyone are useful.
  if (Array.isArray(record.link)) {
    for (const link of record.link) {
      if (!link || typeof link !== "object") continue;
      const entry = link as Record<string, unknown>;
      if (
        entry["content-type"] === "application/pdf" &&
        entry["intended-application"] !== "similarity-checking" &&
        typeof entry.URL === "string"
      ) {
        pdfUrls.push({ url: entry.URL, source: "doi" });
      }
    }
  }
  const title = oneLine(first(record.title), 1000);
  const subtitle = oneLine(first(record.subtitle), 500);
  const isbn = (Array.isArray(record.ISBN) ? record.ISBN : [record.ISBN])
    .map((value) => cleanIsbn(String(value ?? "")))
    .find(Boolean);
  const type = itemTypeFrom(record.type);
  return {
    type,
    title: subtitle && !title.includes(subtitle) ? `${title}: ${subtitle}` : title,
    creators: [
      ...creatorsFrom(record.author, "author"),
      ...creatorsFrom(record.editor, "editor"),
      ...creatorsFrom(record.translator, "translator"),
    ],
    date:
      dateFrom(record.issued) ||
      dateFrom(record["published-print"]) ||
      dateFrom(record["published-online"]) ||
      dateFrom(record.created),
    containerTitle: oneLine(first(record["container-title"]), 500),
    volume: oneLine(record.volume, 40),
    issue: oneLine(record.issue, 40),
    pages: normalizePages(record.page),
    publisher: oneLine(
      type === "thesis" || type === "report"
        ? (record.publisher ?? record.institution)
        : record.publisher,
      300,
    ),
    place: oneLine(record["publisher-place"] ?? record["publisher-location"], 200),
    edition: oneLine(first(record.edition), 40),
    doi: cleanDoi(first(record.DOI)),
    isbn: isbn ?? "",
    issn: oneLine(first(record.ISSN), 40),
    arxiv: cleanArxiv(oneLine(record.arxiv ?? "", 60)),
    pmid: oneLine(record.PMID, 20),
    url: oneLine(record.URL, 2000),
    abstract: plainText(record.abstract).slice(0, 20_000),
    language: oneLine(record.language, 30),
    note: oneLine(record.note, 5000),
    tags: Array.isArray(record.keyword)
      ? record.keyword.map((tag) => oneLine(tag, 100)).filter(Boolean)
      : typeof record.keyword === "string"
        ? record.keyword
            .split(/[,;]/)
            .map((tag) => tag.trim())
            .filter(Boolean)
        : [],
    // CSL ids are often URLs (DataCite, Zotero); only a key-like id is a key.
    citationKey:
      [record["citation-key"], record.id]
        .map((value) => oneLine(value, 120))
        .find(
          (value) => /^[A-Za-z][\w:.\-+/]*$/.test(value) && !/^https?:/i.test(value),
        ) ?? "",
    pdfUrls,
  };
}

const cslTypes: Record<ItemType, string> = {
  "article-journal": "article-journal",
  "paper-conference": "paper-conference",
  preprint: "article",
  book: "book",
  chapter: "chapter",
  thesis: "thesis",
  report: "report",
  dataset: "dataset",
  webpage: "webpage",
  manuscript: "manuscript",
  other: "document",
};

function cslDate(date: string) {
  const parts = date.split("-").map(Number).filter(Number.isFinite);
  return parts.length ? { "date-parts": [parts] } : undefined;
}

function cslNames(item: Item, role: CreatorRole) {
  const names = item.creators
    .filter((creator) => creator.role === role)
    .map((creator) =>
      creator.literal
        ? { literal: creator.literal }
        : { family: creator.family, given: creator.given || undefined },
    );
  return names.length ? names : undefined;
}

/** An item → CSL-JSON, with its citation key as the id. */
export function itemToCsl(item: Item): Record<string, unknown> {
  const record: Record<string, unknown> = {
    id: item.citationKey || item.id,
    "citation-key": item.citationKey || undefined,
    type: cslTypes[item.type],
    title: item.title || undefined,
    author: cslNames(item, "author"),
    editor: cslNames(item, "editor"),
    translator: cslNames(item, "translator"),
    issued: cslDate(item.date),
    "container-title": item.containerTitle || undefined,
    volume: item.volume || undefined,
    issue: item.issue || undefined,
    page: item.pages || undefined,
    publisher: item.publisher || undefined,
    "publisher-place": item.place || undefined,
    edition: item.edition || undefined,
    DOI: item.doi || undefined,
    ISBN: item.isbn || undefined,
    ISSN: item.issn || undefined,
    PMID: item.pmid || undefined,
    URL: item.url || (item.arxiv ? `https://arxiv.org/abs/${item.arxiv}` : undefined),
    abstract: item.abstract || undefined,
    language: item.language || undefined,
    note: item.note || undefined,
    keyword: item.tags.length ? item.tags.join(", ") : undefined,
  };
  if (item.arxiv) {
    record.number = `arXiv:${item.arxiv}`;
    record.publisher ??= "arXiv";
  }
  return Object.fromEntries(
    Object.entries(record).filter(([, value]) => value !== undefined),
  );
}
