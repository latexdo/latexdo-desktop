import { beforeEach, expect, it } from "vitest";
import { loadPdfReviews, savePdfReviews } from "./pdfPaperReview";

beforeEach(() => window.localStorage.clear());

const at = Date.UTC(2026, 11, 25, 12);

it("keeps the reviews of a paper, and survives damaged storage", () => {
  savePdfReviews("p", [{ text: "ok", at, paper: "m" }]);
  expect(loadPdfReviews("p")).toHaveLength(1);
  expect(loadPdfReviews("other")).toEqual([]);
  window.localStorage.setItem("latexdo.pdf-review.v1.p", '{"a":1}');
  expect(loadPdfReviews("p")).toEqual([]);
  window.localStorage.setItem("latexdo.pdf-review.v1.p", "not json");
  expect(loadPdfReviews("p")).toEqual([]);
});
