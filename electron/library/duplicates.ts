// Is this already in the library? Identifiers first, then title and year.
import { isbn13 } from "./identifiers.js";
import { normalizedTitle, yearOf } from "./text.js";
import type { Item, ItemDraft } from "./types.js";

/**
 * Looks a paper up by its identifiers and title. An index, because importing a
 * large .bib file asks once per entry.
 */
export class DuplicateIndex {
  private readonly identifiers = new Map<string, Item>();
  private readonly titles = new Map<string, Item[]>();

  constructor(items: Item[]) {
    for (const item of items) this.add(item);
  }

  add(item: Item): void {
    if (item.deleted) return;
    for (const key of identifierKeys(item)) {
      if (!this.identifiers.has(key)) this.identifiers.set(key, item);
    }
    const title = normalizedTitle(item.title);
    const sameTitle = this.titles.get(title);
    if (sameTitle) sameTitle.push(item);
    else this.titles.set(title, [item]);
  }

  find(draft: ItemDraft): Item | null {
    for (const key of identifierKeys(draft)) {
      const match = this.identifiers.get(key);
      if (match) return match;
    }
    const title = normalizedTitle(draft.title);
    if (title.length < 12) return null;
    const doi = draft.doi?.toLowerCase();
    const year = yearOf(draft.date ?? "");
    return (
      this.titles.get(title)?.find(
        (item) =>
          (!year || !yearOf(item.date) || yearOf(item.date) === year) &&
          // Same title, different identifiers: different works (a preprint and
          // its journal version are both kept).
          !(doi && item.doi && item.doi.toLowerCase() !== doi),
      ) ?? null
    );
  }
}

function identifierKeys(
  record: Pick<ItemDraft, "doi" | "arxiv" | "isbn" | "pmid">,
): string[] {
  return [
    record.doi ? `doi:${record.doi.toLowerCase()}` : "",
    record.arxiv ? `arxiv:${record.arxiv}` : "",
    record.isbn ? `isbn:${isbn13(record.isbn)}` : "",
    record.pmid ? `pmid:${record.pmid}` : "",
  ].filter(Boolean);
}

export function findDuplicate(items: Item[], draft: ItemDraft): Item | null {
  return new DuplicateIndex(items).find(draft);
}

const otherWork = (a: Item, b: Item) =>
  Boolean(a.doi && b.doi && a.doi.toLowerCase() !== b.doi.toLowerCase());

/** Items that are the same paper, in groups of two or more, newest group first. */
export function duplicateGroups(items: Item[]): Item[][] {
  const index = new DuplicateIndex([]);
  const groupOf = new Map<string, Item[]>();
  for (const item of items) {
    if (item.deleted) continue;
    const match = index.find(item);
    if (match) {
      const group = groupOf.get(match.id) ?? [match];
      // An entry without a DOI resembles both a preprint and its journal
      // version; it must not bring those two together.
      const shared = identifierKeys(item).some((key) =>
        identifierKeys(match).includes(key),
      );
      if (!shared && group.some((other) => otherWork(other, item))) continue;
      group.push(item);
      groupOf.set(match.id, group);
      groupOf.set(item.id, group);
    }
    index.add(item);
  }
  return [...new Set(groupOf.values())];
}
