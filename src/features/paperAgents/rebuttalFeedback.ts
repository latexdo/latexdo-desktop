// Reads the answers to reviewers as a critical editor would, before they do.

import type { PaperSource } from "../../checks/paperSource";
import { viewPaper } from "../../checks/paperView";
import type { RebuttalItem } from "../../types";
import {
  askForJson,
  field,
  realQuote,
  relevantParts,
  untrusted,
  type AgentRun,
} from "./agentTools";

export interface RebuttalFeedback {
  /** The comment and answer it is about; an edited answer makes it old. */
  about: string;
  addressed: "yes" | "partly" | "no";
  /** Points of the comment the answer leaves open. */
  missing: string[];
  confidence: "high" | "medium" | "low";
  confidenceReason: string;
  /** Empty when the tone is fine. */
  tone: string;
  /** Changes the answer says were made, looked up in the paper. */
  changes: Array<{ claim: string; quote: string }>;
  betterAnswer: string;
}

export const feedbackSubject = (item: RebuttalItem) =>
  JSON.stringify([
    item.reviewerComment.trim(),
    item.authorComment.trim(),
    (item.revisedText ?? item.modificationMade ?? "").trim(),
  ]);

const systemPrompt = `You are an experienced editor. An author shows you a reviewer's comment and the answer they plan to send. Say how the reviewer will take it.

Answer with ONE JSON object and nothing else:
{"addressed": "yes" | "partly" | "no", "missing": ["..."], "confidence": "high" | "medium" | "low", "confidenceReason": "...", "tone": "...", "changes": [{"claim": "...", "quote": "..."}], "betterAnswer": "..."}

- Split the comment into its separate requests. "missing" lists each one the answer does not deal with, in plain words. A reasoned disagreement does deal with a request; ignoring it, or only thanking the reviewer, does not.
- "confidence" is how convincing the answer is: high when it gives evidence, a precise change or a place in the paper; low when it is vague, defensive or only promises. "confidenceReason" is one sentence.
- "tone" names a problem such as dismissive or defensive wording and quotes it. Leave it empty when the tone is fine.
- "changes" lists every change the answer says was made to the paper. "quote" is the passage of the paper that shows it, word for word, at most 40 words, or "" when the paper's text does not show it.
- "betterAnswer" is an improved answer in the same language, ready to send. Use only facts from the answer and the paper. Where a fact is missing, write [TODO: what is needed]. Never invent results, numbers or changes.
- ${untrusted}`;

const oneOf = <T extends string>(value: unknown, allowed: readonly T[], other: T): T =>
  allowed.includes(value as T) ? (value as T) : other;

export function readFeedback(
  reply: Record<string, unknown>,
  item: RebuttalItem,
  paper: string,
): RebuttalFeedback {
  const missing = (Array.isArray(reply.missing) ? reply.missing : [])
    .map((entry) => field(entry, 300))
    .filter(Boolean)
    .slice(0, 8);
  const addressed = oneOf(reply.addressed, ["yes", "partly", "no"], "partly");
  return {
    about: feedbackSubject(item),
    // Open points and "fully answered" cannot both be true.
    addressed: addressed === "yes" && missing.length ? "partly" : addressed,
    missing,
    confidence: oneOf(reply.confidence, ["high", "medium", "low"], "low"),
    confidenceReason: field(reply.confidenceReason, 400),
    tone: field(reply.tone, 400),
    changes: (Array.isArray(reply.changes) ? reply.changes : [])
      .slice(0, 8)
      .flatMap((entry: unknown) => {
        const { claim, quote } = (entry ?? {}) as Record<string, unknown>;
        const said = field(claim, 300);
        return said ? [{ claim: said, quote: realQuote(quote, paper) }] : [];
      }),
    betterAnswer:
      typeof reply.betterAnswer === "string"
        ? reply.betterAnswer.trim().slice(0, 6000)
        : "",
  };
}

export async function reviewAnswer(
  item: RebuttalItem,
  source: PaperSource | null,
  run: AgentRun,
  paperLimit: number,
): Promise<RebuttalFeedback> {
  const revised = (item.revisedText ?? item.modificationMade ?? "").trim();
  const paper = source ? viewPaper(source.text).prose.replace(/[ \t]+/g, " ") : "";
  const shown = relevantParts(
    paper,
    `${item.reviewerComment} ${item.authorComment} ${revised}`,
    paperLimit,
  );
  const reply = await askForJson(
    run,
    systemPrompt,
    `Reviewer's comment:\n<<<\n${item.reviewerComment.slice(0, 12_000)}\n>>>\n\nThe author's answer:\n<<<\n${item.authorComment.slice(0, 12_000)}\n>>>\n${
      revised ? `\nText changed for it:\n<<<\n${revised.slice(0, 6000)}\n>>>\n` : ""
    }\nThe paper as it is now${shown.length < paper.length ? " (the most relevant parts)" : ""}:\n<<<\n${shown || "(not available)"}\n>>>`,
  );
  return readFeedback(reply, item, `${paper}\n${revised}`);
}
