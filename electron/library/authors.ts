/*
 * Finds a researcher by name, and lists what they wrote. A name can belong to
 * many people, so the search says who it found and lets the person choose; it
 * never guesses between two. OpenAlex knows the most papers but gives each
 * network a daily allowance; ORCID's own name search has none, and answers
 * alone when OpenAlex does not.
 */
import { HttpError, webUrl, type Http } from "./http.js";
import { cleanArxiv, cleanDoi } from "./identifiers.js";
import {
  asciiFold,
  normalizeDate,
  normalizePages,
  oneLine,
  parseName,
} from "./text.js";
import type { AuthorMatch, AuthorSearch, ItemDraft, ItemType } from "./types.js";

const openAlex = "https://api.openalex.org";
/** People offered for one name. */
const maxPeople = 25;
const worksPerPage = 200;
/** A record that names somebody else beside the person's papers is not a paper. */
const notPapers = new Set(["paratext", "erratum", "retraction", "peer-review"]);

type Json = Record<string, unknown>;
const record = (value: unknown): Json =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : {};
const list = (value: unknown): Json[] =>
  Array.isArray(value) ? value.map(record) : [];

/** "https://openalex.org/A123" → "A123". */
export function openAlexAuthorId(text: string): string | null {
  return /(?:^|[\s/])(A\d{4,15})(?=$|\s)/i.exec(text)?.[1].toUpperCase() ?? null;
}

const nameWords = (name: string) =>
  asciiFold(name)
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/**
 * Whether `candidate` can be the person who typed `typed`: every word typed is
 * in it, whole or as an initial ("J. Doe" and "Jane Doe"), and at least one
 * whole word agrees.
 */
export function sameName(typed: string, candidate: string): boolean {
  const left = nameWords(candidate);
  let whole = 0;
  for (const word of nameWords(typed)) {
    let at = left.indexOf(word);
    if (at >= 0) {
      if (word.length > 1) whole += 1;
    } else {
      at = left.findIndex(
        (other) => (word.length === 1 || other.length === 1) && word[0] === other[0],
      );
    }
    if (at < 0) return false;
    left.splice(at, 1);
  }
  return whole > 0;
}

/** The people a name can stand for, the most likely first. */
export async function findAuthors(http: Http, typed: string): Promise<AuthorSearch> {
  const name = oneLine(typed, 200);
  if (!nameWords(name).length) throw new Error("Type the author's name first.");
  const [known, registered] = await Promise.allSettled([
    openAlexPeople(http, name),
    orcidPeople(http, name),
  ]);
  if (known.status === "rejected" && registered.status === "rejected")
    throw known.reason;

  const people = known.status === "fulfilled" ? known.value.people : [];
  const seen = new Set(people.map((person) => person.orcid).filter(Boolean));
  const extra = (registered.status === "fulfilled" ? registered.value : []).filter(
    (person) =>
      !seen.has(person.orcid) &&
      // Next to people with papers, an empty registration only confuses.
      (!people.length || person.institution),
  );
  const matches = [...people, ...extra].slice(0, maxPeople);
  return {
    matches,
    more: known.status === "fulfilled" && known.value.total > maxPeople,
    partial: known.status === "rejected",
  };
}

async function openAlexPeople(http: Http, name: string) {
  const url = new URL(`${openAlex}/authors`);
  url.searchParams.set("search", name);
  url.searchParams.set("per-page", "50");
  url.searchParams.set(
    "select",
    "id,display_name,display_name_alternatives,orcid,works_count,last_known_institutions,topics",
  );
  const answer = await http.json<Json>(url.toString());
  const people = list(answer.results).flatMap((author): Array<AuthorMatch> => {
    const id = openAlexAuthorId(String(author.id ?? ""));
    const shown = oneLine(author.display_name, 200);
    const works = Number(author.works_count) || 0;
    if (!id || !works) return [];
    const other = Array.isArray(author.display_name_alternatives)
      ? author.display_name_alternatives.map(String)
      : [];
    if (![shown, ...other].some((entry) => sameName(name, entry))) return [];
    return [
      {
        id,
        orcid: orcidIn(author.orcid),
        name: shown,
        institution: oneLine(
          list(author.last_known_institutions)[0]?.display_name,
          200,
        ),
        topics: list(author.topics)
          .slice(0, 3)
          .map((topic) => oneLine(topic.display_name, 100))
          .filter(Boolean),
        papers: works,
      },
    ];
  });
  // Someone called exactly that comes before a longer name that contains it.
  const exact = nameWords(name).sort().join(" ");
  const rank = (person: AuthorMatch) =>
    nameWords(person.name).sort().join(" ") === exact ? 0 : 1;
  people.sort((a, b) => rank(a) - rank(b) || b.papers! - a.papers!);
  return { people, total: Number(record(answer.meta).count) || people.length };
}

const orcidIn = (value: unknown) =>
  /\d{4}-\d{4}-\d{4}-\d{3}[\dX]/.exec(String(value ?? ""))?.[0] ?? "";

async function orcidPeople(http: Http, name: string): Promise<AuthorMatch[]> {
  const url = new URL("https://pub.orcid.org/v3.0/expanded-search/");
  const words = name.replace(/["\\]/g, " ").replace(/\s+/g, " ").trim();
  url.searchParams.set(
    "q",
    `given-and-family-names:"${words}" OR credit-name:"${words}"`,
  );
  url.searchParams.set("rows", "10");
  const answer = await http.json<Json>(url.toString());
  return list(answer["expanded-result"]).flatMap((person): AuthorMatch[] => {
    const orcid = orcidIn(person["orcid-id"]);
    const shown =
      oneLine(person["credit-name"], 200) ||
      oneLine(
        [person["given-names"], person["family-names"]].filter(Boolean).join(" "),
        200,
      );
    if (!orcid || !sameName(name, shown)) return [];
    const places = person["institution-name"];
    return [
      {
        id: "",
        orcid,
        name: shown,
        institution: Array.isArray(places) ? oneLine(places[0], 200) : "",
        topics: [],
        papers: null,
      },
    ];
  });
}

/** Who has this ORCID iD on OpenAlex: many records on ORCID itself are bare. */
export async function openAlexAuthorOf(
  http: Http,
  orcid: string,
): Promise<string | null> {
  const answer = await http
    .json<Json>(`${openAlex}/authors/orcid:${orcid}?select=id`)
    .catch(() => null);
  return openAlexAuthorId(String(answer?.id ?? ""));
}

/** Everything OpenAlex lists for one author, newest first. */
export async function openAlexWorks(
  http: Http,
  author: string,
  max: number,
): Promise<{ name: string; drafts: ItemDraft[]; total: number }> {
  const drafts: ItemDraft[] = [];
  let total = 0;
  let name = "";
  // Numbered pages: "cursor" paging needs an API key after the first one.
  for (let number = 1; (number - 1) * worksPerPage < max; number += 1) {
    const url = new URL(`${openAlex}/works`);
    url.searchParams.set("filter", `author.id:${author}`);
    url.searchParams.set("sort", "publication_date:desc");
    url.searchParams.set("per-page", String(worksPerPage));
    url.searchParams.set("page", String(number));
    url.searchParams.set(
      "select",
      "title,doi,ids,type,publication_date,language,authorships,primary_location,best_oa_location,biblio,abstract_inverted_index,is_paratext",
    );
    let page: Json;
    try {
      page = await http.json<Json>(url.toString());
    } catch (error) {
      // What was read so far is still worth having; the total tells the rest.
      if (drafts.length && error instanceof HttpError) break;
      throw error;
    }
    const works = list(page.results);
    total ||= Number(record(page.meta).count) || 0;
    for (const work of works) {
      name ||= oneLine(
        list(work.authorships)
          .map((entry) => record(entry.author))
          .find((entry) => String(entry.id).endsWith(`/${author}`))?.display_name,
        200,
      );
      const draft = draftFromOpenAlex(work);
      if (draft) drafts.push(draft);
      else total -= 1;
    }
    if (works.length < worksPerPage) break;
  }
  return { name, drafts, total: Math.max(total, drafts.length) };
}

const workTypes: Record<string, ItemType> = {
  article: "article-journal",
  review: "article-journal",
  letter: "article-journal",
  editorial: "article-journal",
  "conference-paper": "paper-conference",
  preprint: "preprint",
  book: "book",
  "book-chapter": "chapter",
  dissertation: "thesis",
  report: "report",
  dataset: "dataset",
};

export function draftFromOpenAlex(work: Json): ItemDraft | null {
  const title = oneLine(work.title, 1000);
  if (!title || work.is_paratext === true || notPapers.has(String(work.type)))
    return null;
  const place = record(work.primary_location);
  const source = record(place.source);
  const biblio = record(work.biblio);
  const doi = cleanDoi(String(work.doi ?? ""));
  const landing = webUrl(place.landing_page_url);
  const open = record(work.best_oa_location);
  const pdf = webUrl(open.pdf_url);
  const arxiv = cleanArxiv(
    /^10\.48550\/arxiv\.(.+)$/i.exec(doi)?.[1] ??
      /arxiv\.org\/(?:abs|pdf)\/([^?#]+?)(?:\.pdf)?$/i.exec(
        String(open.landing_page_url ?? ""),
      )?.[1] ??
      "",
  );
  const type = workTypes[String(work.type)] ?? "other";
  const venue = oneLine(source.display_name, 500);
  const pages = [biblio.first_page, biblio.last_page].filter(Boolean);
  return {
    type,
    title,
    creators: list(work.authorships)
      // Some records carry a group's name followed by ":" as an author.
      .map((entry) =>
        oneLine(entry.raw_author_name || record(entry.author).display_name, 300)
          // "Doe, Jane (author)", as some repositories write it.
          .replace(/\s*\([^)]*\)/g, ""),
      )
      .filter((name) => /\p{L}/u.test(name))
      .map((name) => parseName(name)),
    date: normalizeDate(work.publication_date),
    // An archive that keeps a copy is not where the paper appeared.
    containerTitle: source.type === "repository" && type !== "preprint" ? "" : venue,
    volume: oneLine(biblio.volume, 40),
    issue: oneLine(biblio.issue, 40),
    pages: normalizePages([...new Set(pages)].join("-")),
    doi,
    arxiv,
    url: doi ? `https://doi.org/${doi}` : (landing ?? ""),
    abstract: abstractText(work.abstract_inverted_index),
    language: oneLine(work.language, 20),
    tags: [],
    source: "OpenAlex",
    ...(pdf ? { pdfUrls: [{ url: pdf, source: "oa" as const }] } : {}),
  };
}

/** OpenAlex gives each word with its places; this puts them back in order. */
function abstractText(index: unknown): string {
  const words: string[] = [];
  for (const [word, places] of Object.entries(record(index))) {
    if (!Array.isArray(places)) continue;
    for (const place of places)
      if (Number.isInteger(place) && place >= 0 && place < 5000) words[place] = word;
  }
  return oneLine(
    words
      .filter(Boolean)
      .join(" ")
      .replace(/^abstract[\s:.]+/i, ""),
    10_000,
  );
}
