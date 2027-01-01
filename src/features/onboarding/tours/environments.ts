import type { Environment } from "../../environments/environment";
import type { TourDefinition } from "../core/TourTypes";

type Stop = [target: string, title: string, body: string, fallback?: string];

const tour = (environment: Environment, stops: Stop[]): TourDefinition => ({
  id: `environment-${environment}`,
  version: 1,
  steps: stops.map(([targetId, title, body, fallbackTargetId]) => ({
    id: targetId,
    featureId: targetId,
    targetId,
    fallbackTargetId,
    title,
    body,
    mode: "explain",
  })),
});

/** What to know on the first visit to each; writing has the long tour. */
export const environmentTours: Record<Exclude<Environment, "write">, TourDefinition> = {
  library: tour("library", [
    ["library-add", "Add your papers", "Paste a link or a DOI, or choose your PDFs."],
    ["library-list", "Keep them in order", "Make a collection for each subject."],
  ]),
  review: tour("review", [
    ["review-add", "Add a paper", "Choose the PDF you were asked to review."],
    [
      "review-list",
      "See where you are",
      "Waiting, accepted or not accepted: find every review here.",
      "review-add",
    ],
  ]),
  tools: tour("tools", [
    [
      "tools-list",
      "Pick a tool",
      "For the drawings, tables and symbols of your paper.",
    ],
    ["tools-page", "Make it here", "Draw it or fill it in. LatexDo writes the LaTeX."],
  ]),
  statistics: tour("statistics", [
    ["statistics-today", "Your day", "Your time and your words, counted as you write."],
    ["statistics-days", "Look back", "See how your week or your month went."],
  ]),
  ai: tour("ai", [
    [
      "ai-composer",
      "Ask a question",
      "It can search research papers before it answers.",
    ],
    [
      "ai-research",
      "Go deeper",
      "The telescope reads many papers and writes you a report.",
      "ai-composer",
    ],
    [
      "ai-chats",
      "One chat for each subject",
      "Start a new one here, and come back to any.",
    ],
  ]),
};
