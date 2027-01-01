import type { Environment } from "../../environments/environment";
import type { TourDefinition, TourStep } from "../core/TourTypes";

/** A closer look, offered once there is something of one's own to look at. */
export interface DetailTour extends TourDefinition {
  environment: Environment;
}

type Stop = Pick<TourStep, "targetId" | "title" | "body"> & Partial<TourStep>;

const detail = (
  environment: Environment,
  id: string,
  title: string,
  intro: string,
  stops: Stop[],
): DetailTour => ({
  environment,
  id: `detail-${id}`,
  version: 1,
  title,
  intro,
  steps: stops.map((stop) => ({
    id: stop.targetId,
    featureId: stop.targetId,
    mode: "explain",
    ...stop,
  })),
});

const side = (tab: string, title: string, body: string): Stop => ({
  id: `review-${tab}`,
  targetId: "review-side",
  fallbackTargetId: "review-pages",
  opens: ["review-side-button", `review-tab-${tab}`],
  title,
  body,
});

/** By the `data-detail-tour` of the part of the window that they explain. */
export const detailTours: Record<string, DetailTour> = {
  "write-pdf": detail(
    "write",
    "write-pdf",
    "Your PDF is ready",
    "See what you can do with it?",
    [
      {
        id: "pdf-navigation",
        featureId: "synctex",
        targetId: "pdf-preview",
        title: "Find your place",
        body: "Click a word in the PDF to jump to it in your text.",
        mode: "user-action",
        expectedEvent: "synctex:navigated",
      },
      {
        targetId: "pdf-listen",
        title: "Hear it",
        body: "Listen to your paper. Mistakes are easier to hear.",
      },
      {
        targetId: "pdf-compare",
        title: "See what changed",
        body: "Compare two versions of the PDF.",
      },
      {
        id: "ask-ai",
        featureId: "ask-ai-selection",
        targetId: "ai-sidebar",
        fallbackTargetId: "editor",
        title: "Ask for help",
        body: "Select a sentence in your text, then ask about it here.",
        mode: "user-action",
        expectedEvent: "ai:selection-attached",
      },
      {
        targetId: "paper-menu",
        title: "Write together",
        body: "Click the name of your paper to share it with others.",
      },
    ],
  ),
  "review-paper": detail(
    "review",
    "review-paper",
    "Your paper is open",
    "See how to review it, step by step?",
    [
      {
        targetId: "review-pages",
        title: "Mark what you see",
        body: "Select any text to highlight it, write a note or ask the AI.",
      },
      {
        targetId: "review-view",
        title: "Read your way",
        body: "Change the size and the colors, or read in full screen.",
      },
      side("notes", "Your notes", "All you marked. Click one to go back to its place."),
      side("ask", "Ask the paper", "The AI answers from the PDF, with the page."),
      side("extra", "Check it", "See if it is already online, and look at its code."),
      side(
        "review",
        "Write your review",
        "Fill in your form, or turn your notes into the review.",
      ),
    ],
  ),
  "library-items": detail(
    "library",
    "library-items",
    "Your library has begun",
    "See what you can do with your papers?",
    [
      {
        targetId: "library-items",
        title: "Open a paper",
        body: "Click one for its details. Double-click to read its PDF.",
      },
      {
        targetId: "library-search",
        title: "Find anything",
        body: "Search titles, authors, tags and your notes.",
      },
      {
        targetId: "library-looks",
        title: "See the links",
        body: "The graph shows how your papers are connected.",
      },
      {
        targetId: "library-ask",
        title: "Let the AI help",
        body: "It finds papers, adds them and sorts them for you.",
      },
    ],
  ),
  "library-reader": detail(
    "library",
    "library-reader",
    "Time to read",
    "See what the reader can do?",
    [
      {
        targetId: "reader-pages",
        title: "Mark what matters",
        body: "Select any text to highlight it or to comment on it.",
      },
      {
        targetId: "reader-progress",
        title: "Pick up where you left",
        body: "LatexDo keeps your page and how much you have read.",
      },
      {
        targetId: "reader-comments",
        title: "Your comments",
        body: "Show them beside the paper, all in one list.",
      },
    ],
  ),
  "tools-drawing": detail(
    "tools",
    "tools-drawing",
    "Your first drawing",
    "See what else you can do with it?",
    [
      {
        targetId: "drawing-shapes",
        title: "More shapes",
        body: "Pick one, then drag on the page. The last button has more.",
      },
      {
        targetId: "drawing-page",
        title: "Move things",
        body: "Drag a shape to move it. Right-click to put it in front or behind.",
      },
      {
        targetId: "drawing-color",
        title: "Colors and lines",
        body: "Choose the line, the filling and the thickness here.",
      },
      {
        targetId: "drawing-run",
        title: "See the real thing",
        body: "Play shows your drawing as LaTeX makes it.",
      },
      {
        targetId: "tools-insert",
        title: "Add it to your paper",
        body: "Plus puts the drawing in your text.",
      },
    ],
  ),
  "tools-table": detail(
    "tools",
    "tools-table",
    "Your first table",
    "See what else you can do with it?",
    [
      {
        targetId: "table-cells",
        title: "Fill it in fast",
        body: "Paste cells from Excel, Sheets or a CSV file.",
      },
      {
        targetId: "table-bar",
        title: "Shape it",
        body: "Merge cells, make them bold, or sort the rows.",
      },
      {
        targetId: "table-look",
        title: "Choose the look",
        body: "The lines, the size, a caption and more.",
      },
      {
        targetId: "tools-insert",
        title: "Add it to your paper",
        body: "Insert puts the table in your text.",
      },
    ],
  ),
  "ai-chat": detail(
    "ai",
    "ai-chat",
    "You asked your first question",
    "See how to get more from the AI?",
    [
      {
        targetId: "ai-places",
        title: "Choose where it looks",
        body: "Turn the places it searches on or off.",
      },
      {
        targetId: "ai-attach",
        title: "Show it a file",
        body: "Plus adds a file of your paper to the question.",
      },
      {
        targetId: "ai-voice",
        title: "Just say it",
        body: "Press the microphone and speak.",
      },
      {
        targetId: "ai-clear",
        title: "Start fresh",
        body: "Clear empties this chat.",
      },
    ],
  ),
};
