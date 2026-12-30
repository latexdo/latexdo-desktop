/*
 * One paper, further than its abstract: its free full text, the papers that
 * cite it, and the ones it builds on. Only the paper's own number (DOI or
 * arXiv) leaves the computer, and a PDF is fetched only from an address that a
 * database gave for that paper.
 */
import {
  fetchJson,
  isAbortError,
  lookupCrossrefByDoi,
  lookupOpenAlexByDoi,
  normalizeDoi,
  normalizeTitle,
  paperFromOpenAlex,
} from "../scholarly/scholarlyClient";
import type { ScholarlyPaper } from "../scholarly/scholarlyTypes";
import { withoutPlaces } from "./researchPlaces";
import {
  describePaper,
  foundPaper,
  notice,
  paperFromEuropePmc,
  progressOf,
  rankedAlone,
  topicWords,
  topicMatch,
  type ResearchOptions,
} from "./researchSearch";

export interface ReadRequest {
  /** A DOI, an arXiv number, or a link with one of them. */
  link: string;
  /** What to look for in it: decides which passages are read. */
  about?: string;
}

export interface FollowRequest {
  link: string;
  direction: "cited_by" | "references";
  limit?: number;
}

/** The DOI and the arXiv number in a link; nothing else is looked up. */
export function paperNumber(link: string): { doi: string; arxiv: string } {
  const value = link.trim();
  const arxiv =
    /(?:arxiv\.org\/(?:abs|pdf|html)\/|arxiv[.:]\s*|^)(\d{4}\.\d{4,5}|[a-z-]+(?:\.[a-z]{2})?\/\d{7})(?:v\d+)?(?:\.pdf)?$/i.exec(
      value,
    )?.[1] ?? "";
  if (arxiv) return { arxiv, doi: `10.48550/arxiv.${arxiv.toLowerCase()}` };
  const doi = /10\.\d{4,9}\/[^\s"<>]+/.exec(value)?.[0] ?? "";
  return { arxiv: "", doi: normalizeDoi(doi.replace(/[).,;]+$/, "")) };
}

const needNumber =
  "Give the DOI or the arXiv link of a paper from the search results, for example https://doi.org/10.1000/xyz.";

const notWanted = (place: string) =>
  `The user does not want ${place} used. Go on with other papers from the results.`;

/** The start of a text and the passages about the question, in their order. */
export function passagesAbout(text: string, about: string, maxLength: number): string {
  const whole = text.trim();
  if (whole.length <= maxLength) return whole;
  const size = 900;
  const pieces: string[] = [];
  for (let from = 0; from < whole.length; ) {
    let to = Math.min(whole.length, from + size);
    const gap = whole.lastIndexOf(" ", to);
    if (to < whole.length && gap > from) to = gap;
    pieces.push(whole.slice(from, to).trim());
    from = to;
  }
  const words = topicWords(about);
  const chosen = new Set([0, 1]);
  const best = pieces
    .map((piece, index) => ({ index, score: topicMatch(words, "", piece) }))
    .sort((a, b) => b.score - a.score || a.index - b.index);
  for (const { index } of best) {
    if ((chosen.size + 1) * size > maxLength) break;
    chosen.add(index);
  }
  let last = -1;
  return [...chosen]
    .sort((a, b) => a - b)
    .map((index) => {
      const gap = index > last + 1 ? "[…] " : "";
      last = index;
      return gap + pieces[index];
    })
    .join("\n");
}

async function europePmc(doi: string, options: ResearchOptions) {
  const url = new URL("https://www.ebi.ac.uk/europepmc/webservices/rest/search");
  url.searchParams.set("query", `DOI:"${doi}"`);
  url.searchParams.set("format", "json");
  url.searchParams.set("pageSize", "1");
  url.searchParams.set("resultType", "core");
  const json = (await fetchJson(url.toString(), options)) as {
    resultList?: { result?: unknown[] };
  };
  const paper = paperFromEuropePmc(json?.resultList?.result?.[0]);
  return paper ? [paper] : [];
}

export async function readPaper(
  { link, about = "" }: ReadRequest,
  options: ResearchOptions = {},
  maxLength = 20_000,
): Promise<string> {
  const { doi, arxiv } = paperNumber(link);
  if (!doi) throw new Error(needNumber);
  const { skip } = options;
  if (arxiv && skip?.has("arXiv")) throw new Error(notWanted("arXiv"));
  const progress = progressOf(options);
  const ask = async (name: string, search: () => Promise<ScholarlyPaper[]>) =>
    skip?.has(name)
      ? []
      : progress
          .ask(name, search)
          .then((papers) => withoutPlaces(papers, skip))
          .catch((error: unknown) => {
            if (options.signal?.aborted || isAbortError(error)) throw error;
            return [] as ScholarlyPaper[];
          });
  const answers = await Promise.all([
    ask("OpenAlex", () => lookupOpenAlexByDoi(doi, options)),
    ...(arxiv ? [] : [ask("Europe PMC", () => europePmc(doi, options))]),
  ]);
  let records = answers.flat();
  if (!records.length)
    records = await ask("Crossref", () => lookupCrossrefByDoi(doi, options));
  const main = records[0];
  const url = arxiv ? `https://arxiv.org/abs/${arxiv}` : `https://doi.org/${doi}`;
  const title = main?.title ?? "";
  options.onProgress?.({
    subject: title || url,
    found: [foundPaper({ ...main, title: title || url, url, doi: undefined })],
  });

  const addresses = [
    ...(arxiv ? [`https://arxiv.org/pdf/${arxiv}`] : []),
    ...records.flatMap(({ pdfUrl }) =>
      pdfUrl
        ? [
            /^https:\/\/europepmc\.org\/articles\/PMC\d+$/.test(pdfUrl)
              ? `${pdfUrl}?pdf=render`
              : pdfUrl,
          ]
        : [],
    ),
  ];
  const place = (address: string) => new URL(address).hostname.replace(/^www\./, "");
  const start = (text: string) => normalizeTitle(text).replace(/ /g, "");
  const full = addresses.length
    ? await progress
        .ask(`Full text, ${place(addresses[0]!)}`, async () => {
          const paper = await window.latexdo.fetchPaperText(
            [...new Set(addresses)].slice(0, 4),
          );
          // The right paper names its title near the start.
          if (
            !paper ||
            (title &&
              !start(paper.text.slice(0, 6000)).includes(start(title).slice(0, 40)))
          )
            throw new Error("No readable copy.");
          return [paper];
        })
        .catch(() => [])
    : [];
  if (options.signal?.aborted) throw new DOMException("Stopped", "AbortError");

  const head = `${notice}\n\n${title || url}\nLink: ${url}`;
  if (full[0]) {
    const { text, url: from } = full[0];
    const read = passagesAbout(text, `${about} ${title}`, maxLength);
    const part = read.length < text.trim().length;
    options.onProgress?.({
      read: part ? "passages" : "full",
      text: `${part ? "Passages of the full text" : "The full text"}, from ${place(from)}`,
    });
    return `${head}\n${
      part
        ? "Read: passages of the full text about the question. […] marks what was left out."
        : "Read: the full text."
    }\n\n${read}`;
  }
  const abstract = records
    .map((record) => record.abstract ?? "")
    .reduce((best, next) => (next.length > best.length ? next : best), "");
  options.onProgress?.({
    read: abstract ? "abstract" : "nothing",
    text: abstract ? "Only its abstract is free to read" : "Nothing is free to read",
  });
  return abstract
    ? `${head}\nRead: the abstract only; no free full text could be opened. Say so.\n\n${abstract}`
    : `${title || url} has no free text or abstract. Do not say what is in it.`;
}

export async function followCitations(
  { link, direction, limit = 10 }: FollowRequest,
  options: ResearchOptions = {},
): Promise<string> {
  const { doi } = paperNumber(link);
  if (!doi) throw new Error(needNumber);
  if (options.skip?.has("OpenAlex")) throw new Error(notWanted("OpenAlex"));
  const progress = progressOf(options);
  let title = "";
  let count = 0;
  const papers = await progress.ask("OpenAlex", async () => {
    const [paper] = await lookupOpenAlexByDoi(doi, options);
    const id = /W\d+$/.exec(paper?.sourceId ?? "")?.[0];
    if (!paper || !id) return [];
    title = paper.title;
    options.onProgress?.({ subject: title });
    const url = new URL("https://api.openalex.org/works");
    // In OpenAlex "cited by W" are the works that W itself cites.
    url.searchParams.set(
      "filter",
      `${direction === "references" ? "cited_by" : "cites"}:${id}`,
    );
    url.searchParams.set("sort", "cited_by_count:desc");
    url.searchParams.set("per-page", String(Math.min(20, Math.max(3, limit))));
    const json = (await fetchJson(url.toString(), options)) as {
      meta?: { count?: number };
      results?: unknown[];
    };
    count = json?.meta?.count ?? 0;
    return withoutPlaces(
      (json?.results ?? [])
        .map(paperFromOpenAlex)
        .filter((found): found is ScholarlyPaper => Boolean(found && !found.retracted)),
      options.skip,
    );
  });
  if (!title) return `OpenAlex does not know the paper ${doi}. Search for its title.`;
  options.onProgress?.({ found: papers.map(foundPaper), total: count });
  const what =
    direction === "references"
      ? `papers that "${title}" cites`
      : `papers that cite "${title}"`;
  if (!papers.length) return `OpenAlex lists no ${what}.`;
  return `${notice}\n\n${papers.length} of ${count} ${what}, most cited first:\n\n${papers
    .map((paper, index) => describePaper(rankedAlone(paper), index + 1))
    .join("\n\n")}`;
}
