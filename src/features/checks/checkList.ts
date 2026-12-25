// The checks an author sees before running anything, and how each one runs.
import {
  CaseSensitive,
  FileText,
  Hammer,
  Landmark,
  LibraryBig,
  ListTodo,
  ListTree,
  type LucideIcon,
  RefreshCw,
  Sigma,
  SpellCheck,
  TriangleAlert,
} from "lucide-react";
import type { PaperCheckCategory } from "../../checks/runPaperChecks";
import type { PaperSource } from "../../checks/paperSource";
import {
  askForJson,
  field,
  realQuote,
  records,
  untrusted,
  type AgentRun,
} from "../paperAgents/agentTools";
import type { CheckFinding, CustomCheck } from "./checksStore";

export interface BuiltInCheck {
  id: string;
  icon: LucideIcon;
  title: string;
  /** What it looks at, in one plain sentence. */
  about: string;
  /** What is happening while it runs. */
  doing: string;
  /** Categories of the shared paper checks; the others run on their own. */
  categories?: PaperCheckCategory[];
}

export const builtInChecks: BuiltInCheck[] = [
  {
    id: "compile",
    icon: Hammer,
    title: "The paper compiles",
    about: "Builds the PDF and looks for LaTeX errors.",
    doing: "Building the PDF",
  },
  {
    id: "warnings",
    icon: TriangleAlert,
    title: "No LaTeX warnings",
    about:
      "Lines that are too wide, missing references and all else LaTeX warns about.",
    doing: "Reading what LaTeX reported",
  },
  {
    id: "leftovers",
    icon: ListTodo,
    title: "Nothing is left to write",
    about: "Finds TODO notes, ?? marks, placeholder text and empty sections.",
    doing: "Looking for notes and gaps",
  },
  {
    id: "structure",
    icon: ListTree,
    title: "Structure",
    about: "Abstract, introduction, related work, results and repeated numbers.",
    doing: "Reading the sections",
    categories: ["Structure"],
  },
  {
    id: "citations",
    icon: LibraryBig,
    title: "Citations and references",
    about: "Missing keys, unused entries and incomplete references.",
    doing: "Following every citation",
    categories: ["Citations"],
  },
  {
    id: "venue",
    icon: Landmark,
    title: "Venue format",
    about: "The template and sections your conference or journal expects.",
    doing: "Comparing with the venue",
    categories: ["Venue"],
  },
  {
    id: "submission",
    icon: FileText,
    title: "Length and PDF",
    about: "Page, abstract and keyword limits, and problems in the build.",
    doing: "Measuring the pages",
    categories: ["Submission"],
  },
  {
    id: "acronyms",
    icon: CaseSensitive,
    title: "Acronyms",
    about: "Each short form is explained once, before it is used.",
    doing: "Looking up short forms",
    categories: ["Acronyms"],
  },
  {
    id: "notation",
    icon: Sigma,
    title: "Notation",
    about: "Symbols are defined and mean one thing.",
    doing: "Comparing symbols",
    categories: ["Notation"],
  },
  {
    id: "reproducibility",
    icon: RefreshCw,
    title: "Data, code and linked results",
    about: "Readers can find your data and code, and linked numbers are current.",
    doing: "Looking for data and code",
    categories: ["Reproducibility", "Linked results"],
  },
];

/** Only where grammar checking is on: it sends the open file to its service. */
export const writingCheck: BuiltInCheck = {
  id: "writing",
  icon: SpellCheck,
  title: "Writing",
  about: "Grammar and style in the file that is open.",
  doing: "Reading your sentences",
};

/** What every paper has. The live checks only judge what is already there. */
export function findMissingParts(source: PaperSource): CheckFinding[] {
  const { text } = source;
  const kind = /\\documentclass\s*(?:\[[^\]]*\])?\s*\{([^}]*)\}/.exec(text)?.[1] ?? "";
  if (/letter|beamer|standalone|book|report|thesis|poster|cv/i.test(kind)) return [];
  const missing = (name: string, suggestion: string): CheckFinding => ({
    message: `The paper has no ${name}`,
    suggestion,
    ...source.origins[0],
  });
  return [
    ...(/\\[a-z]*title\*?\s*(?:\[[^\]]*\])?\s*\{/i.test(text)
      ? []
      : [missing("title", "Add \\title{…} and \\maketitle.")]),
    ...(/\\begin\s*\{[a-z]*abstract\*?\}|\\[a-z]*abstract\s*\{/i.test(text)
      ? []
      : [missing("abstract", "Add one with \\begin{abstract} … \\end{abstract}.")]),
  ];
}

const leftovers: [RegExp, string][] = [
  [/\\(?:todo|missingfigure|fixme)\b(?:\[[^\]]*\])?\{?/, "A \\todo note is still here"],
  [/\b(?:TODO|FIXME|XXX|TBD|TBA)\b/, "An unfinished note is still here"],
  [/(?<!\?)\?\?(?!\?)/, "?? marks a missing number or reference"],
  [/\blorem ipsum\b/i, "Placeholder text is still here"],
  [
    /\\(?:cite[a-z]*|ref|cref|autoref|eqref)\*?(?:\[[^\]]*\])*\{\s*\}/i,
    "A citation or reference is empty",
  ],
];

/** What an author meant to come back to. Comments never reach the page. */
export function findLeftovers(source: PaperSource): CheckFinding[] {
  const lines = source.text.split("\n");
  const start = lines.findIndex((line) => line.includes("\\begin{document}"));
  const findings: CheckFinding[] = [];
  let verbatim = false;
  let heading: { title: string; index: number } | null = null;
  const at = (index: number) => ({
    file: source.origins[index]?.file,
    line: source.origins[index]?.line,
  });
  lines.forEach((line, index) => {
    if (index <= start) return;
    if (/\\begin\{(?:verbatim|lstlisting|minted)\*?\}/.test(line)) verbatim = true;
    if (/\\end\{(?:verbatim|lstlisting|minted)\*?\}/.test(line)) verbatim = false;
    if (verbatim) {
      heading = null;
      return;
    }
    const plain = line.replace(/\\(?:url|href|path)\s*\{[^{}]*\}/g, "");
    for (const [pattern, message] of leftovers) {
      if (!pattern.test(plain)) continue;
      findings.push({ message, detail: line.trim().slice(0, 160), ...at(index) });
      break;
    }
    const section = /\\((?:sub){0,2})section\*?\s*(?:\[[^\]]*\])?\{([^{}]+)\}/.exec(
      line,
    );
    const ends =
      /\\(?:end\{document\}|bibliography\b|printbibliography|appendix\b)/.test(line);
    if (heading && ((section && !section[1]) || ends)) {
      findings.push({
        message: `The section "${heading.title}" is empty`,
        ...at(heading.index),
      });
      heading = null;
    }
    const rest = line
      .replace(/\\(?:sub){0,2}section\*?\s*(?:\[[^\]]*\])?\{[^{}]*\}/, "")
      .replace(/\\label\{[^{}]*\}/g, "")
      .trim();
    if (section) heading = section[1] || rest ? null : { title: section[2]!, index };
    else if (rest) heading = null;
  });
  return findings;
}

const letters = (text: string) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");

/** The line a quote starts on; it may run over the lines after it. */
export function placeOfQuote(
  source: PaperSource,
  quote: string,
): { file?: string; line?: number } {
  const wanted = letters(quote.split(/\.{3}|…/)[0]!).slice(0, 60);
  if (wanted.length < 6) return {};
  const lines = source.text.split("\n").map(letters);
  const ends: number[] = [];
  let length = 0;
  for (const line of lines) ends.push((length += line.length));
  const found = lines.join("").indexOf(wanted);
  if (found < 0) return {};
  const origin = source.origins[ends.findIndex((end) => end > found)];
  return origin ? { file: origin.file, line: origin.line } : {};
}

/** One of the author's own checks, answered by the assistant with quotes. */
export async function runCustomCheck(
  check: CustomCheck,
  source: PaperSource,
  run: AgentRun,
  limit: number,
): Promise<CheckFinding[]> {
  const parts: string[] = [];
  for (let at = 0; at < source.text.length && parts.length < 12; at += limit)
    parts.push(source.text.slice(at, at + limit));
  const findings: CheckFinding[] = [];
  for (const [index, part] of parts.entries()) {
    const answer = await askForJson(
      run,
      `You check a LaTeX paper against ONE rule from its author. ${untrusted}
Report only clear violations of that rule, never other problems. The text may be one part of a longer paper: do not report something as missing just because it is not in this part, unless this is the only part.
Answer with one JSON object: {"problems":[{"quote":"exact words copied from the paper","problem":"what is wrong, one sentence","fix":"what to write or do instead, one sentence"}]}. Use an empty list when the rule is respected.`,
      `Rule: ${check.instruction}\n\nPart ${index + 1} of ${parts.length}:\n${part}`,
    );
    if (!Array.isArray(answer.problems))
      throw new Error("The assistant's answer could not be read. Try again.");
    for (const item of records(answer.problems, 25)) {
      const message = field(item.problem, 300);
      if (!message) continue;
      const quote = realQuote(item.quote, source.text);
      // Words that are not in the paper are not evidence.
      if (!quote && field(item.quote, 600)) continue;
      findings.push({
        message,
        detail: quote ? `“${quote}”` : undefined,
        // The assistant words it differently each time; the quote stays.
        key: quote ? `quote|${quote}` : undefined,
        suggestion: field(item.fix, 400) || undefined,
        ...(quote ? placeOfQuote(source, quote) : {}),
      });
    }
  }
  return findings;
}

/** What the assistant is asked when the author presses "Fix with AI". */
export function fixPrompt(
  items: { title: string; findings: CheckFinding[] }[],
): string {
  const lines = items.flatMap(({ title, findings }) => [
    `## ${title}`,
    ...findings.slice(0, 40).map((finding) => {
      const place = finding.file ? `${finding.file}:${finding.line ?? 1} ` : "";
      const help = finding.suggestion ? ` Suggested: ${finding.suggestion}` : "";
      return `- ${place}${finding.message}. ${finding.detail ?? ""}${help}`.trim();
    }),
  ]);
  return `LatexDo's checks found the problems below in this paper. Fix them in the source files.

Rules:
- Read each place first. The checks can be wrong: when the text is fine as it is, leave it and say so.
- Make the smallest change that solves the problem. Keep the author's meaning, voice, numbers, citations and labels.
- Never invent results, references, names or facts. When a fix needs something only the author knows, change nothing there and ask.
- When you are done, compile, then list what you changed and what is left for the author.

${lines.join("\n")}`;
}
