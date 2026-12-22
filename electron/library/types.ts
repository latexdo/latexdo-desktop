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
}

export interface Item {
  id: string;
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
  name: string;
  parentId: string | null;
}

/** Items to put in a folder, or (null) to leave outside every folder. */
export interface ItemMove {
  ids: string[];
  to: string | null;
}

export interface LibrarySnapshot {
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

export type ExportFormat = "bibtex" | "biblatex" | "csl-json" | "ris";

/** Where a list of papers comes from; "link" is any web address. */
export const sourceKinds = ["orcid", "arxiv-author", "arxiv-topic", "link"] as const;
export type SourceKind = (typeof sourceKinds)[number];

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
