import {
  Book,
  BookMarked,
  ClipboardList,
  Database,
  File,
  FileClock,
  Globe,
  GraduationCap,
  Newspaper,
  Presentation,
  ScrollText,
  type LucideIcon,
} from "lucide-react";
// What the item list shows: which items, in which order, how they read.
import {
  mainLibraryId,
  shareRead,
  type Collection,
  type Item,
  type ItemType,
  type LibrarySnapshot,
} from "../../../electron/library/types";

/** Part of one library; the main one unless another is named. */
export type View =
  | { kind: "all" | "unfiled" | "duplicates" | "trash"; library?: string }
  | { kind: "collection"; id: string }
  /** How the papers of a library, or of one collection in it, relate. */
  | { kind: "graph"; library?: string; collection?: string; discover?: boolean };

export function viewLibrary(view: View, collections: Collection[]): string {
  return (
    (view.kind === "collection"
      ? collections.find((entry) => entry.id === view.id)?.libraryId
      : view.library) ?? mainLibraryId
  );
}

/**
 * The view to show once the library changed, by whoever: itself while what it
 * shows is still there, and otherwise the nearest thing that is.
 */
export function existingView(
  view: View,
  before: LibrarySnapshot | null,
  now: LibrarySnapshot,
): View {
  if (
    view.kind === "collection" &&
    now.collections.some((entry) => entry.id === view.id)
  )
    return view;
  const library = viewLibrary(view, before?.collections ?? []);
  if (!now.libraries.some((entry) => entry.id === library)) return { kind: "all" };
  return view.kind === "collection" ? { kind: "all", library } : view;
}

const lastViewKey = "latexdo.library.last-view";

/** Where the person was when the library was last open. */
export function loadLastView(): View {
  try {
    const saved = JSON.parse(localStorage.getItem(lastViewKey) ?? "") as View;
    if (saved.kind === "collection" && typeof saved.id === "string") return saved;
    if (["all", "unfiled", "duplicates", "trash", "graph"].includes(saved.kind))
      return saved;
  } catch {
    // Nothing kept yet, or not readable: start at the beginning.
  }
  return { kind: "all" };
}

export function saveLastView(view: View): void {
  // A search online starts when it is asked for, not with the app.
  const kept = view.kind === "graph" ? { ...view, discover: undefined } : view;
  localStorage.setItem(lastViewKey, JSON.stringify(kept));
}

export type ReadingStatus = "new" | "reading" | "finished";

export interface Progress {
  status: ReadingStatus;
  /** Pages read, 0 to 100. */
  percent: number;
  page: number;
  pages: number;
  openedAt: string;
  attachmentId: string | null;
}

/** How far an item was read, from the PDF that was open last. */
export function progressOf(item: Item): Progress {
  const last = item.attachments
    .filter((entry) => entry.reading)
    .sort((a, b) => b.reading!.openedAt.localeCompare(a.reading!.openedAt))[0];
  const reading = last?.reading;
  const percent = reading ? Math.round(shareRead(reading) * 100) : 0;
  return {
    // Opening a paper is a look at it; reading starts with the first page read.
    status: item.finishedAt ? "finished" : reading?.seen.length ? "reading" : "new",
    percent: item.finishedAt ? 100 : percent,
    page: reading?.page ?? 0,
    pages: reading?.pages ?? 0,
    openedAt: reading?.openedAt ?? item.finishedAt,
    attachmentId: last?.id ?? null,
  };
}

const isPdf = (attachment: Item["attachments"][number]) =>
  attachment.contentType === "application/pdf";

/** What "Read" opens: the PDF read last, a file here, or one to download. */
export function readableAttachment(item: Item) {
  return (
    item.attachments.find((entry) => entry.id === progressOf(item).attachmentId) ??
    item.attachments.find((entry) => entry.kind !== "link" && isPdf(entry)) ??
    item.attachments.find(isPdf) ??
    null
  );
}

/** Drag data types: items, or a folder, dragged onto a folder. */
export const itemsDragType = "application/x-latexdo-library-items";
export const folderDragType = "application/x-latexdo-library-folder";

export type SortKey = "added" | "read" | "title" | "creator" | "year";

export const typeLabels: Record<ItemType, string> = {
  "article-journal": "Journal article",
  "paper-conference": "Conference paper",
  preprint: "Preprint",
  book: "Book",
  chapter: "Book chapter",
  thesis: "Thesis",
  report: "Report",
  dataset: "Dataset",
  webpage: "Web page",
  manuscript: "Manuscript",
  other: "Document",
};

export const typeIcons: Record<ItemType, LucideIcon> = {
  "article-journal": Newspaper,
  "paper-conference": Presentation,
  preprint: FileClock,
  book: Book,
  chapter: BookMarked,
  thesis: GraduationCap,
  report: ClipboardList,
  dataset: Database,
  webpage: Globe,
  manuscript: ScrollText,
  other: File,
};

/** "Doe", "Doe and Roe", "Doe et al." */
export function creatorSummary(item: Pick<Item, "creators">): string {
  const authors = item.creators.filter((creator) => creator.role === "author");
  const list = authors.length ? authors : item.creators;
  const name = (index: number) =>
    list[index].literal || list[index].family || list[index].given;
  if (!list.length) return "";
  if (list.length === 1) return name(0);
  if (list.length === 2) return `${name(0)} and ${name(1)}`;
  return `${name(0)} et al.`;
}

export function year(item: Pick<Item, "date">): string {
  return /^\d{4}/.exec(item.date)?.[0] ?? "";
}

/** A folder and the ones it is in, outermost first. */
export function folderTrail(collections: Collection[], id: string): Collection[] {
  const trail: Collection[] = [];
  for (let next: string | null = id; next; ) {
    const folder = collections.find((entry) => entry.id === next);
    if (!folder || trail.includes(folder)) break;
    trail.unshift(folder);
    next = folder.parentId;
  }
  return trail;
}

/** "Thesis/Methods" */
export function folderPath(collections: Collection[], id: string): string {
  return folderTrail(collections, id)
    .map((folder) => folder.name)
    .join("/");
}

/** Collections inside a collection, all the way down. */
export function descendants(collections: Collection[], id: string): Set<string> {
  const found = new Set([id]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const collection of collections) {
      if (
        collection.parentId &&
        found.has(collection.parentId) &&
        !found.has(collection.id)
      ) {
        found.add(collection.id);
        grew = true;
      }
    }
  }
  return found;
}

function haystack(item: Item): string {
  return [
    item.title,
    item.creators
      .map((creator) => `${creator.given} ${creator.family} ${creator.literal ?? ""}`)
      .join(" "),
    item.date,
    item.containerTitle,
    item.publisher,
    item.doi,
    item.isbn,
    item.arxiv,
    item.citationKey,
    item.tags.join(" "),
    item.note,
    ...item.annotations.map((entry) => `${entry.quote} ${entry.comment}`),
  ]
    .join(" ")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

/** Items of a view, matching every word of the search and the chosen tag. */
export function visibleItems(
  items: Item[],
  collections: Collection[],
  view: View,
  search: string,
  tag: string | null,
  sort: SortKey,
  status: ReadingStatus | null = null,
): Item[] {
  const library = viewLibrary(view, collections);
  const words = search
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  const inCollection =
    view.kind === "collection" ? descendants(collections, view.id) : null;
  const list = items.filter((item) => {
    if (item.libraryId !== library) return false;
    if (status && progressOf(item).status !== status) return false;
    if (view.kind === "trash" ? !item.deleted : item.deleted) return false;
    if (view.kind === "unfiled" && item.collections.length) return false;
    if (inCollection && !item.collections.some((id) => inCollection.has(id)))
      return false;
    if (tag && !item.tags.includes(tag)) return false;
    if (words.length) {
      const text = haystack(item);
      if (!words.every((word) => text.includes(word))) return false;
    }
    return true;
  });
  const compare = {
    added: (a: Item, b: Item) => b.addedAt.localeCompare(a.addedAt),
    read: (a: Item, b: Item) =>
      progressOf(b).openedAt.localeCompare(progressOf(a).openedAt),
    title: (a: Item, b: Item) =>
      a.title.localeCompare(b.title, undefined, { sensitivity: "base" }),
    creator: (a: Item, b: Item) =>
      creatorSummary(a).localeCompare(creatorSummary(b), undefined, {
        sensitivity: "base",
      }),
    year: (a: Item, b: Item) => year(b).localeCompare(year(a)),
  }[sort];
  return [...list].sort(compare);
}

/** Every tag in a set of items, most used first. */
export function tagCounts(items: Item[]): Array<{ tag: string; count: number }> {
  const counts = new Map<string, number>();
  for (const item of items) {
    if (item.deleted) continue;
    for (const tag of item.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  }
  return [...counts]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

/** Collections as an indented, alphabetical tree. */
export function collectionTree(
  collections: Collection[],
): Array<{ collection: Collection; depth: number }> {
  const rows: Array<{ collection: Collection; depth: number }> = [];
  const visit = (parentId: string | null, depth: number) => {
    collections
      .filter((collection) => collection.parentId === parentId)
      .sort((a, b) => a.name.localeCompare(b.name))
      .forEach((collection) => {
        rows.push({ collection, depth });
        if (depth < 100) visit(collection.id, depth + 1);
      });
  };
  visit(null, 0);
  return rows;
}

/** One line for the clipboard: "Doe et al. (2024). Title. Journal." */
export function shortReference(item: Item): string {
  const parts = [
    `${creatorSummary(item) || "Anonymous"}${year(item) ? ` (${year(item)})` : ""}.`,
    `${item.title}.`,
    item.containerTitle ? `${item.containerTitle}.` : "",
    item.doi ? `https://doi.org/${item.doi}` : item.url,
  ];
  return parts.filter(Boolean).join(" ");
}

export function bytes(value: number): string {
  if (!Number.isFinite(value) || value < 0) return "–";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let size = value;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit += 1;
  }
  return `${size >= 100 || unit === 0 ? Math.round(size) : size.toFixed(1)} ${units[unit]}`;
}

export function dateTime(value: number | string): string {
  const time = typeof value === "number" ? value : Date.parse(value);
  if (!Number.isFinite(time)) return "–";
  return new Date(time).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
