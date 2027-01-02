/* What can be done with papers, for every menu that shows it. */
import { FileDown, Highlighter, ScanSearch } from "lucide-react";
import type {
  CommentFormat,
  Creator,
  ExportFolderOptions,
  ExportFormat,
  Item,
  ItemChanges,
} from "../../../electron/library/types";
import type { MenuEntry } from "./LibraryMenu";

export const exportLabels: Record<ExportFormat, string> = {
  bibtex: "BibTeX",
  biblatex: "biblatex",
  "csl-json": "CSL-JSON",
  ris: "RIS",
};
const commentLabels: Record<CommentFormat, string> = {
  markdown: "Markdown",
  text: "plain text",
};

const counted = (count: number, one: string) =>
  `${count} ${one}${count === 1 ? "" : "s"}`;

/** Copies the references, or saves them; the words to say when it is done. */
export async function exportReferences(
  items: readonly Item[],
  format: ExportFormat,
  /** The name of the file; none copies. */
  name?: string,
): Promise<string> {
  const ids = items.map(({ id }) => id);
  const { library } = window.latexdo;
  if (name !== undefined) {
    const file = await library.exportFile(ids, format, name);
    return file ? `Saved ${file}` : "";
  }
  await navigator.clipboard.writeText(await library.exportText(ids, format));
  return `Copied ${counted(ids.length, "reference")} as ${exportLabels[format]}.`;
}

async function exportComments(
  items: readonly Item[],
  format: CommentFormat,
  name?: string,
): Promise<string> {
  const ids = items.map(({ id }) => id);
  const { library } = window.latexdo;
  if (name !== undefined) {
    const file = await library.commentsFile(
      ids,
      format,
      `${name} - comments`.slice(-300),
    );
    return file ? `Saved ${file}` : "";
  }
  await navigator.clipboard.writeText(await library.commentsText(ids, format));
  const count = items.reduce((total, item) => total + item.annotations.length, 0);
  return `Copied ${counted(count, "comment")}.`;
}

/** Asks for a place and saves there; the words to say when it is done. */
export async function exportFolder(
  items: readonly Item[],
  options: ExportFolderOptions,
  name: string,
): Promise<string> {
  const done = await window.latexdo.library.exportFolder(
    items.map(({ id }) => id),
    options,
    name,
  );
  if (!done) return "";
  return `Saved ${done.folder}${
    done.withoutPdf ? `. ${counted(done.withoutPdf, "paper")} without a PDF here` : ""
  }`;
}

/** "Export" and "Extract comments", for one paper or a whole collection. */
export function takeOutEntries(
  items: readonly Item[],
  name: string,
  run: (work: Promise<string>) => void,
  /** Asks how they are wanted. */
  onExport: (items: readonly Item[], name: string) => void,
): MenuEntry[] {
  if (!items.length) return [];
  const commentFormats = Object.keys(commentLabels) as CommentFormat[];
  return [
    { label: "Export…", icon: FileDown, run: () => onExport(items, name) },
    ...(items.some((item) => item.annotations.length)
      ? [
          {
            label: "Extract comments",
            icon: Highlighter,
            entries: [
              ...commentFormats.map((format) => ({
                label: `Copy as ${commentLabels[format]}`,
                run: () => run(exportComments(items, format)),
              })),
              { heading: "" },
              ...commentFormats.map((format) => ({
                label: `Save as ${commentLabels[format]}…`,
                run: () => run(exportComments(items, format, name)),
              })),
            ],
          },
        ]
      : []),
  ];
}

export const completeEntry = (run: () => void): MenuEntry => ({
  label: "Complete the details",
  icon: ScanSearch,
  run,
});

/** A paper that cannot be cited properly as it is. */
export const isIncomplete = (item: Item) =>
  !item.deleted &&
  (!item.creators.length ||
    !item.date ||
    (!item.doi && !item.arxiv && !item.isbn && !item.pmid && !item.url));

export const localPdfOf = (item: Item) =>
  item.attachments.find(
    ({ kind, contentType }) => kind !== "link" && contentType === "application/pdf",
  );

const names = (creators: readonly Creator[]) =>
  creators
    .map(({ literal, family, given }) => literal || `${given} ${family}`.trim())
    .join(", ");

/** Names of the fields, in the order they are read. */
const fields: [keyof ItemChanges, string][] = [
  ["title", "Title"],
  ["creators", "Authors"],
  ["date", "Date"],
  ["containerTitle", "Published in"],
  ["volume", "Volume"],
  ["issue", "Issue"],
  ["pages", "Pages"],
  ["publisher", "Publisher"],
  ["doi", "DOI"],
  ["arxiv", "arXiv"],
  ["isbn", "ISBN"],
  ["issn", "ISSN"],
  ["pmid", "PubMed"],
  ["url", "Link"],
  ["language", "Language"],
  ["abstract", "Abstract"],
];

export interface FieldChange {
  field: keyof ItemChanges;
  label: string;
  before: string;
  after: string;
}

const shown = (value: unknown) =>
  Array.isArray(value) ? names(value as Creator[]) : String(value ?? "").trim();
const bare = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** What a record adds to a paper, and where the two do not agree. */
export function compareDetails(item: Item, details: ItemChanges) {
  const missing: FieldChange[] = [];
  const different: FieldChange[] = [];
  for (const [field, label] of fields) {
    const before = shown(item[field as keyof Item]);
    const after = shown(details[field]);
    if (!after || bare(before) === bare(after)) continue;
    (before ? different : missing).push({ field, label, before, after });
  }
  return { missing, different };
}

/** Only what the paper does not have yet. */
export const onlyMissing = (item: Item, details: ItemChanges): ItemChanges =>
  Object.fromEntries(
    compareDetails(item, details).missing.map(({ field }) => [field, details[field]]),
  );
