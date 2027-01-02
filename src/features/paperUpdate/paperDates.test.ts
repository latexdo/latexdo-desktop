import { describe, expect, it } from "vitest";
import { applyPaperDates, findPaperDates, withDate } from "./paperDates";

const now = new Date(2026, 11, 26);

describe("withDate", () => {
  it.each([
    ["March 3, 2024", "December 26, 2026"],
    ["Mar 3, 2024", "Dec 26, 2026"],
    ["3 March 2024", "26 December 2026"],
    ["March 3rd, 2024", "December 26th, 2026"],
    ["2024-03-03", "2026-12-26"],
    ["March 2024", "December 2026"],
    ["2024", "2026"],
    ["1er janvier 2024", "26 décembre 2026"],
    ["3 de marzo de 2024", "26 de diciembre de 2026"],
    ["3. März 2024", "26. Dezember 2026"],
    ["MARCH 2024", "DECEMBER 2026"],
    ["Draft of May 9, 2024", "Draft of December 26, 2026"],
  ])("keeps the author's way of writing: %s", (before, after) => {
    expect(withDate(before, now)).toBe(after);
  });

  it("leaves alone what is not a date it knows", () => {
    for (const text of ["\\today", "", "Spring term", "03/04/2024", "Marching 3 2024"])
      expect(withDate(text, now)).toBeNull();
  });
});

describe("findPaperDates", () => {
  it("changes the paper's own dates, and never a fact or a comment", () => {
    const source = [
      "% \\date{March 1, 2020}",
      "\\date{March 3, 2024}",
      "Last updated: 3 March 2024.",
      "The experiment ran on March 3, 2024.",
      "\\url{x} (accessed 2024-03-03)",
    ].join("\n");
    const dates = findPaperDates(source, now);
    expect(dates.map(({ after }) => after)).toEqual([
      "December 26, 2026",
      "26 December 2026.",
    ]);
    expect(applyPaperDates(source, dates)).toBe(
      source
        .replace("\\date{March 3, 2024}", "\\date{December 26, 2026}")
        .replace("updated: 3 March 2024", "updated: 26 December 2026"),
    );
  });

  it("has nothing to do for \\today", () => {
    expect(findPaperDates("\\date{\\today}", now)).toEqual([]);
  });
});
