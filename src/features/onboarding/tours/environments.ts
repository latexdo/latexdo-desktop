import type { Environment } from "../../environments/environment";
import type { TourDefinition } from "../core/TourTypes";

type Stop = [target: string, title: string, body: string, fallback?: string];

const tour = (environment: Environment, stops: Stop[]): TourDefinition => ({
  id: `environment-${environment}`,
  version: 2,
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

/** Three things on the first visit to each; writing has its own. */
export const environmentTours: Record<Exclude<Environment, "write">, TourDefinition> = {
  library: tour("library", [
    ["library-add", "Add your papers", "Paste a link or a DOI, or choose your PDFs."],
    ["library-list", "Keep them in order", "Make a collection for each subject."],
    [
      "library-looks",
      "See the links",
      "Show your papers as a list, or as a graph.",
      "library-list",
    ],
  ]),
  review: tour("review", [
    ["review-add", "Add a paper", "Choose the PDF you were asked to review."],
    [
      "review-list",
      "See where you are",
      "Waiting, accepted or not accepted: find every review here.",
      "review-add",
    ],
    [
      "review-private",
      "It stays here",
      "Papers are kept on this computer. The AI reads one only when you ask.",
      "review-list",
    ],
  ]),
  tools: tour("tools", [
    [
      "tools-list",
      "Pick a tool",
      "For the drawings, tables and symbols of your paper.",
    ],
    ["tools-page", "Make it here", "Draw it or fill it in. LatexDo writes the LaTeX."],
    [
      "tools-insert",
      "Add it to your paper",
      "Plus puts it in your text.",
      "tools-page",
    ],
  ]),
  statistics: tour("statistics", [
    ["statistics-today", "Your day", "Your time and your words, counted as you write."],
    ["statistics-days", "Look back", "See how your week or your month went."],
    ["statistics-papers", "Your papers", "Add your ORCID iD to see them here."],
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
      "Type @ and choose Deep research: it reads many papers and writes you a report.",
      "ai-composer",
    ],
    [
      "ai-chats",
      "One chat for each subject",
      "Start a new one here, and come back to any.",
    ],
  ]),
};
