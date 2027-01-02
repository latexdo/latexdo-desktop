/*
 * Is a paper someone reviews on the web already, and is its code there? Only
 * its title is sent, to the public databases of papers, and the addresses of
 * its code repositories are opened. Its text goes to the AI someone set up
 * only when they start the Checker (codeCheck.ts). The PDF, the notes and the
 * review never leave this computer.
 */
import { findRepositories } from "../../../electron/repositories";
import type { LinkReport } from "../../../electron/paperTools";
import {
  normalizeTitle,
  searchCrossrefByTitle,
  searchDataCiteByTitle,
  searchOpenAlexByTitle,
} from "../scholarly/scholarlyClient";
import type { ScholarlyPaper } from "../scholarly/scholarlyTypes";
import { pdfFacts } from "../library/pdfFacts";
import { saved } from "../wellbeing/saved";
import {
  maxResearchQueryLength,
  searchResearch,
  type ResearchOptions,
} from "../ai/researchSearch";
import type { FoundSource } from "../ai/agentSteps";
import type { CodeCheck } from "./codeCheck";
import type { ReviewedPaper } from "./reviewedPapers";

/** No names: who wrote it may be hidden from the reviewer on purpose. */
export interface WebFinding {
  title: string;
  url: string;
  /** "arXiv", or the journal or conference. */
  place: string;
  year: number | null;
  preprint: boolean;
  /** The very same title; otherwise one that is nearly the same. */
  same: boolean;
  retracted?: boolean;
}

export interface Replication {
  at: number;
  /** Numbers of the paper that came out the same, or within 1%. */
  matching: number;
  compared: number;
  /** A smaller run than the paper's own. */
  reduced: boolean;
}

/** Papers close to this one, by its title. */
export interface RelatedWork {
  at: number;
  found: { title: string; url: string; about: string; cited: boolean }[];
}

export interface PaperCheck {
  /** Where the reviewer said the code is. */
  codeLink?: string;
  comparison?: CodeCheck;
  related?: RelatedWork;
  web?: { at: number; found: WebFinding[]; unanswered: string[] };
  code?: { at: number; repositories: string[]; reports: LinkReport[] };
  replication?: Replication;
}

/** What is being looked at, as it happens. */
export interface CheckStep {
  name: string;
  state: "asking" | "done" | "failed";
  note?: string;
}
type OnStep = (step: CheckStep) => void;

export const webSources = ["OpenAlex", "Crossref", "arXiv"];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const paperChecks = saved<Record<string, PaperCheck>>(
  "latexdo.review-checks.v1",
  (stored) =>
    isRecord(stored)
      ? Object.fromEntries(
          Object.entries(stored).flatMap(([id, check]) => {
            if (!isRecord(check)) return [];
            const { web, code, replication, codeLink, comparison, related } =
              check as PaperCheck;
            return [
              [
                id,
                {
                  ...(Array.isArray(web?.found) && Array.isArray(web.unanswered)
                    ? { web }
                    : {}),
                  ...(Array.isArray(code?.repositories) && Array.isArray(code.reports)
                    ? { code }
                    : {}),
                  ...(typeof replication?.compared === "number" ? { replication } : {}),
                  ...(typeof codeLink === "string" ? { codeLink } : {}),
                  ...(Array.isArray(comparison?.findings) &&
                  Array.isArray(comparison.read)
                    ? { comparison }
                    : {}),
                  ...(Array.isArray(related?.found) ? { related } : {}),
                },
              ],
            ];
          }),
        )
      : {},
);

export function changePaperCheck(id: string, part: PaperCheck): void {
  paperChecks.set((all) => ({ ...all, [id]: { ...all[id], ...part } }));
}

export function forgetPaperCheck(id: string): void {
  paperChecks.set(({ [id]: _gone, ...rest }) => rest);
}

/** A title the PDF gave. The name of a file is nobody else's business. */
export const hasOwnTitle = ({ title, fileName }: ReviewedPaper) =>
  title !== fileName.replace(/\.pdf$/i, "") && normalizeTitle(title).length >= 12;

const words = (title: string) => new Set(normalizeTitle(title).split(" "));

/** 1 for the same title, less for each word that only one of them has. */
export function titleLikeness(a: string, b: string): number {
  const [left, right] = [normalizeTitle(a), normalizeTitle(b)];
  if (!left || !right) return 0;
  // Words split at the end of a line, and spaced letters, do not matter.
  if (left.replaceAll(" ", "") === right.replaceAll(" ", "")) return 1;
  const [one, other] = [words(a), words(b)];
  const shared = [...one].filter((word) => other.has(word)).length;
  return Math.min(0.99, shared / (one.size + other.size - shared));
}

const preprintPlace =
  /arxiv|rxiv|ssrn|zenodo|preprint|research square|figshare|\bosf\b|\bhal\b|techrxiv|openreview/i;

function finding(paper: ScholarlyPaper, likeness: number): WebFinding | null {
  if (!paper.url || !/^https?:\/\//i.test(paper.url)) return null;
  const onArxiv = /^10\.48550\//.test(paper.doi ?? "");
  const place = onArxiv ? "arXiv" : (paper.venue ?? "");
  return {
    title: paper.title,
    url: paper.url,
    place,
    year: paper.year,
    preprint:
      onArxiv || preprintPlace.test(place) || paper.sourceType === "posted-content",
    same: likeness === 1,
    ...(paper.retracted ? { retracted: true } : {}),
  };
}

/** What the databases have under these titles, each place once. */
export function findingsFor(titles: string[], papers: ScholarlyPaper[]): WebFinding[] {
  const found = new Map<string, WebFinding>();
  const urls = new Set<string>();
  for (const paper of papers) {
    const likeness = Math.max(
      ...titles.map((title) => titleLikeness(title, paper.title)),
    );
    if (likeness < 0.75) continue;
    const next = finding(paper, likeness);
    if (!next) continue;
    // Some places keep the same paper many times over.
    const key = [normalizeTitle(next.title), next.place, next.year].join("|");
    if (!urls.has(next.url.toLowerCase()) && !found.has(key)) found.set(key, next);
    urls.add(next.url.toLowerCase());
  }
  return [...found.values()]
    .sort(
      (a, b) =>
        Number(b.same) - Number(a.same) ||
        Number(a.preprint) - Number(b.preprint) ||
        (b.year ?? 0) - (a.year ?? 0),
    )
    .slice(0, 8);
}

/** The title in the list, and the one printed on the page: a file may lie. */
export async function titlesOf(
  { title }: ReviewedPaper,
  data: Uint8Array,
): Promise<string[]> {
  const { titles } = await pdfFacts(data, false).catch(() => ({ titles: [] }));
  const printed = titles[0];
  return printed && titleLikeness(title, printed) < 1 ? [title, printed] : [title];
}

export async function searchWeb(
  titles: string[],
  onStep: OnStep = () => undefined,
): Promise<NonNullable<PaperCheck["web"]>> {
  const options = { perProviderLimit: 8, includeRetracted: true, timeoutMs: 20_000 };
  const all = async (search: (title: string) => Promise<ScholarlyPaper[]>) =>
    (await Promise.all(titles.map(search))).flat();
  const told = (name: string, asked: Promise<ScholarlyPaper[]>) => {
    onStep({ name, state: "asking" });
    asked.then(
      (papers) => {
        const count = findingsFor(titles, papers).length;
        onStep({ name, state: "done", note: count ? `${count} found` : "Nothing" });
      },
      () => onStep({ name, state: "failed", note: "No answer" }),
    );
    return asked;
  };
  const sources = [
    ["OpenAlex", all((title) => searchOpenAlexByTitle(title, options))],
    ["Crossref", all((title) => searchCrossrefByTitle(title, [], options))],
    // arXiv and Zenodo.
    ["arXiv", all((title) => searchDataCiteByTitle(title, [], options))],
  ] as const;
  const answers = await Promise.allSettled(
    sources.map(([name, search]) => told(name, search)),
  );
  const unanswered = sources
    .filter((_, index) => answers[index]!.status === "rejected")
    .map(([name]) => name);
  // "Not found" must mean that somebody was asked.
  if (unanswered.length === sources.length)
    throw new Error("The web cannot be reached. Try again later.");
  return {
    at: Date.now(),
    found: findingsFor(
      titles,
      answers.flatMap((answer) => (answer.status === "fulfilled" ? answer.value : [])),
    ),
    unanswered,
  };
}

const maxRepositories = 5;

/** The code the paper names, and whether it can be opened. */
/** A gist is a note, and no repository: read as one, its address is wrong. */
const withoutGists = (text: string) =>
  text.replace(/(?:https?:\/\/)?gist\.github\.com\/\S*/gi, " ");

export async function checkCode(
  data: Uint8Array,
  onStep: OnStep = () => undefined,
): Promise<NonNullable<PaperCheck["code"]>> {
  const reading = "The whole PDF";
  onStep({ name: reading, state: "asking" });
  const { readPdfText } = await import("../paperAgents/pdfText");
  const { pages, links = [] } = await readPdfText(data);
  const repositories = findRepositories(
    withoutGists(pages.join("\n\n")),
    links.map(withoutGists),
  ).slice(0, maxRepositories);
  onStep({
    name: reading,
    state: "done",
    note: `${pages.length} ${pages.length === 1 ? "page" : "pages"}`,
  });
  const code = "Its code";
  if (repositories.length) onStep({ name: code, state: "asking" });
  const reports = repositories.length
    ? await window.latexdo.checkArtifactLinks(repositories)
    : [];
  onStep({
    name: code,
    state: "done",
    note: repositories.length
      ? `${repositories.length} ${repositories.length === 1 ? "link" : "links"} opened`
      : "None named",
  });
  return { at: Date.now(), repositories, reports };
}

const onlyLetters = (text: string) => normalizeTitle(text).replaceAll(" ", "");

/** What is close to the paper, and whether it cites it. Only its title is sent. */
export async function findRelated(
  title: string,
  paperText: string,
  options: ResearchOptions = {},
): Promise<RelatedWork> {
  let found: FoundSource[] = [];
  await searchResearch(
    { query: title.slice(0, maxResearchQueryLength), limit: 10 },
    {
      ...options,
      onProgress: (progress) => {
        if (progress.found) found = progress.found;
        options.onProgress?.(progress);
      },
    },
  );
  const text = onlyLetters(paperText);
  return {
    at: Date.now(),
    found: found
      // The paper itself is not its own related work.
      .filter((other) => titleLikeness(title, other.title) < 0.75)
      .map(({ title: name, url, about }) => ({
        title: name,
        url,
        about,
        cited: onlyLetters(name).length >= 12 && text.includes(onlyLetters(name)),
      })),
  };
}
