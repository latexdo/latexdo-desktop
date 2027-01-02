/*
 * One research answer as a plain text file that still makes sense in a year:
 * the answer, its sources with their links, exactly how they were searched,
 * how far each was read, and what is still to be checked.
 */
import { bibtexForPaper } from "../graph/scholarlyDiscovery";
import {
  citedIn,
  sourcesOf,
  type AgentStep,
  type FoundSource,
  type ReadDepth,
} from "./agentSteps";
import { paperNumber } from "./researchPapers";

/** An arXiv link and the DOI of the same paper are one paper. */
const paperKey = (url: string) => paperNumber(url).doi.toLowerCase() || url;

/** How far each paper was read, by its number. Missing: never opened. */
export function readingOf(
  steps: readonly AgentStep[],
): (url: string) => ReadDepth | null {
  const read = new Map<string, ReadDepth>();
  for (const step of steps) {
    const url = step.kind === "read" ? step.found?.[0]?.url : undefined;
    // Chats from before this was kept only have the sentence about it.
    const depth =
      step.read ??
      (/^the full text/i.test(step.text ?? "")
        ? "full"
        : /^passages/i.test(step.text ?? "")
          ? "passages"
          : /^only its abstract/i.test(step.text ?? "")
            ? "abstract"
            : "nothing");
    if (url && step.ok !== false) read.set(paperKey(url), depth);
  }
  return (url) => read.get(paperKey(url)) ?? null;
}

/** Whether there is research in it, and not only words. */
export const isResearch = (steps: readonly AgentStep[] = []) =>
  steps.some(({ kind }) => kind === "search" || kind === "read" || kind === "follow");

const depthText: Record<ReadDepth, string> = {
  full: "the full text",
  passages: "passages of the full text",
  abstract: "the abstract only",
  nothing: "nothing, no free text was found",
};

const heading = (title: string) => `${title}\n${"-".repeat(title.length)}`;
const times = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;
const listed = (names: string[]) =>
  names.length < 2
    ? names.join("")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

/** Markdown as someone would have typed it; links keep their address. */
export function plainText(markdown: string): string {
  return markdown
    .replace(/\[(\d{1,3})\]\(<?https?:\/\/[^\s)>]+>?\)/g, "[$1]")
    .replace(
      /\[([^\]\n]+)\]\(<?(https?:\/\/[^\s)>]+)>?\)/g,
      (_, text: string, url: string) => (text === url ? url : `${text} (${url})`),
    )
    .replace(/^#{1,6}\s+(.+)$/gm, "$1")
    .replace(/(\*\*|__)(?=\S)([^\n]*?\S)\1/g, "$2")
    .replace(/^(\s*)[*+] /gm, "$1- ")
    .trim();
}

function sourceLines({ title, url, about, paper }: FoundSource): string[] {
  const names = paper?.authors.length
    ? `${paper.authors.join(", ")}${paper.moreAuthors ? " et al." : ""}`
    : "";
  return [
    title,
    paper
      ? [names || "Authors not listed", paper.year ?? "year unknown", paper.venue]
          .filter(Boolean)
          .join(". ")
      : about,
    url,
    [
      paper?.preprint ? "Preprint, not peer reviewed" : "",
      paper?.cited === undefined ? "" : `cited ${times(paper.cited, "time")}`,
      paper?.pdf ? `free PDF: ${paper.pdf}` : "",
    ]
      .filter(Boolean)
      .join("; "),
  ].filter(Boolean);
}

function stepLines(step: AgentStep): string[] {
  const { kind, subject = "", limits, why, sources = [], found = [], total } = step;
  const what =
    kind === "search"
      ? `Searched: ${subject}${limits ? ` (${limits})` : ""}`
      : kind === "follow"
        ? `Followed the citations of: ${subject}${limits ? ` (${limits})` : ""}`
        : `Read: ${subject}`;
  return [
    what,
    why ? `Why: ${why}` : "",
    kind !== "read" && sources.length
      ? `Results: ${sources
          .map(({ name, state, count = 0 }) =>
            state === "answered" ? `${name} ${count}` : `${name} no answer`,
          )
          .join(", ")}`
      : "",
    kind !== "read" && total !== undefined
      ? `Kept: ${found.length} of ${times(total, "result")}${
          step.retracted ? `; ${times(step.retracted, "retracted paper")} left out` : ""
        }`
      : "",
    kind === "read" && step.text ? step.text : "",
    step.ok === false ? "This step failed." : "",
  ].filter(Boolean);
}

/** The search in one sentence, as a methods section states it. */
function statement(steps: readonly AgentStep[], day: string): string {
  const searches = steps.filter(({ kind }) => kind === "search");
  const places = [
    ...new Set(
      searches.flatMap(({ sources = [] }) =>
        sources.filter(({ state }) => state === "answered").map(({ name }) => name),
      ),
    ),
  ];
  if (!places.length) return "";
  const words = searches.map(
    ({ subject = "", limits }) => `"${subject}"${limits ? ` (${limits})` : ""}`,
  );
  return `On ${day}, ${listed(places)} ${
    places.length === 1 ? "was" : "were"
  } searched through LatexDo for ${listed(words)}. Results were merged and ranked automatically, and papers marked as retracted by these databases were left out.`;
}

export interface ResearchToKeep {
  question: string;
  answer: string;
  steps: readonly AgentStep[];
  /** The model that wrote the answer. */
  model?: string;
  now?: Date;
}

export function researchText({
  question,
  answer,
  steps,
  model,
  now = new Date(),
}: ResearchToKeep): string {
  const started = steps[0]?.startedAt;
  const when = started ? new Date(started) : now;
  const day = when.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const cited = citedIn(answer, steps);
  const depth = readingOf(steps);
  const used = new Set(cited.map(({ url }) => paperKey(url)));
  const others = [
    ...new Map(
      sourcesOf(steps)
        .filter(({ url }) => !used.has(paperKey(url)))
        .map((source) => [paperKey(source.url), source]),
    ).values(),
  ];
  const did = steps.filter(({ kind }) => kind !== "think" && kind !== "tool");
  const silent = [
    ...new Set(
      steps.flatMap(({ kind, sources = [] }) =>
        kind === "read"
          ? []
          : sources.filter(({ state }) => state !== "answered").map(({ name }) => name),
      ),
    ),
  ];
  const numbers = (sources: typeof cited) =>
    listed(sources.map(({ number }) => `[${number}]`));
  const papers = cited.filter(({ paper }) => paper);
  const unread = papers.filter(({ url }) => {
    const read = depth(url);
    return !read || read === "nothing";
  });
  const abstracts = papers.filter(({ url }) => depth(url) === "abstract");
  const preprints = papers.filter(({ paper }) => paper?.preprint);
  const checks = [
    unread.length
      ? `Not opened, known from the search results only: ${numbers(unread)}`
      : "",
    abstracts.length ? `Only the abstract was read: ${numbers(abstracts)}` : "",
    preprints.length ? `Preprint, not peer reviewed: ${numbers(preprints)}` : "",
    silent.length
      ? `Did not answer at least once, so papers may be missing: ${listed(silent)}`
      : "",
    cited.length ? "" : "The answer links to none of the sources that were found.",
    "An AI wrote the answer. Open each source before you cite it.",
  ].filter(Boolean);
  const keys: string[] = [];
  const bibtex = cited.flatMap(({ title, url, paper }) => {
    if (!paper) return [];
    const entry = bibtexForPaper(
      {
        provider: "OpenAlex",
        title,
        authors: paper.authors,
        moreAuthors: paper.moreAuthors,
        year: paper.year ?? null,
        venue: paper.venue,
        doi: paper.doi,
        url,
      },
      keys,
    );
    keys.push(entry.key);
    return [entry.bibtex];
  });
  const indented = (first: string, [head = "", ...rest]: string[]) =>
    [`${first} ${head}`, ...rest.map((line) => `    ${line}`)].join("\n");
  const method = statement(steps, day);

  return `${[
    question.trim(),
    [`Date: ${day}`, model ? `AI: ${model}` : ""].filter(Boolean).join("\n"),
    `${heading("ANSWER")}\n\n${plainText(answer)}`,
    cited.length
      ? `${heading("SOURCES")}\n\n${cited
          .map((source) =>
            indented(`[${source.number}]`, [
              ...sourceLines(source),
              ...(source.paper
                ? [
                    `Read: ${
                      depth(source.url)
                        ? depthText[depth(source.url)!]
                        : "not opened, only its search result"
                    }`,
                  ]
                : []),
            ]),
          )
          .join("\n\n")}`
      : "",
    `${heading("TO CHECK")}\n\n${checks.map((check) => `- ${check}`).join("\n")}`,
    did.length
      ? `${heading("METHOD")}\n\n${method ? `${method}\n\n` : ""}${did
          .map((step, index) => indented(`${index + 1}.`, stepLines(step)))
          .join("\n\n")}`
      : "",
    others.length
      ? `${heading("ALSO FOUND, NOT USED")}\n\n${others
          .map((source) => indented("-", sourceLines(source)))
          .join("\n\n")}`
      : "",
    bibtex.length ? `${heading("BIBTEX")}\n\n${bibtex.join("\n\n")}` : "",
  ]
    .filter(Boolean)
    .join("\n\n\n")}\n`;
}

/** The question as a file name every system accepts. */
export function researchFileName(question: string): string {
  const name = question
    .replace(/[\p{Cc}\\/:*?"<>|]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 70)
    .replace(/[. ]+$/, "");
  return `${name || "Research"}.txt`;
}
