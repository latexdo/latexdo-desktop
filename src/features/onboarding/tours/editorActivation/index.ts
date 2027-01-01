import type { TourDefinition } from "../../core/TourTypes";

// Three things and no more: the rest comes when there is a PDF (see details.ts).
export const editorActivationTour: TourDefinition = {
  id: "editor-activation",
  version: 4,
  title: "Take a quick look",
  intro: "Three things to know, in your own paper.",
  steps: [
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
      id: "environments",
      featureId: "environments",
      targetId: "environments",
      title: "There is more",
      body: "Read, review, draw, or see your progress. Try one: it shows you around too.",
      mode: "user-action",
      expectedEvent: "environment:opened",
    },
    {
      id: "profile",
      featureId: "profile",
      targetId: "profile",
      title: "This is you",
      body: "Your profile, theme and settings. To see this again, choose Show Me Around here.",
      mode: "explain",
    },
  ],
};
