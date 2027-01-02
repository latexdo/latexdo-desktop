import { describe, expect, it } from "vitest";
import { editorActivationTour } from "./index";

describe("editorActivationTour", () => {
  it("says three things and no more", () => {
    expect(editorActivationTour.steps.length).toBe(3);
    expect(editorActivationTour.steps.map((step) => step.id)).toEqual([
      "compile",
      "environments",
      "profile",
    ]);
  });
});
