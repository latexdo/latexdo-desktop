// "Paper X reports Y": reads each cited paper and says whether it does.

import type { PaperSource } from "../../checks/paperSource";
import { paperLineOrigin } from "../../checks/paperSource";
import { viewPaper } from "../../checks/paperView";
import type { CitationEntry } from "../../latex/latexIndex";
import {
  askForJson,
  field,
  realQuote,
  records,
  relevantParts,
  untrusted,
  type AgentRun,
} from "./agentTools";

export interface CitationClaim {
  id: string;
  key: string;
  /** The sentence, with every citation as [key]. */
  text: string;
  /** The sentence as the author wrote it, math and commands included. */
  latex: string;
  /** Everything the sentence cites. */
  keys: string[];
  file: string;
  line: number;
}

export interface CitedSource {
  /** How much of the paper could be read. */
  coverage: "full" | "abstract" | "none";
  text: string;
  /** Where the text came from, for the person. */
  origin: string;
}

export type ClaimVerdict =
  | "supported"
  /** True in part, or stated more strongly than the paper does. */
  | "partly"
  | "contradicted"
  /** The text that was read does not say it. */
  | "not-found"
  /** The cited paper could not be read, or the answer could not be trusted. */
  | "unchecked";

export interface CheckedClaim extends CitationClaim {
  verdict: ClaimVerdict;
  explanation: string;
  /** From the cited paper, and really in it. */
  quote: string;
  suggestion: string;
  coverage: CitedSource["coverage"];
  origin: string;
}

const maxClaimsPerPaper = 12;
const abbreviations =
  /(?:\b(?:et al|e\.g|i\.e|cf|vs|resp|approx|fig|figs|eq|eqs|sec|tab|ref|refs|no|dr|prof|al)|\b[A-Z])\.$/i;

function sentenceStart(prose: string, at: number): number {
  const from = Math.max(0, at - 900);
  const before = prose.slice(from, at);
  let start = 0;
  // Citations and commands are blanks here, and a blank line ends a paragraph.
  for (const match of before.matchAll(/[.!?](?=\s+\S)|\n[ \t]*\n/g)) {
    const end = match.index + match[0].length;
    if (match[0][0] !== "\n" && abbreviations.test(before.slice(0, end))) continue;
    start = end;
  }
  return from + start;
}

function sentenceEnd(prose: string, at: number): number {
  const after = prose.slice(at, at + 900);
  for (const match of after.matchAll(/[.!?](?=\s|$)|\n[ \t]*\n/g)) {
    const end = match.index + match[0].length;
    if (
      match[0][0] !== "\n" &&
      abbreviations.test(prose.slice(Math.max(0, at - 20), at + end))
    )
      continue;
    return at + end;
  }
  return at + after.length;
}

const blocks =
  "document|abstract|itemize|enumerate|description|quote|quotation|center|figure|table";
/** What stands between two sentences without being part of either. */
const between = new RegExp(
  String.raw`\\(?:(?:part|chapter|(?:sub)*section|(?:sub)?paragraph|title|label)\*?\s*(?:\[[^\]]*\]\s*)?\{[^{}]*\}|(?:begin|end)\s*\{(?:${blocks})\*?\}(?:\[[^\]]*\])?|(?:item|maketitle|centering|noindent)\b(?:\s*\[[^\]]*\])?)`,
  "g",
);

/** The LaTeX of a sentence, without a heading before it or a list after it. */
function sentenceLatex(source: string, start: number, at: number, end: number) {
  const before = [...source.slice(start, at).matchAll(between)].at(-1);
  const from = before ? start + before.index + before[0].length : start;
  const after = source.slice(at, end).search(between);
  return source.slice(from, after < 0 ? end : at + after).trim();
}

/** Every sentence that cites something, once per cited work. */
export function collectClaims(source: PaperSource): CitationClaim[] {
  const view = viewPaper(source.text);
  const citations = view.citations.filter(({ command }) => command !== "nocite");
  const claims = new Map<string, CitationClaim>();
  for (const citation of citations) {
    // "... as shown before. [4]": a citation after the full stop belongs to it.
    const lead = view.prose.slice(0, citation.start).trimEnd();
    const afterStop =
      /[.!?]$/.test(lead) &&
      !abbreviations.test(lead.slice(-20)) &&
      !/\n[ \t]*\n/.test(view.prose.slice(lead.length, citation.start)) &&
      /^\s*(?:$|\n[ \t]*\n|[A-Z])/.test(
        view.prose.slice(citation.end, citation.end + 200),
      );
    const anchor = afterStop ? lead.length - 1 : citation.start;
    const start = sentenceStart(view.prose, anchor);
    const end = Math.max(citation.end, sentenceEnd(view.prose, anchor));
    let text = "";
    let at = start;
    const keys = new Set<string>();
    for (const other of citations) {
      if (other.start < start || other.end > end) continue;
      text += `${view.prose.slice(at, other.start)} [${other.keys.join(", ")}] `;
      at = other.end;
      for (const key of other.keys) keys.add(key);
    }
    text = `${text}${view.prose.slice(at, end)}`
      .replace(/\s+/g, " ")
      .replace(/ ([.,;:!?)])/g, "$1")
      .trim();
    // "See [4]." claims nothing that could be checked.
    const words = text.replace(/\[[^\]]*\]/g, " ").match(/\p{L}{2,}/gu)?.length ?? 0;
    if (words < 4) continue;
    const line = view.lineAt(citation.start);
    const origin = paperLineOrigin(source, line);
    for (const key of citation.keys) {
      const id = `${key}@${start}`;
      if (claims.has(id)) continue;
      claims.set(id, {
        id,
        key,
        text: text.slice(0, 1200),
        latex: sentenceLatex(source.text, start, anchor, end),
        keys: [...keys],
        file: origin?.file ?? "",
        line: origin?.line ?? line,
      });
    }
  }
  return [...claims.values()];
}

const systemPrompt = `You check whether a scientific paper's sentences describe a work they cite correctly.

You get the text of ONE cited work and numbered sentences that cite it. Citations look like [key].
Answer with ONE JSON object and nothing else:
{"claims": [{"id": 1, "verdict": "supported" | "partly" | "contradicted" | "not-found", "explanation": "...", "quote": "...", "suggestion": "..."}]}

- Judge only what the sentence says about the cited work given to you. Other citations in the sentence have their own part.
- "supported": the work says this. "partly": only part of it, or the sentence is stronger or more general than the work. "contradicted": the work says something else, such as another number, direction, dataset or conclusion. "not-found": the text does not cover it.
- A sentence that only names or introduces the work is "supported" when the work is what the sentence says it is.
- "quote" is copied word for word from the cited work's text, at most 40 words. It is required for supported, partly and contradicted.
- "explanation" is one or two plain sentences: what the work really says and how the sentence differs.
- "suggestion" is a corrected sentence that keeps the author's style and the [key] citations. Give it only for partly and contradicted.
- Never use your own knowledge of the work. If the text is not enough, answer "not-found".
- ${untrusted}`;

const verdicts = new Set(["supported", "partly", "contradicted", "not-found"]);

export function readVerdicts(
  reply: Record<string, unknown>,
  claims: readonly CitationClaim[],
  source: CitedSource,
): CheckedClaim[] {
  const answers = records(reply.claims, 100);
  return claims.map((claim, index) => {
    const answer = answers.find(({ id }) => Number(id) === index + 1);
    const base = {
      ...claim,
      coverage: source.coverage,
      origin: source.origin,
      quote: "",
      suggestion: "",
    };
    const verdict = field(answer?.verdict, 20);
    if (!answer || !verdicts.has(verdict)) {
      return {
        ...base,
        verdict: "unchecked" as const,
        explanation: "The assistant gave no usable answer for this sentence.",
      };
    }
    if (verdict === "not-found") {
      return {
        ...base,
        verdict: "not-found" as const,
        explanation:
          source.coverage === "abstract"
            ? "The abstract does not mention this. The full paper may."
            : field(answer.explanation, 600) || "The paper's text does not say this.",
      };
    }
    const quote = realQuote(answer.quote, source.text);
    if (!quote) {
      return {
        ...base,
        verdict: "unchecked" as const,
        explanation:
          "The assistant judged this without a passage that is really in the cited paper, so its answer is not shown.",
      };
    }
    return {
      ...base,
      verdict: verdict as ClaimVerdict,
      quote,
      explanation: field(answer.explanation, 600),
      suggestion: verdict === "supported" ? "" : field(answer.suggestion, 1200),
    };
  });
}

export interface ClaimCheckTools extends AgentRun {
  /** The text of a cited work, or as much of it as can be found. */
  readSource(entry: CitationEntry): Promise<CitedSource>;
  /** Most characters of a cited paper sent at once. */
  sourceLimit: number;
  onProgress(done: number, total: number, title: string): void;
  onChecked(claims: CheckedClaim[]): void;
}

export async function checkClaims(
  claims: readonly CitationClaim[],
  bibliography: readonly CitationEntry[],
  tools: ClaimCheckTools,
): Promise<void> {
  const byKey = new Map<string, CitationClaim[]>();
  for (const claim of claims)
    byKey.set(claim.key, [...(byKey.get(claim.key) ?? []), claim]);
  const entries = new Map(bibliography.map((entry) => [entry.key, entry]));
  let done = 0;
  for (const [key, own] of byKey) {
    if (tools.isStopped()) return;
    const entry = entries.get(key);
    tools.onProgress(done, byKey.size, entry?.title ?? key);
    const leaveUnchecked = (explanation: string) =>
      tools.onChecked(
        own.map((claim) => ({
          ...claim,
          verdict: "unchecked",
          explanation,
          quote: "",
          suggestion: "",
          coverage: "none",
          origin: "",
        })),
      );
    if (!entry) {
      leaveUnchecked("This key is not in the bibliography.");
    } else {
      const source = await tools.readSource(entry);
      if (tools.isStopped()) return;
      if (source.coverage === "none") {
        leaveUnchecked(
          "No open text of this paper was found. Add its PDF to your reference library and check again.",
        );
      } else {
        for (let at = 0; at < own.length; at += maxClaimsPerPaper) {
          const batch = own.slice(at, at + maxClaimsPerPaper);
          const text = relevantParts(
            source.text,
            batch.map((claim) => claim.text).join(" "),
            tools.sourceLimit,
          );
          const reply = await askForJson(
            tools,
            systemPrompt,
            `Cited work [${key}]: ${entry.title ?? key}\nYou have ${source.coverage === "full" ? "its text, possibly shortened" : "only its abstract"}:\n<<<\n${text}\n>>>\n\nSentences:\n${batch.map((claim, index) => `${index + 1}. ${claim.text}`).join("\n")}`,
          );
          tools.onChecked(readVerdicts(reply, batch, source));
        }
      }
    }
    done += 1;
  }
  tools.onProgress(done, byKey.size, "");
}
