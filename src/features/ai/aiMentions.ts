// Chat-input helpers for the AI sidebar: `@` file mentions and `\` quick
// commands. Pure functions so the popup UI (AiSidebar) and the send pipeline
// (useAiAgent) share one implementation and everything is unit-testable.

import { buildPaperReviewPrompt } from "./paperReview";

export interface MentionTrigger {
  kind: "file" | "command";
  /** Text typed after the trigger character, up to the caret. */
  query: string;
  /** Index of the trigger character (`@` or `\`) in the input. */
  start: number;
  /** Caret index (exclusive end of the query). */
  end: number;
}

export interface SlashCommand {
  /** Command name, typed as \name. */
  name: string;
  /** One-line description shown in the popup. */
  hint: string;
  /** Instruction sent to the model in place of the raw command token. */
  prompt: string;
}

/** Sent with a question when the person asks for research. */
export const researchPrompt = `Research this online before you answer. If the message needs no facts from research (a greeting, a thank you, a question about your last answer), just answer it.

1. Split the question into two to four searches with search_research, each with different words (synonyms, the method, the problem). Use topic words only, never sentences from my paper. For background, code or data, search with that kind too when it helps. In why, say in one short sentence what each search is for.
2. Read the abstracts. Search again when results are off topic or one side of the question is missing.
3. Open the two to four papers that matter most with read_paper, and check there what they really did and found. Use follow_citations on the most important one for newer work and criticism.
4. Answer the question first, in a few sentences, then give the evidence, strongest first: what was done, on how much data, what it showed. Put the source right after each claim as a numbered link, like [1](https://doi.org/10.1000/xyz), with the link exactly as in the results and the same number for the same paper.
5. Say where sources disagree, which are preprints, what you did not find, and which papers you read only as an abstract.

Every claim needs a source from the results. Never add a paper, number or link that is not in them.`;

/** The same with more searches and more reading, for a report instead of an answer. */
export function deepResearchPrompt(onThisComputer: boolean): string {
  // A small model forgets the beginning when it reads too much.
  const [searches, papers, followed] = onThisComputer
    ? ["four to five", "four to five", "the most important one"]
    : ["six to ten", "eight to twelve", "the two or three most important ones"];
  return `Do a deep research online on my question and write a report. I am away meanwhile: do not ask me anything, choose sensibly and say what you chose.

1. Split the question into its parts. Make ${searches} searches with search_research, for each part and with different words (synonyms, the method, the problem, the opposite view). Look for reviews and meta-analyses, and for recent work with from_year. Use topic words only, never sentences from my paper. Search code or data too when it helps. In why, say in one short sentence what each search is for.
2. Open ${papers} papers with read_paper, the ones the answer depends on, and check there what they really did and found: how many people or cases, which method, how large the effect, which limits.
3. Use follow_citations on ${followed}, for newer work, replications and criticism.
4. Look at what is still missing or contested, and search again for that before you write.
5. Write the report with these headings: Answer (a few sentences), Evidence (strongest first), Compared (a table of the main studies: study, method, size, result), Disagreements, Gaps (what nobody has studied yet), Next steps for me.

Put the source right after each claim as a numbered link, like [1](https://doi.org/10.1000/xyz), with the link exactly as in the results and the same number for the same paper. Say which are preprints and which papers you read only as an abstract. Every claim needs a source from the results. Never add a paper, number or link that is not in them.`;
}

export const slashCommands: SlashCommand[] = [
  {
    name: "research",
    hint: "Search papers and open sources online",
    prompt: researchPrompt,
  },
  {
    name: "fix",
    hint: "Compile and fix every error",
    prompt:
      "Compile the project and fix every compile error you find, then re-compile to verify the build is clean.",
  },
  {
    name: "summarize",
    hint: "Summarize the open document",
    prompt: "Read the active document and summarize what it says, section by section.",
  },
  {
    name: "outline",
    hint: "Outline the whole project",
    prompt:
      "List the project files, read the main .tex files, and give an outline of the whole project's structure and content.",
  },
  {
    name: "rewrite",
    hint: "Rewrite the selection",
    prompt:
      "Rewrite the currently selected text to be clearer and more concise, preserving meaning, LaTeX validity, and the document's style.",
  },
  {
    name: "proofread",
    hint: "Proofread the open document",
    prompt:
      "Proofread the active document for grammar, clarity, and LaTeX issues, and apply the fixes.",
  },
  {
    name: "cite",
    hint: "Suggest citations for the selection",
    prompt:
      "Recommend citations from the project bibliography for the currently selected passage and insert the best \\cite keys.",
  },
  {
    name: "review",
    hint: "Peer-review the whole paper",
    // The Review button sends the same instruction with the author's settings.
    prompt: buildPaperReviewPrompt({
      projectName: "",
      rootFile: "",
      access: {
        chatHistory: true,
        currentEditor: true,
        projectFiles: true,
        bibliography: true,
        researcherProfile: true,
        onlineResearch: true,
      },
    }),
  },
  {
    name: "check",
    hint: "Run the built-in checkers",
    prompt:
      "Run the built-in checkers (structure, citations, acronyms, notation) and report the findings with suggested fixes.",
  },
];

const filePattern = /^[\w./-]*$/;
const commandPattern = /^[a-zA-Z-]*$/;

/**
 * Find an open `@file` or `\command` token ending at the caret, if any.
 * The trigger must start a word so LaTeX typed mid-sentence (`a\cite{x}`)
 * or emails (`a@b`) don't pop the picker.
 */
export function detectTrigger(text: string, caret: number): MentionTrigger | null {
  const before = text.slice(0, Math.max(0, Math.min(caret, text.length)));
  const start = Math.max(before.lastIndexOf("@"), before.lastIndexOf("\\"));
  if (start === -1) return null;
  if (start > 0 && !/[\s([{]/.test(text[start - 1])) return null;
  const kind = text[start] === "@" ? "file" : "command";
  const query = before.slice(start + 1);
  if (!(kind === "file" ? filePattern : commandPattern).test(query)) return null;
  return { kind, query, start, end: before.length };
}

function baseName(path: string): string {
  const i = path.lastIndexOf("/");
  return i === -1 ? path : path.slice(i + 1);
}

/** Rank project files against the query typed after `@`. */
export function filterFileSuggestions(
  files: string[],
  query: string,
  limit = 8,
): string[] {
  const q = query.toLowerCase();
  const scored: { path: string; score: number }[] = [];
  for (const path of files) {
    const lower = path.toLowerCase();
    const base = baseName(lower);
    let score: number;
    if (!q) score = 1;
    else if (base.startsWith(q)) score = 3;
    else if (base.includes(q)) score = 2;
    else if (lower.includes(q)) score = 1;
    else continue;
    scored.push({ path, score });
  }
  return scored
    .sort((a, b) => b.score - a.score || a.path.localeCompare(b.path))
    .slice(0, limit)
    .map((s) => s.path);
}

/** Commands whose name starts with the query typed after `\`. */
export function filterCommandSuggestions(query: string): SlashCommand[] {
  const q = query.toLowerCase();
  return slashCommands.filter((c) => c.name.startsWith(q));
}

/**
 * Resolve every `@token` in the message against the known project files.
 * A token matches on exact path, path suffix (`@intro.tex` →
 * `sections/intro.tex`), or unique basename prefix.
 */
export function extractFileMentions(text: string, files: string[]): string[] {
  const resolved: string[] = [];
  for (const match of text.matchAll(/(?:^|[\s([{])@([\w./-]+)/g)) {
    const token = match[1].replace(/[.,;:]+$/, "");
    if (!token) continue;
    const lower = token.toLowerCase();
    const hit =
      files.find((f) => f.toLowerCase() === lower) ??
      files.find((f) => f.toLowerCase().endsWith(`/${lower}`)) ??
      files.find((f) => baseName(f.toLowerCase()).startsWith(lower));
    if (hit && !resolved.includes(hit)) resolved.push(hit);
  }
  return resolved;
}

/**
 * If the message starts with a known `\command`, replace the token with the
 * command's full instruction; the rest of the message rides along as extra
 * guidance. Unknown commands and LaTeX like `\cite{key}` pass through as-is.
 */
export function expandSlashCommand(text: string): string {
  const trimmed = text.trim();
  const match = /^\\([a-zA-Z-]+)(?=\s|$)/.exec(trimmed);
  if (!match) return text;
  const command = slashCommands.find((c) => c.name === match[1].toLowerCase());
  if (!command) return text;
  const rest = trimmed.slice(match[0].length).trim();
  return rest
    ? `${command.prompt}\n\nAdditional instructions: ${rest}`
    : command.prompt;
}

const maxAttachedFiles = 6;
const maxAttachedChars = 20000;

/**
 * Read each `@`-mentioned file and append its contents to the model-facing
 * message so even providers that never call tools see the referenced context.
 */
export async function attachMentionedFiles(
  text: string,
  mentions: string[],
  readFile: (path: string) => Promise<string>,
): Promise<string> {
  if (mentions.length === 0) return text;
  const blocks: string[] = [];
  for (const path of mentions.slice(0, maxAttachedFiles)) {
    try {
      const content = await readFile(path);
      const clipped =
        content.length > maxAttachedChars
          ? `${content.slice(0, maxAttachedChars)}\n… (truncated; read_file for the rest)`
          : content;
      blocks.push(`[Attached file: ${path}]\n${clipped}`);
    } catch (error) {
      blocks.push(
        `[Attached file: ${path}] (could not read: ${
          error instanceof Error ? error.message : String(error)
        })`,
      );
    }
  }
  return `${text}\n\n${blocks.join("\n\n")}`;
}
