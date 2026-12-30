/* Reads the whole paper, then writes the review: every step of the work. */
import type { AgentRun } from "../../paperAgents/agentTools";
import {
  chosenFindings,
  partsOf,
  readFindings,
  readingMessages,
  readReview,
  shallowness,
  withoutReferences,
  writingMessages,
  type Finding,
  type WrittenReview,
} from "./deepReview";
import type { ReviewerNote } from "./mergeNotes";
import type { FormSection } from "./reviewTemplate";

export interface DeepReview extends WrittenReview {
  /** Pages that were read, of those with text before the references. */
  read: number;
  pages: number;
  /** Still on the surface after several tries. */
  shallow: boolean;
}

/** Null when it was stopped. */
export async function writeReview({
  run,
  title,
  pages,
  sections,
  notes,
  previous,
  limit,
  onStep,
}: {
  run: AgentRun;
  title: string;
  pages: readonly string[];
  sections: readonly FormSection[];
  notes: readonly ReviewerNote[];
  previous?: string;
  /** How much text the model takes in one question. */
  limit: number;
  /** What is done now, and how much of all of it is behind: 0 to 1. */
  onStep: (text: string, done: number) => void;
}): Promise<DeepReview | null> {
  if (!pages.join("").trim())
    throw new Error("This PDF has no text to read. It may be a scan.");
  const body = withoutReferences(pages);
  // Small parts, also for a model that could take all at once: it reads closer.
  const parts = partsOf(body, Math.min(16_000, Math.round(limit * 0.75)));
  const findings: Finding[] = [];
  const read = new Set<number>();
  const all = new Set<number>();
  for (const [index, part] of parts.entries()) {
    const where = part.to > part.from ? `pages ${part.from}–${part.to}` : part.from;
    onStep(
      part.to > part.from ? `Reading ${where}` : `Reading page ${where}`,
      index / (parts.length + 1),
    );
    const messages = readingMessages(title, part, findings);
    let found: Finding[] | null = null;
    // Nothing usable, or no quote that is really there: once more.
    for (let turn = 0; turn < 2 && !found?.length; turn += 1) {
      found = readFindings(await run.ask(messages), pages) ?? found;
      if (run.isStopped()) return null;
    }
    for (let page = part.from; page <= part.to; page += 1) {
      if (!body[page - 1]?.trim()) continue;
      all.add(page);
      if (found) read.add(page);
    }
    findings.push(...(found ?? []));
  }
  if (!findings.length)
    throw new Error("The AI could not read this paper well enough. Try another model.");

  onStep("Writing your review", parts.length / (parts.length + 1));
  const chosen = chosenFindings(findings, Math.min(40_000, limit * 0.6));
  let best: WrittenReview | null = null;
  let complaint = "";
  for (let turn = 0; turn < 3; turn += 1) {
    const answer = await run.ask(
      writingMessages({
        title,
        sections,
        findings: chosen,
        notes,
        previous,
        complaint,
      }),
    );
    if (run.isStopped()) return null;
    const review = readReview(answer, chosen, sections);
    if (review && review.points.length >= (best?.points.length ?? 0)) best = review;
    complaint = review
      ? shallowness(review, chosen, sections)
      : "it was not the JSON that was asked for.";
    if (review && !complaint) {
      best = review;
      break;
    }
  }
  if (!best?.points.length)
    throw new Error("The AI gave no usable review. Try again, or try another model.");
  return {
    ...best,
    read: read.size,
    pages: all.size,
    shallow: Boolean(shallowness(best, chosen, sections)),
  };
}
