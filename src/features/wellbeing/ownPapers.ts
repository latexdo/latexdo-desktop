/* The papers someone wrote, as OpenAlex knows them from their ORCID iD. */
import { fetchJson } from "../scholarly/scholarlyClient";
import type { ScholarlyFetchOptions } from "../scholarly/scholarlyTypes";
import { saved } from "./saved";
import { withoutTags } from "./withoutTags";

export interface OwnPaper {
  id: string;
  title: string;
  doi: string;
  year: number | null;
  citations: number;
}

export interface OwnPapers {
  orcid: string;
  at: number;
  papers: OwnPaper[];
  /** Citations gained since the look before. */
  gained: number;
}

function readPaper(value: unknown): OwnPaper[] {
  const paper = value as Partial<OwnPaper> | null;
  return paper &&
    typeof paper.id === "string" &&
    typeof paper.title === "string" &&
    typeof paper.citations === "number"
    ? [
        {
          id: paper.id,
          title: paper.title,
          doi: typeof paper.doi === "string" ? paper.doi : "",
          year: typeof paper.year === "number" ? paper.year : null,
          citations: paper.citations,
        },
      ]
    : [];
}

export const ownPapers = saved<OwnPapers | null>("latexdo.ownPapers.v1", (stored) => {
  const from = stored as Partial<OwnPapers> | null;
  return from && typeof from.orcid === "string" && Array.isArray(from.papers)
    ? {
        orcid: from.orcid,
        at: typeof from.at === "number" ? from.at : 0,
        gained: typeof from.gained === "number" ? from.gained : 0,
        papers: from.papers.flatMap(readPaper),
      }
    : null;
});

const pages = 5;
const perPage = 200;

export async function fetchOwnPapers(
  orcid: string,
  options: ScholarlyFetchOptions = {},
): Promise<OwnPaper[]> {
  const id = /\d{4}-\d{4}-\d{4}-\d{3}[\dX]/i.exec(orcid)?.[0].toUpperCase();
  return id ? fetchPapers(`author.orcid:${id}`, options) : [];
}

/** Of someone found by name, who may have no ORCID iD. */
export function fetchAuthorPapers(
  person: { id: string; orcid: string },
  options: ScholarlyFetchOptions = {},
): Promise<OwnPaper[]> {
  return /^A\d+$/.test(person.id)
    ? fetchPapers(`author.id:${person.id}`, options)
    : fetchOwnPapers(person.orcid, options);
}

async function fetchPapers(
  filter: string,
  options: ScholarlyFetchOptions,
): Promise<OwnPaper[]> {
  const papers: OwnPaper[] = [];
  for (let page = 1; page <= pages; page += 1) {
    const url = new URL("https://api.openalex.org/works");
    url.search = new URLSearchParams({
      filter,
      sort: "cited_by_count:desc",
      "per-page": String(perPage),
      page: String(page),
      select: "id,title,doi,publication_year,cited_by_count",
    }).toString();
    const json = (await fetchJson(url.toString(), options)) as {
      results?: Record<string, unknown>[];
    };
    const results = json.results ?? [];
    for (const work of results) {
      if (typeof work.id !== "string" || typeof work.title !== "string") continue;
      papers.push({
        id: work.id,
        title: withoutTags(work.title).trim(),
        doi:
          typeof work.doi === "string"
            ? work.doi.replace(/^https?:\/\/doi\.org\//i, "")
            : "",
        year: typeof work.publication_year === "number" ? work.publication_year : null,
        citations: Number(work.cited_by_count) || 0,
      });
    }
    if (results.length < perPage) break;
  }
  return papers;
}

export interface CitationNews {
  gained: number;
  /** The paper most of them went to. */
  title: string;
}

/** Only papers known before count: a paper that is new to the list is not news. */
export function newCitations(
  before: readonly OwnPaper[],
  after: readonly OwnPaper[],
): CitationNews | null {
  const known = new Map(before.map((paper) => [paper.id, paper.citations]));
  let gained = 0;
  let most = { title: "", by: 0 };
  for (const paper of after) {
    const old = known.get(paper.id);
    if (old === undefined || paper.citations <= old) continue;
    const by = paper.citations - old;
    gained += by;
    if (by > most.by) most = { title: paper.title, by };
  }
  return gained ? { gained, title: most.title } : null;
}

/** The h-index: h papers with at least h citations each. */
export function hIndex(papers: readonly OwnPaper[]): number {
  const sorted = papers.map((paper) => paper.citations).sort((a, b) => b - a);
  return sorted.filter((citations, place) => citations > place).length;
}
