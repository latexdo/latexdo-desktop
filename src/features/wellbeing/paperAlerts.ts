/*
 * A few new papers worth someone's time. Many are looked at and few are shown:
 * a paper has to be about what they work on, not only name it once.
 */
import { fetchJson } from "../scholarly/scholarlyClient";
import type { ScholarlyFetchOptions } from "../scholarly/scholarlyTypes";
import { titleWords } from "../reviewing/outcomes";

export interface NewPaper {
  id: string;
  title: string;
  authors: string[];
  venue: string;
  date: string;
  url: string;
  doi: string;
  /** The interest it is about. */
  because: string;
  /** Opened, saved or sent away: it has said what it had to say. */
  used?: boolean;
}

interface Candidate extends Omit<NewPaper, "because" | "used"> {
  abstract: string;
  /** A journal, a conference, or a server that checks what it takes. */
  known: boolean;
}

const day = 24 * 60 * 60 * 1000;
const lookBack = 45 * day;
/** One question each, so that a loud subject does not drown a quiet one. */
const maxQuestions = 6;

const isoDay = (time: number) => new Date(time).toISOString().slice(0, 10);

/** Letters, digits, spaces and hyphens: the rest is the filter's own language. */
const phrase = (interest: string) =>
  interest
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

export function newPapersUrl(interest: string, now: number): string {
  const url = new URL("https://api.openalex.org/works");
  url.search = new URLSearchParams({
    filter: [
      `title_and_abstract.search:"${phrase(interest)}"`,
      `from_publication_date:${isoDay(now - lookBack)}`,
      `to_publication_date:${isoDay(now)}`,
      "type:article|preprint",
      "is_retracted:false",
      "has_abstract:true",
    ].join(","),
    sort: "relevance_score:desc",
    "per-page": "40",
    select:
      "id,title,publication_date,doi,language,primary_location,authorships,abstract_inverted_index",
  }).toString();
  return url.toString();
}

/**
 * How much it says about a paper that it is on this subject, from the number of
 * papers of the last weeks that are: ten are news, five thousand are noise.
 */
export function tellingWeight(count: number): number {
  return Math.min(1, Math.max(0.2, 1.6 - Math.log10(Math.max(1, count)) / 2.5));
}

function plainAbstract(index: unknown): string {
  if (!index || typeof index !== "object") return "";
  const words: string[] = [];
  for (const [word, places] of Object.entries(index)) {
    if (!Array.isArray(places)) continue;
    for (const place of places) {
      if (Number.isInteger(place) && place >= 0 && place < 3000) words[place] = word;
    }
  }
  return words.filter(Boolean).join(" ");
}

/** Servers with a check at the door; anyone can put anything on the others. */
const trusted =
  /arxiv|biorxiv|medrxiv|chemrxiv|psyarxiv|hal\b|openreview|acl anthology/i;

export function candidates(json: unknown, now: number): Candidate[] {
  const results = (json as { results?: unknown } | null)?.results;
  if (!Array.isArray(results)) return [];
  return results.flatMap((work: Record<string, unknown>) => {
    const title =
      typeof work.title === "string"
        ? work.title
            .replace(/<[^>]+>/g, "")
            .replace(/\s+/g, " ")
            .trim()
        : "";
    const id = typeof work.id === "string" ? work.id : "";
    const date = typeof work.publication_date === "string" ? work.publication_date : "";
    const doi =
      typeof work.doi === "string"
        ? work.doi.replace(/^https?:\/\/doi\.org\//i, "")
        : "";
    const source = (
      work.primary_location as {
        source?: { display_name?: unknown; type?: unknown; is_core?: unknown };
      } | null
    )?.source;
    const venue = typeof source?.display_name === "string" ? source.display_name : "";
    const authors = (Array.isArray(work.authorships) ? work.authorships : [])
      .map(
        (entry: { author?: { display_name?: unknown } }) => entry?.author?.display_name,
      )
      .filter((name): name is string => typeof name === "string");
    if (!title || title.length < 15 || title.length > 250 || !id || !authors.length)
      return [];
    if (
      /^(?:replication package|supplementa|erratum|correction\b|editorial)/i.test(title)
    )
      return [];
    // An upload nobody looked at is no paper to recommend.
    if (source?.type === "repository" && !trusted.test(venue)) return [];
    if (work.language && work.language !== "en") return [];
    if (!date || Date.parse(date) > now) return [];
    return [
      {
        id,
        title,
        authors,
        venue: venue.replace(/\s*\([^)]*\)\s*$/, ""),
        date,
        doi,
        url: doi ? `https://doi.org/${doi}` : id,
        abstract: plainAbstract(work.abstract_inverted_index),
        known:
          source?.is_core === true ||
          source?.type === "conference" ||
          trusted.test(venue),
      },
    ];
  });
}

const stems = (text: string) =>
  [...titleWords(text)].map((word) =>
    word.length > 4 && /[^s]s$/.test(word) ? word.slice(0, -1) : word,
  );

/** How often the phrase is in the text, whatever the plural. */
function mentions(text: string, interest: string): number {
  const own = ` ${stemText(text)} `;
  const wanted = ` ${stemText(interest)} `;
  let count = 0;
  for (let at = own.indexOf(wanted); at >= 0; at = own.indexOf(wanted, at + 1))
    count += 1;
  return count;
}

const stemText = (text: string) =>
  (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
    .map((word) => (word.length > 4 && /[^s]s$/.test(word) ? word.slice(0, -1) : word))
    .join(" ");

export interface Taste {
  interests: readonly string[];
  /** Titles of the papers someone wrote or keeps. */
  titles: readonly string[];
  /** DOIs and titles that must not come up: known, or shown before. */
  known: ReadonlySet<string>;
  /** Per interest, how telling it is; 1 when not known. */
  weights?: ReadonlyMap<string, number>;
  /** Subjects that must not come up. */
  avoid?: readonly string[];
  /** From -1 to 1: what was learned from the papers before. */
  leaning?: (paper: Omit<NewPaper, "used">) => number;
}

export const paperKey = (value: string) =>
  value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** The least a paper needs to be worth interrupting someone for. */
const worthIt = 4;

export function choosePapers(
  found: readonly Candidate[],
  taste: Taste,
  most: number,
): NewPaper[] {
  const vocabulary = new Map<string, number>();
  for (const title of taste.titles)
    for (const word of new Set(stems(title)))
      vocabulary.set(word, (vocabulary.get(word) ?? 0) + 1);
  const ranked = found
    .filter(
      (paper) =>
        !taste.known.has(paperKey(paper.title)) &&
        !(paper.doi && taste.known.has(paperKey(paper.doi))) &&
        // Named once in passing is not what it is about.
        !taste.avoid?.some(
          (subject) =>
            mentions(paper.title, subject) || mentions(paper.abstract, subject) > 1,
        ),
    )
    .flatMap((paper) => {
      let because = "";
      let best = 0;
      let score = 0;
      for (const [place, interest] of taste.interests.entries()) {
        const about =
          Math.min(1, mentions(paper.title, interest)) * 3 +
          Math.min(3, mentions(paper.abstract, interest)) * 0.8;
        // What someone does most comes first.
        const weighted =
          about * (taste.weights?.get(interest) ?? 1) * (1 - Math.min(place, 8) * 0.03);
        score += weighted;
        if (weighted > best) {
          best = weighted;
          because = interest;
        }
      }
      if (!because) return [];
      // Words of the title that also stand in the titles they know.
      const words = stems(paper.title);
      const shared = words.filter((word) => vocabulary.has(word)).length;
      score += words.length ? (3 * shared) / words.length : 0;
      if (!paper.known) score -= 3;
      if (paper.authors.length === 1) score -= 0.5;
      // What was learned puts papers in order and can hold one back. It cannot
      // make a paper about something else worth an interruption.
      const leaning = score > 0 ? (taste.leaning?.({ ...paper, because }) ?? 0) : 0;
      score += leaning * (leaning < 0 ? 5 : 2);
      return score >= worthIt ? [{ paper, because, score }] : [];
    })
    .sort((a, b) => b.score - a.score || b.paper.date.localeCompare(a.paper.date));
  const chosen: typeof ranked = [];
  const add = (allow: (entry: (typeof ranked)[number]) => boolean) => {
    for (const entry of ranked) {
      if (chosen.length === most) return;
      if (chosen.includes(entry) || !allow(entry)) continue;
      const twin = chosen.some(
        (other) => paperKey(other.paper.title) === paperKey(entry.paper.title),
      );
      if (!twin) chosen.push(entry);
    }
  };
  // One per interest first, so that a loud subject does not take every place.
  add((entry) => !chosen.some((other) => other.because === entry.because));
  add(() => true);
  return chosen.map(({ paper, because }) => ({
    id: paper.id,
    title: paper.title,
    authors: paper.authors.slice(0, 20),
    venue: paper.venue,
    date: paper.date,
    url: paper.url,
    doi: paper.doi,
    because,
  }));
}

export async function findNewPapers(
  taste: Taste,
  most: number,
  now: number,
  options: ScholarlyFetchOptions = {},
): Promise<NewPaper[]> {
  const found = new Map<string, Candidate>();
  const weights = new Map<string, number>();
  let problem: unknown = null;
  for (const interest of taste.interests.filter(phrase).slice(0, maxQuestions)) {
    try {
      const json = await fetchJson(newPapersUrl(interest, now), options);
      const count = Number((json as { meta?: { count?: unknown } }).meta?.count);
      weights.set(interest, tellingWeight(count || 1));
      for (const paper of candidates(json, now)) found.set(paper.id, paper);
    } catch (error) {
      problem = error;
      break;
    }
  }
  // Nothing found and nothing answered are different things.
  if (problem && !found.size) throw problem;
  return choosePapers([...found.values()], { ...taste, weights }, most);
}
