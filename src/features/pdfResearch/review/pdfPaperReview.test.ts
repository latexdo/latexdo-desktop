import { beforeEach, expect, it } from "vitest";
import {
  buildPdfReviewMessages,
  loadPdfReviews,
  pagesText,
  savePdfReviews,
} from "./pdfPaperReview";

beforeEach(() => window.localStorage.clear());

const at = Date.UTC(2026, 11, 25, 12);
const base = {
  title: "A Paper",
  pages: ["We study X.", "We find Y."],
  annotations: [],
  previous: null,
  limit: 1000,
  now: at,
};

it("reviews a paper from its pages and today's date", () => {
  const [system, user] = buildPdfReviewMessages(base);
  expect(system!.content).toContain("Today is December 25, 2026");
  expect(user!.content).toContain("[Page 2]\nWe find Y.");
  expect(user!.content).not.toContain("What changed");
});

it("updates an earlier review instead of starting again", () => {
  const user = buildPdfReviewMessages({
    ...base,
    previous: { text: "Issue: no baseline", at: at - 9 * 86_400_000, paper: "x" },
  })[1]!.content;
  expect(user).toContain("from December 16, 2026");
  expect(user).toContain("Issue: no baseline");
  expect(user).toMatch(/Solved, Partly solved or Still open/);
});

it("shortens every page evenly, and says so to the model", () => {
  const pages = ["a".repeat(2000), "b".repeat(2000)];
  const text = pagesText(pages, 1000);
  expect(text).toContain(`${"b".repeat(500)} […]`);
  expect(buildPdfReviewMessages({ ...base, pages })[0]!.content).toContain("shortened");
  expect(pagesText(["short"], 1000)).toBe("[Page 1]\nshort");
});

it("keeps the reviews of a paper, and survives damaged storage", () => {
  savePdfReviews("p", [{ text: "ok", at, paper: "m" }]);
  expect(loadPdfReviews("p")).toHaveLength(1);
  expect(loadPdfReviews("other")).toEqual([]);
  window.localStorage.setItem("latexdo.pdf-review.v1.p", '{"a":1}');
  expect(loadPdfReviews("p")).toEqual([]);
  window.localStorage.setItem("latexdo.pdf-review.v1.p", "not json");
  expect(loadPdfReviews("p")).toEqual([]);
});
