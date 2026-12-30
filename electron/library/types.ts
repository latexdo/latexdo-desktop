/*
 * The reference library: one personal collection of papers, shared by every
 * project. The same code as the LatexDo Library app (latexdo-library).
 * Types shared by the main process, the preload bridge and the window.
 */

/** CSL item types: the vocabulary citation styles and BibTeX mapping speak. */
export const itemTypes = [
  "article-journal",
  "paper-conference",
  "preprint",
  "book",
  "chapter",
  "thesis",
  "report",
  "dataset",
  "webpage",
  "manuscript",
  "other",
] as const;
export type ItemType = (typeof itemTypes)[number];

export const creatorRoles = ["author", "editor", "translator"] as const;
export type CreatorRole = (typeof creatorRoles)[number];

export interface Creator {
  role: CreatorRole;
  family: string;
  given: string;
  /** An organisation or a name that must not be split ("CERN", "The Rust Team"). */
  literal?: string;
}

/**
 * How a file belongs to an item (the three ways Zotero distinguishes):
 * - "link": only its address is kept; nothing is downloaded (the default);
 * - "stored": a copy lives in this library's storage folder;
 * - "file": a file somewhere on this computer, left where it is.
 */
export type AttachmentKind = "link" | "stored" | "file";

/** Where a PDF link came from, for the reader to judge it. */
export type AttachmentSource = "doi" | "url" | "oa" | "arxiv" | "pmc" | "user";

export interface Attachment {
  id: string;
  kind: AttachmentKind;
  title: string;
  /** link: the PDF (or page) address. stored: the address it was downloaded from. */
  url?: string;
  /** stored: relative to the storage folder. file: absolute. */
  path?: string;
  contentType: string;
  source: AttachmentSource;
  /** Open-access version, when known: submitted, accepted or published. */
  version?: "submittedVersion" | "acceptedVersion" | "publishedVersion";
  size?: number;
  addedAt: string;
  /** How far this PDF was read in LatexDo. */
  reading?: Reading;
}

export interface Reading {
  /** The page at the top of the window, from 1. */
  page: number;
  /** How far down that page, 0 to 1. */
  offset: number;
  pages: number;
  /** The pages that stayed on the screen long enough to be read. */
  seen: number[];
  /** The page the references start on, when known: what follows is optional. */
  body?: number;
  openedAt: string;
}

/** How much of the paper itself was read, 0 to 1. */
export function shareRead({ pages, seen, body }: Reading): number {
  const last = body ?? pages;
  return seen.filter((page) => page <= last).length / last;
}

/** Read to the end, give or take a page someone leafed past. */
export function readThrough(reading: Reading): boolean {
  const last = reading.body ?? reading.pages;
  return shareRead(reading) >= 0.9 && reading.seen.some((page) => page >= last);
}

export const annotationColors = ["yellow", "green", "blue", "pink", "orange"] as const;
export type AnnotationColor = (typeof annotationColors)[number];

/** A highlighted passage, with or without a comment, or a comment on a page. */
export interface Annotation {
  id: string;
  attachmentId: string;
  page: number;
  color: AnnotationColor;
  /** The passage; empty for a comment on the page. */
  quote: string;
  comment: string;
  /** Where the passage is, as fractions of the page. */
  rects: Array<{ x: number; y: number; width: number; height: number }>;
  createdAt: string;
  modifiedAt: string;
}

export type CommentFormat = "markdown" | "text";

/** The library everyone starts with; it cannot be deleted. */
export const mainLibraryId = "MAIN2222";

/** One of the person's libraries: its own items, collections and trash. */
export interface LibraryInfo {
  id: string;
  name: string;
}

export interface Item {
  id: string;
  libraryId: string;
  type: ItemType;
  title: string;
  creators: Creator[];
  /** "2024", "2024-03" or "2024-03-17". */
  date: string;
  /** Journal, proceedings or book the item is part of. */
  containerTitle: string;
  volume: string;
  issue: string;
  pages: string;
  publisher: string;
  place: string;
  edition: string;
  doi: string;
  isbn: string;
  issn: string;
  arxiv: string;
  pmid: string;
  url: string;
  abstract: string;
  language: string;
  note: string;
  tags: string[];
  collections: string[];
  citationKey: string;
  attachments: Attachment[];
  annotations: Annotation[];
  /** When it was read to the end, or marked as read; "" until then. */
  finishedAt: string;
  addedAt: string;
  modifiedAt: string;
  /** In the trash; emptied for good from there. */
  deleted: boolean;
  /** Which service the metadata came from. */
  source: string;
}

/** The fields a person may edit in the window. */
export const editableFields = [
  "type",
  "title",
  "date",
  "containerTitle",
  "volume",
  "issue",
  "pages",
  "publisher",
  "place",
  "edition",
  "doi",
  "isbn",
  "issn",
  "arxiv",
  "pmid",
  "url",
  "abstract",
  "language",
  "note",
  "citationKey",
] as const;
export type EditableField = (typeof editableFields)[number];

export interface ItemChanges extends Partial<Pick<Item, EditableField>> {
  creators?: Creator[];
  tags?: string[];
  collections?: string[];
}

export interface Collection {
  id: string;
  libraryId: string;
  name: string;
  parentId: string | null;
}

/**
 * Items to put in a folder, or (null) to leave outside every folder. A folder
 * of another library, or `libraryId`, takes them to that library.
 */
export interface ItemMove {
  ids: string[];
  to: string | null;
  libraryId?: string;
}

export interface LibrarySnapshot {
  libraries: LibraryInfo[];
  items: Item[];
  collections: Collection[];
  storagePath: string;
}

/** A metadata record before it becomes an item (fetcher output). */
export type ItemDraft = Partial<Omit<Item, "id" | "addedAt" | "modifiedAt">> & {
  title: string;
  /** PDF addresses the source already knows (arXiv, citation_pdf_url…). */
  pdfUrls?: Array<{ url: string; source: AttachmentSource }>;
};

export type IdentifierType = "doi" | "arxiv" | "isbn" | "pmid";

export interface Identifier {
  type: IdentifierType;
  value: string;
}

/** What happened to each identifier or link of an "Add" request. */
export interface AddOutcome {
  input: string;
  status: "added" | "duplicate" | "failed";
  itemId?: string;
  title?: string;
  error?: string;
  /** A PDF link was found and attached. */
  pdf?: boolean;
}

export interface FindPdfResult {
  item: Item;
  found: boolean;
  /** The addresses that were tried, for the person to see why none worked. */
  tried: string[];
}

/** What happened to each PDF of an import. */
export interface PdfImport {
  file: string;
  status: "added" | "duplicate" | "failed";
  itemId?: string;
  attachmentId?: string;
  error?: string;
}

/** What the window read in a PDF, to find the paper online. */
export interface PdfFacts {
  /** The largest text of the first page, or the title in the file. */
  titles: string[];
  /** The start of the first page. */
  text: string;
}

/** A published record that is the same paper; saved only when accepted. */
export interface PaperMatch {
  details: ItemChanges;
  service: string;
  /** Another item of this library that is this paper already. */
  duplicateId: string | null;
}

export type ExportFormat = "bibtex" | "biblatex" | "csl-json" | "ris";
/** One file for all papers, a file for each, or a folder for each. */
export type ExportLayout = "merged" | "files" | "folders";

export interface ExportFolderOptions {
  format: ExportFormat;
  layout: ExportLayout;
  /** Copies of the PDFs that are on this computer. */
  pdfs: boolean;
  /** Highlights and comments, as Markdown. */
  comments: boolean;
}

export interface ExportFolderResult {
  folder: string;
  /** Papers whose PDF was wanted and is not on this computer. */
  withoutPdf: number;
}

/** Where a list of papers comes from; "link" is any web address. */
export const sourceKinds = [
  "author",
  "orcid",
  "arxiv-author",
  "arxiv-topic",
  "link",
] as const;
export type SourceKind = (typeof sourceKinds)[number];

/** One of the people a name can stand for. */
export interface AuthorMatch {
  /** OpenAlex's id ("A5103024730"), or "" for someone only ORCID knows. */
  id: string;
  orcid: string;
  name: string;
  institution: string;
  /** What they mostly write about. */
  topics: string[];
  /** How many papers are known, when the service says. */
  papers: number | null;
}

export interface AuthorSearch {
  matches: AuthorMatch[];
  /** More people have this name than are listed. */
  more: boolean;
  /** One of the services did not answer. */
  partial: boolean;
}

export interface SourceEntry {
  title: string;
  authors: string;
  year: string;
  venue: string;
  /** The library item, when the paper is there already. */
  itemId: string | null;
}

/** The papers a source lists; the app keeps the full records under `id`. */
export interface SourceListing {
  id: string;
  /** A person, a topic or a file: also a good name for a folder. */
  name: string;
  service: string;
  /** All the source has, which can be more than it lists here. */
  total: number;
  entries: SourceEntry[];
}

export interface ImportResult {
  added: number;
  duplicates: number;
  failed: number;
}

// --- Settings ----------------------------------------------------------------

export interface LibrarySettings {
  /** What "Find PDF" does with a PDF it found. */
  pdfMode: "link" | "store";
  /** Look for a PDF right after an item is added. */
  findPdfOnAdd: boolean;
  /**
   * Optional address sent to Crossref and Unpaywall, which ask polite clients
   * for one. Never sent anywhere unless set here.
   */
  contactEmail: string;
  /** Pattern for new citation keys. */
  citationKeyPattern: "authorYear" | "authorYearTitle" | "authorTitleYear";
}

export interface LibrarySettingsState {
  settings: LibrarySettings;
  storagePath: string;
  libraryPath: string;
}
