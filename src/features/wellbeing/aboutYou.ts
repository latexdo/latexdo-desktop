/*
 * What the setup learns about someone's work: who they are among the people with
 * their name, and the keywords the news will be about. Kept once setup is done.
 */
import type { AuthorMatch } from "../../../electron/library/types";
import { fetchJson } from "../scholarly/scholarlyClient";
import type { PaperRef } from "../ai/researcherProfile";
import { findInterests } from "./interests";
import { changeWellbeing, wellbeingSettings } from "./wellbeingSettings";
import { withoutTags } from "./withoutTags";

export interface AboutYou {
  /** Who they said they are; null when nobody was it. */
  person: AuthorMatch | null;
  papers: PaperRef[];
  suggested: string[];
  chosen: string[];
}

/** The news asks about this many subjects, and no more. */
export const mostKeywords = 6;
const mostSuggested = 10;

export const sameWords = (left: string, right: string) =>
  left.toLowerCase() === right.toLowerCase();
const has = (list: readonly string[], entry: string) =>
  list.some((other) => sameWords(other, entry));

interface Work {
  title?: unknown;
  doi?: unknown;
  publication_year?: unknown;
  keywords?: { display_name?: unknown; score?: unknown }[] | null;
}

/** Names of whole fields and of methods everyone uses: no news in those. */
const tooBroad =
  /^(?:computer science|mathematics|physics|biology|chemistry|medicine|psychology|sociology|economics|engineering|philosophy|history|political science|humans?|algorithms?|artificial intelligence|data mining|software|case study|literature review|surveys?|questionnaires?|statistics)$/i;

/** One form for "models" and "model", and for "CRISPR/Cas9" and "CRISPR-Cas9". */
const plain = (words: string) =>
  ` ${(words.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
    .map((word) => (word.length > 4 && /[^s]s$/.test(word) ? word.slice(0, -1) : word))
    .join(" ")} `;

/** The keywords that come back in someone's papers, mostly the recent ones. */
export function keywordsOf(works: readonly Work[], year: number): string[] {
  const found = new Map<string, { name: string; score: number; papers: number }>();
  for (const work of works) {
    const age = Math.max(0, year - (Number(work.publication_year) || year - 10));
    const weight = Math.max(0.15, 0.5 ** (age / 6));
    const seen = new Set<string>();
    for (const keyword of work.keywords ?? []) {
      const name =
        typeof keyword.display_name === "string" ? keyword.display_name.trim() : "";
      const key = plain(name);
      if (!name || name.length > 60 || tooBroad.test(name) || seen.has(key)) continue;
      seen.add(key);
      const entry = found.get(key) ?? { name, score: 0, papers: 0 };
      entry.score += weight * (Number(keyword.score) || 0.3);
      entry.papers += 1;
      found.set(key, entry);
    }
  }
  const ranked = [...found]
    // Once is chance, unless there is little to go by.
    .filter(([, { papers }]) => papers > 1 || works.length < 6)
    .sort((a, b) => b[1].score - a[1].score);
  const chosen: typeof ranked = [];
  for (const entry of ranked) {
    // "mutation testing" and "mutation testing tools" are one choice.
    if (chosen.some(([key]) => key.includes(entry[0]) || entry[0].includes(key)))
      continue;
    chosen.push(entry);
    if (chosen.length === mostSuggested) break;
  }
  return chosen.map(([, { name }]) => name);
}

/** Their latest papers, and what these are about. */
export async function readWork(
  person: AuthorMatch,
): Promise<Pick<AboutYou, "papers" | "suggested">> {
  const url = new URL("https://api.openalex.org/works");
  url.search = new URLSearchParams({
    filter: /^A\d+$/.test(person.id)
      ? `author.id:${person.id}`
      : `author.orcid:${person.orcid}`,
    sort: "publication_date:desc",
    "per-page": "200",
    select: "title,doi,publication_year,keywords",
  }).toString();
  const json = (await fetchJson(url.toString())) as { results?: Work[] };
  const works = (json.results ?? []).filter((work) => typeof work.title === "string");
  const papers = works.map(({ title, doi, publication_year: year }) => ({
    title: withoutTags(title as string).trim(),
    ...(typeof year === "number" ? { year: String(year) } : {}),
    ...(typeof doi === "string"
      ? { doi: doi.replace(/^https?:\/\/doi\.org\//i, "") }
      : {}),
  }));
  const keywords = keywordsOf(works, new Date().getFullYear());
  const suggested = [
    ...keywords,
    ...(keywords.length < 3
      ? [
          ...findInterests(papers.map(({ title }) => ({ title, own: true }))),
          ...person.topics,
        ]
      : []),
  ];
  return {
    papers,
    suggested: suggested.filter(
      (entry, at) => suggested.findIndex((other) => sameWords(other, entry)) === at,
    ),
  };
}

/** The news is about what was chosen, and not about what was left. */
export function keepKeywords({ suggested, chosen }: AboutYou): void {
  const { interests, notInterested, avoid } = wellbeingSettings.get();
  const left = suggested.filter((entry) => !has(chosen, entry));
  const others = (list: string[]) =>
    list.filter((entry) => !has(chosen, entry) && !has(left, entry));
  changeWellbeing({
    interests: [...chosen, ...others(interests)],
    notInterested: [...others(notInterested), ...left],
    avoid: avoid.filter((entry) => !has(chosen, entry)),
  });
}
