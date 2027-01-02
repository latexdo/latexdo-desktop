// The author's own checks: words to avoid, found at once and without AI, or a
// rule that the assistant reads the paper for.
import type { PaperSource } from "../../checks/paperSource";
import { readGroup, viewPaper, type PaperView } from "../../checks/paperView";
import type { AgentRun } from "../paperAgents/agentTools";
import { runCustomCheck } from "./checkList";
import type { CheckDraft, CheckFinding } from "./checksStore";

const mostPlaces = 200;

/** "subjects, test persons" as a list, without what is there twice. */
export function wordList(text: string): string[] {
  const words = text
    .split(/[,;\n]/)
    .map((word) => word.replace(/\s+/g, " ").trim())
    // A star alone would match every word.
    .filter((word) => /[\p{L}\p{N}]/u.test(word));
  return [...new Map(words.map((word) => [word.toLowerCase(), word])).values()];
}

const quoted = (words: string[]) => words.map((word) => `“${word}”`).join(", ");

/** The rule in words, as the list of checks shows it. */
export const wordRule = (words: string[], instead: string) =>
  instead ? `Write “${instead}”, not ${quoted(words)}` : `Never write ${quoted(words)}`;

function rangeOf(view: PaperView, where: string): { start: number; end: number } {
  const wanted = where.toLowerCase();
  const range =
    wanted === "abstract"
      ? view.abstract
      : view.sections.find(({ title }) => title.toLowerCase() === wanted);
  if (!range) throw new Error(`This paper has no part called “${where}”.`);
  return range;
}

/** The parts a check can be limited to. */
export function partsOf(source: PaperSource): string[] {
  const view = viewPaper(source.text);
  const titles = view.sections
    .filter(({ level, title }) => level <= 2 && title)
    .map(({ title }) => title);
  return [...new Set([...(view.abstract ? ["Abstract"] : []), ...titles])];
}

/** Finds words where a reader sees them: not in code, comments, keys or math. */
export function findWords(
  source: PaperSource,
  { words = [], instead, where }: CheckDraft,
): CheckFinding[] {
  if (!words.length) return [];
  const view = viewPaper(source.text);
  const { start, end } = where
    ? rangeOf(view, where)
    : { start: 0, end: source.text.length };
  let text = view.prose;
  // A title given before \begin{document} is printed too.
  const title = /\\title\b\*?\s*(?:\[[^\]]*\])?/.exec(view.body);
  const group = title && readGroup(view.body, title.index + title[0].length);
  if (group)
    text =
      text.slice(0, group.start) +
      view.body.slice(group.start, group.end) +
      text.slice(group.end);
  const pattern = [...words]
    // "data sets" before "data", or the shorter one would win.
    .sort((a, b) => b.length - a.length)
    .map((word) =>
      word
        .replace(/[\\^$.+?()[\]{}|]/g, "\\$&")
        .replace(/\*/g, "[\\p{L}\\p{N}]*")
        .replace(/ /g, "[\\s~]+"),
    )
    .join("|");
  const findings: CheckFinding[] = [];
  for (const match of text.matchAll(
    new RegExp(`(?<![\\p{L}\\p{N}\\\\])(?:${pattern})(?![\\p{L}\\p{N}])`, "giu"),
  )) {
    if (match.index < start || match.index >= end) continue;
    if (findings.length >= mostPlaces) break;
    const after = match.index + match[0].length;
    // Whole words around it, as a reader sees them.
    const before = text.slice(Math.max(0, match.index - 45), match.index);
    const near = [
      match.index > 45 ? before.replace(/^\S*/, "") : before,
      match[0],
      text.slice(after, after + 45).replace(/\S*$/, ""),
    ]
      .join("")
      .replace(/\s+/g, " ")
      .trim();
    findings.push({
      message: `“${match[0].replace(/[\s~]+/g, " ")}” is written here`,
      detail: `… ${near} …`,
      suggestion: instead ? `Write “${instead}” instead.` : undefined,
      ...source.origins[view.lineAt(match.index) - 1],
    });
  }
  return findings;
}

/** `agent` is only asked for a rule that needs reading. */
export async function runOwnCheck(
  check: CheckDraft,
  source: PaperSource,
  agent: AgentRun,
  limit: number,
): Promise<CheckFinding[]> {
  if (check.words) return findWords(source, check);
  let part = source;
  if (check.where) {
    const view = viewPaper(source.text);
    const { start, end } = rangeOf(view, check.where);
    const [first, last] = [
      view.lineAt(start) - 1,
      view.lineAt(Math.max(start, end - 1)),
    ];
    part = {
      text: source.text.split("\n").slice(first, last).join("\n"),
      origins: source.origins.slice(first, last),
    };
  }
  return await runCustomCheck(check, part, agent, limit);
}
