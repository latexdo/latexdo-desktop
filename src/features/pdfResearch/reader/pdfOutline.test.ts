import type { PDFDocumentProxy } from "pdfjs-dist";
import { expect, it } from "vitest";
import { headingsOnPage, outlineOf } from "./pdfOutline";

const line = (str: string, y: number, size = 10) => ({
  str,
  transform: [size, 0, 0, size, 0, y],
});
const page = [
  line("Abstract", 700),
  line("1", 600, 14),
  line("A Better Method", 600, 14),
  line("2 Apples were bought and this is ordinary text of the paper", 500),
  line("The results are discussed below in much more ordinary text.", 480),
  { str: "References", transform: [0, 10, -10, 0, 5, 5] },
];
const pdf = (outline: unknown, pages = [page, page]) =>
  ({
    numPages: pages.length,
    getOutline: async () => outline,
    getDestination: async (name: string) => (name === "named" ? [{ num: 1 }] : null),
    getPageIndex: async () => 4,
    getPage: async (number: number) => ({
      getTextContent: async () => ({ items: pages[number - 1] }),
    }),
  }) as unknown as PDFDocumentProxy;

it("finds headings, not ordinary lines or stamps", () => {
  expect(headingsOnPage(page)).toEqual(["Abstract", "1 A Better Method"]);
  expect(headingsOnPage([])).toEqual([]);
});

it("prefers the bookmarks of the PDF", async () => {
  expect(
    await outlineOf(
      pdf([
        { title: "Named", dest: "named" },
        { title: "Numbered", dest: [2] },
        { title: "Gone", dest: "missing" },
        { title: "A web link", dest: null },
      ]),
    ),
  ).toEqual([
    { title: "Named", pageNumber: 5 },
    { title: "Numbered", pageNumber: 3 },
  ]);
});

it("reads the headings, each once, without bookmarks", async () => {
  expect(await outlineOf(pdf(null))).toEqual([
    { title: "Abstract", pageNumber: 1 },
    { title: "1 A Better Method", pageNumber: 1 },
  ]);
});
