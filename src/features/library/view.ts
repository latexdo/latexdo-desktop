// What the item list shows: which items, in which order, how they read.
import type { Collection, Item, ItemType } from "../../../electron/library/types";

export type View =
  | { kind: "all" }
  | { kind: "unfiled" }
  | { kind: "trash" }
  | { kind: "collection"; id: string };

/** Drag data types: items, or a folder, dragged onto a folder. */
export const itemsDragType = "application/x-latexdo-library-items";
export const folderDragType = "application/x-latexdo-library-folder";

export type SortKey = "added" | "title" | "creator" | "year";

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
): Item[] {
  const words = search
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  const inCollection =
    view.kind === "collection" ? descendants(collections, view.id) : null;
  const list = items.filter((item) => {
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
