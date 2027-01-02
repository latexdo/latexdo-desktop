// Finds papers the bibliography misses. The assistant writes the searches and
// judges the results; every paper comes from a scholarly index, never from it.

import type { PaperSource } from "../../checks/paperSource";
import { viewPaper } from "../../checks/paperView";
import type { CitationEntry } from "../../latex/latexIndex";
import {
  libraryEntryForPaper,
  mergeOnlinePapers,
} from "../citations/citationAssistant";
import type { ScholarlyPaper } from "../scholarly/scholarlyTypes";
import { askForJson, field, records, untrusted, type AgentRun } from "./agentTools";

export interface SuggestedReference {
  paper: ScholarlyPaper;
  why: string;
  /** The section, or the words, it belongs to. */
  where: string;
}

export interface ReferenceTools extends AgentRun {
  search(query: string): Promise<ScholarlyPaper[]>;
  onProgress(note: string): void;
  thisYear: number;
}

const maxQueries = 6;
const maxCandidates = 40;

export function describePaper(source: PaperSource, limit: number): string {
  const view = viewPaper(source.text);
  const clean = (from: number, to: number) =>
    view.prose.slice(from, to).replace(/\s+/g, " ").trim();
  const parts = [
    view.abstract ? `Abstract: ${clean(view.abstract.start, view.abstract.end)}` : "",
    ...view.sections
      .filter(({ level }) => level === 2)
      .map(({ title, bodyStart, end }) => ({ title, text: clean(bodyStart, end) }))
      .map(({ title, text }, _index, all) => {
        // Related work says the most about what is missing.
        const share = /related|background|introduction/i.test(title) ? 3 : 1;
        const room = (limit - 2000) / (all.length + 6);
        return `Section "${title}": ${text.slice(0, Math.floor(room * share))}`;
      }),
  ].filter(Boolean);
  return (parts.length ? parts.join("\n\n") : clean(0, view.prose.length)).slice(
    0,
    limit,
  );
}

export async function findReferences(
  source: PaperSource,
  bibliography: readonly CitationEntry[],
  /** What to look for, or "" for the whole paper. */
  focus: string,
  tools: ReferenceTools,
): Promise<SuggestedReference[]> {
  const paper = describePaper(source, 24_000);
  const wish = focus.trim()
    ? `\n\nThe author looks for references for this in particular: ${focus.trim().slice(0, 1500)}`
    : "";
  tools.onProgress("Reading your paper");
  const plan = await askForJson(
    tools,
    `You help the author of a scientific paper find references it misses: closely related work, the original source of a method it uses, recent work, and evidence for claims without a citation.
Answer with ONE JSON object and nothing else: {"queries": ["..."]}
Give 3 to ${maxQueries} different searches for a scholarly index, each 3 to 8 plain words, no operators, no author names. ${untrusted}`,
    `${paper}\n\nIt already cites:\n${bibliography
      .slice(0, 150)
      .map(({ title, year }) => `- ${title ?? "?"} (${year ?? "?"})`)
      .join("\n")}${wish}`,
  );
  const queries = (Array.isArray(plan.queries) ? plan.queries : [])
    .map((query) => field(query, 160))
    .filter(Boolean)
    .slice(0, maxQueries);
  if (!queries.length)
    throw new Error("The assistant proposed no searches. Try again.");

  const lists: ScholarlyPaper[][] = [];
  let failed = 0;
  for (const query of queries) {
    if (tools.isStopped()) return [];
    tools.onProgress(`Searching for "${query}"`);
    try {
      lists.push(await tools.search(query));
    } catch {
      failed += 1;
    }
  }
  if (failed === queries.length)
    throw new Error("The scholarly indexes did not answer. Try again later.");
  const candidates = mergeOnlinePapers(lists, 200)
    .filter((found) => !found.retracted && !libraryEntryForPaper(found, bibliography))
    .slice(0, maxCandidates);
  if (!candidates.length) return [];

  tools.onProgress("Choosing the relevant ones");
  const choice = await askForJson(
    tools,
    `You choose which papers a scientific paper should also cite.
Answer with ONE JSON object and nothing else: {"references": [{"number": 3, "why": "...", "where": "..."}]}
- At most 10, the most useful first. Fewer is better than weak ones; an empty list is fine.
- "why": one plain sentence on what it adds to this paper. Say only what its title and abstract show.
- "where": the section it belongs in.
- Prefer work that is directly related, primary sources, and recent work. This year is ${tools.thisYear}.
- ${untrusted}`,
    `The paper:\n${paper}${wish}\n\nFound papers:\n${candidates
      .map(
        ({ title, year, venue, abstract, citationCount }, index) =>
          `${index + 1}. ${title} (${year ?? "?"}${venue ? `, ${venue}` : ""}${citationCount ? `, cited ${citationCount} times` : ""})${abstract ? `\n   ${abstract.slice(0, 500)}` : ""}`,
      )
      .join("\n")}`,
  );
  const seen = new Set<number>();
  return records(choice.references, 10).flatMap((entry) => {
    const number = Number(entry.number);
    const found = candidates[number - 1];
    if (!found || seen.has(number)) return [];
    seen.add(number);
    return [
      { paper: found, why: field(entry.why, 400), where: field(entry.where, 160) },
    ];
  });
}
