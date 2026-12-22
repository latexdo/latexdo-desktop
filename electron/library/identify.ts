/*
 * Which published paper is this PDF? The identifiers printed on its first
 * page are tried first, then a search by title in Crossref and arXiv. A record
 * counts only when its title is the one on the page: a DOI found in a PDF is
 * often that of a paper it cites. Only the title or the identifier is sent.
 */
import type { Fetchers } from "./fetchers.js";
import { isUnanswered } from "./http.js";
import { extractIdentifiers } from "./identifiers.js";
import { normalizedTitle } from "./text.js";
import type { Identifier, Item, ItemDraft, PdfFacts } from "./types.js";

/** Words split at a line's end, or spaced letters, must not matter. */
const squash = (value: string) => normalizedTitle(value).replaceAll(" ", "");
/** The title stands at the start of a page; references do not. */
const titleArea = 1500;
const minTitle = 12;

export async function identifyPaper(
  fetchers: Fetchers,
  item: Pick<Item, "title" | "doi" | "arxiv" | "isbn" | "pmid">,
  facts: PdfFacts,
): Promise<ItemDraft | null> {
  // The person's own identifiers are right by definition.
  const own = (["doi", "arxiv", "isbn", "pmid"] as const).find((type) => item[type]);
  if (own) return fetchers.lookup({ type: own, value: item[own] });

  const top = squash(facts.text.slice(0, titleArea * 2)).slice(0, titleArea);
  const titles = [...new Set([...facts.titles, item.title])]
    .map((title) => title.replace(/\s+/g, " ").trim().slice(0, 300))
    .filter((title) => squash(title).length >= minTitle);
  const same = (draft: ItemDraft) => {
    const title = squash(draft.title);
    if (title.length < minTitle) return false;
    return top.includes(title) || titles.some((entry) => squash(entry) === title);
  };

  let unreachable: unknown = null;
  const attempt = async (work: () => Promise<ItemDraft[]>) => {
    try {
      return (await work()).find(same) ?? null;
    } catch (error) {
      if (isUnanswered(error)) unreachable = error;
      return null;
    }
  };
  // arXiv first: its stamp is on the paper itself.
  const order: Identifier["type"][] = ["arxiv", "doi", "pmid", "isbn"];
  const identifiers = extractIdentifiers(facts.text)
    .sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type))
    .slice(0, 4);
  for (const identifier of identifiers) {
    const found = await attempt(async () => [await fetchers.lookup(identifier)]);
    if (found) return found;
  }
  for (const title of titles.slice(0, 2)) {
    const found =
      (await attempt(() => fetchers.crossrefByTitle(title))) ??
      (await attempt(() => fetchers.arxivByTitle(title)));
    if (found) return found;
  }
  // "Not found" must mean that somebody was asked.
  if (unreachable) throw unreachable;
  return null;
}
