/*
 * The papers someone reviews for a conference or a journal, and what became of
 * them. Submissions are confidential: everything here stays on this computer,
 * and only the name of a conference is ever looked up.
 */
import { useSyncExternalStore } from "react";
import { pdfAnnotationStorageKey } from "../pdfResearch/annotations/AnnotationStore";
import {
  localPdfPath,
  researchDocumentId,
} from "../pdfResearch/domain/ResearchDocument";
import { pdfFacts } from "../library/pdfFacts";
import { dropPdf, keepPdf } from "./pdfStore";

export type Outcome = "waiting" | "accepted" | "absent";

export interface ReviewedPaper {
  /** Named after what is in the PDF, so its notes are found again. */
  id: string;
  title: string;
  fileName: string;
  /** "ICSE", or whatever the person wrote; "" when not said yet. */
  venue: string;
  year: number | null;
  addedAt: number;
  openedAt: number;
  outcome: Outcome;
  /** Who said so. What the person says is never changed by a list. */
  outcomeFrom: "you" | "list" | null;
  outcomeAt: number | null;
  /** The title it was accepted with, which can differ from the submitted one. */
  acceptedAs?: string;
}

export const reviewedPapersKey = "latexdo.reviewedPapers.v1";

let papers: readonly ReviewedPaper[] | null = null;
const listeners = new Set<() => void>();

const outcomes: readonly unknown[] = ["waiting", "accepted", "absent"];

function isPaper(value: unknown): value is ReviewedPaper {
  const paper = value as ReviewedPaper | null;
  return (
    typeof paper === "object" &&
    paper !== null &&
    typeof paper.id === "string" &&
    typeof paper.title === "string" &&
    typeof paper.venue === "string" &&
    (paper.year === null || typeof paper.year === "number") &&
    typeof paper.addedAt === "number" &&
    outcomes.includes(paper.outcome)
  );
}

export function getReviewedPapers(): readonly ReviewedPaper[] {
  if (papers) return papers;
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(reviewedPapersKey) ?? "[]");
    papers = Array.isArray(saved) ? saved.filter(isPaper) : [];
  } catch {
    papers = [];
  }
  return papers;
}

function change(next: readonly ReviewedPaper[]): void {
  // Saved first: what could not be saved must not look as if it were.
  localStorage.setItem(reviewedPapersKey, JSON.stringify(next));
  papers = next;
  for (const listener of listeners) listener();
}

export function useReviewedPapers(): readonly ReviewedPaper[] {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getReviewedPapers,
    getReviewedPapers,
  );
}

/** For tests: reads the storage again. */
export function forgetReviewedPapers(): void {
  papers = null;
}

export function changeReviewedPaper(
  id: string,
  part: Partial<Omit<ReviewedPaper, "id">>,
): void {
  change(
    getReviewedPapers().map((paper) =>
      paper.id === id ? { ...paper, ...part } : paper,
    ),
  );
}

/** Several papers at once, so that a list is taken in as one change. */
export function changeReviewedPapers(
  update: (paper: ReviewedPaper) => ReviewedPaper,
): void {
  change(getReviewedPapers().map(update));
}

/** The conference a first page names: "ICSE 2027", "ICSE '27", "FSE-26". */
export function venueOnPage(
  text: string,
  venueIds: readonly string[],
): { venue: string; year: number } | null {
  let first: { venue: string; year: number; at: number } | null = null;
  for (const venue of venueIds) {
    const pattern = new RegExp(
      `\\b${venue}\\b\\s*(?:[-–—,:]?\\s*|['’]\\s*)(20\\d\\d|\\d\\d)\\b`,
      "g",
    );
    const match = pattern.exec(text);
    if (match && (!first || match.index < first.at)) {
      const year = Number(match[1]);
      first = { venue, year: year < 100 ? 2000 + year : year, at: match.index };
    }
  }
  return first && { venue: first.venue, year: first.year };
}

/** Keeps a PDF among the reviews; the same PDF is not kept twice. */
export async function addReviewedPaper(
  file: File,
  venueIds: readonly string[] = [],
): Promise<ReviewedPaper> {
  const data = new Uint8Array(await file.arrayBuffer());
  if (!new TextDecoder("latin1").decode(data.subarray(0, 1024)).includes("%PDF-"))
    throw new Error(`${file.name} is not a PDF.`);
  const id = await localPdfPath(data);
  const now = Date.now();
  const known = getReviewedPapers().find((paper) => paper.id === id);
  if (known) {
    changeReviewedPaper(id, { openedAt: now });
    return known;
  }
  // A PDF that says nothing about itself can still be reviewed.
  const facts = await pdfFacts(data).catch(() => ({ titles: [], text: "" }));
  const venue = venueOnPage(facts.text, venueIds);
  await keepPdf(id, data);
  const paper: ReviewedPaper = {
    id,
    title: facts.titles[0] ?? file.name.replace(/\.pdf$/i, ""),
    fileName: file.name,
    venue: venue?.venue ?? "",
    year: venue?.year ?? null,
    addedAt: now,
    openedAt: now,
    outcome: "waiting",
    outcomeFrom: null,
    outcomeAt: null,
  };
  change([paper, ...getReviewedPapers()]);
  return paper;
}

/** The PDF, the notes and the reviews: nothing of the submission is left. */
export async function deleteReviewedPaper(id: string): Promise<void> {
  await dropPdf(id);
  const documentId = researchDocumentId(undefined, id);
  localStorage.removeItem(`latexdo.pdf-review.v1.${documentId}`);
  try {
    const store = JSON.parse(
      localStorage.getItem(pdfAnnotationStorageKey) ?? "null",
    ) as {
      annotations?: Record<string, unknown>;
    } | null;
    if (store?.annotations?.[documentId]) {
      delete store.annotations[documentId];
      localStorage.setItem(pdfAnnotationStorageKey, JSON.stringify(store));
    }
  } catch {
    /* Notes that cannot be read hold nothing to delete. */
  }
  change(getReviewedPapers().filter((paper) => paper.id !== id));
}
