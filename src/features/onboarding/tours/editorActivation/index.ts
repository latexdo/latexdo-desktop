import type { TourDefinition } from "../../core/TourTypes";

// Keep this tour short: one thing at a time, in one sentence.
export const editorActivationTour: TourDefinition = {
  id: "editor-activation",
  version: 2,
  title: "Take a quick look",
  intro: "Four things to know, shown in your own paper.",
  steps: [
    {
      id: "editor",
      featureId: "editor",
      targetId: "editor",
      title: "Write here",
      body: "This is the text of your paper.",
      mode: "explain",
    },
    {
      id: "compile",
      featureId: "compile",
      targetId: "compile",
      fallbackTargetId: "editor",
      title: "Make the PDF",
      body: "One click turns your text into pages.",
      mode: "user-action",
      expectedEvent: "compile:succeeded",
    },
    {
      id: "pdf-navigation",
      featureId: "synctex",
      targetId: "pdf-source-nav",
      fallbackTargetId: "pdf-preview",
      title: "Find your place",
      body: "These arrows jump between a page and its text.",
      mode: "user-action",
      expectedEvent: "synctex:navigated",
    },
    {
      id: "ask-ai",
      featureId: "ask-ai-selection",
      targetId: "ai-sidebar",
      fallbackTargetId: "editor",
      title: "Ask for help",
      body: "Select a sentence in your paper, then ask about it here.",
      mode: "user-action",
      expectedEvent: "ai:selection-attached",
    },
  ],
};
