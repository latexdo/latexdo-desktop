import { beforeEach, expect, it, vi } from "vitest";
import type { Item } from "../../../electron/library/types";
import {
  lookupCrossrefByDoi,
  lookupOpenAlexByDoi,
  searchOpenAlexByTitle,
} from "../scholarly/scholarlyClient";
import { libraryItemFor, readCitedSource } from "./citedSource";
import { readPdfText } from "./pdfText";

vi.mock("./pdfText", () => ({ readPdfText: vi.fn() }));
vi.mock("../scholarly/scholarlyClient", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../scholarly/scholarlyClient")>()),
  lookupOpenAlexByDoi: vi.fn(),
  lookupCrossrefByDoi: vi.fn(),
  searchOpenAlexByTitle: vi.fn(),
}));

const title = "A Careful Study of Batching in Databases";
const abstract = "We study batching in databases and measure its effect. ".repeat(3);
const entry = { key: "a", type: "article", title, sourceFile: "x.bib" };
const item = (changes: object) =>
  ({ id: "i", title, attachments: [], ...changes }) as unknown as Item;
const record = (changes: object) => ({
  provider: "OpenAlex" as const,
  title,
  authors: [],
  year: 2020,
  ...changes,
});
const readPdf = vi.fn(async () => new Uint8Array([1]));
const fetchPaperText = vi.fn();
const pdf = (text: string) => ({
  pages: [text],
  info: {},
  size: { width: 210, height: 297 },
});

beforeEach(() => {
  vi.resetAllMocks();
  readPdf.mockResolvedValue(new Uint8Array([1]));
  fetchPaperText.mockResolvedValue(null);
  vi.mocked(lookupOpenAlexByDoi).mockResolvedValue([]);
  vi.mocked(lookupCrossrefByDoi).mockResolvedValue([]);
  vi.mocked(searchOpenAlexByTitle).mockResolvedValue([]);
  window.latexdo = {
    library: { readPdf },
    fetchPaperText,
  } as unknown as typeof window.latexdo;
});

it("finds the cited paper in the library by DOI or title, not in its trash", () => {
  const byDoi = item({ title: "Other", doi: "10.1000/ABC" });
  expect(
    libraryItemFor({ ...entry, doi: "https://doi.org/10.1000/abc" }, [byDoi]),
  ).toBe(byDoi);
  const byTitle = item({});
  expect(libraryItemFor(entry, [byTitle])).toBe(byTitle);
  expect(libraryItemFor(entry, [item({ deleted: true })])).toBeUndefined();
  expect(
    libraryItemFor({ ...entry, title: "Batching" }, [item({ title: "Batching" })]),
  ).toBeUndefined();
});

it("reads the person's own PDF before anything on the web", async () => {
  vi.mocked(readPdfText).mockResolvedValue(pdf("word ".repeat(500)));
  const source = await readCitedSource(entry, [
    item({
      attachments: [
        { id: "l", kind: "link", url: "https://a.org/a.pdf" },
        { id: "s", kind: "stored" },
      ],
    }),
  ]);
  expect(source).toMatchObject({ coverage: "full", origin: "the PDF in your library" });
  expect(readPdf).toHaveBeenCalledExactlyOnceWith("i", "s");
  expect(fetchPaperText).not.toHaveBeenCalled();
});

it("goes on to open copies when the library's PDFs are lost or scans", async () => {
  readPdf.mockRejectedValueOnce(new Error("moved"));
  vi.mocked(readPdfText).mockResolvedValue(pdf("scan"));
  vi.mocked(lookupOpenAlexByDoi).mockResolvedValue([
    record({ pdfUrl: "https://open.org/a.pdf" }),
    record({ title: "Cats and Dogs", pdfUrl: "https://wrong.org/b.pdf" }),
  ]);
  vi.mocked(lookupCrossrefByDoi).mockRejectedValue(new Error("offline"));
  const text = `${title}\n\nFull text.`;
  fetchPaperText.mockResolvedValue({ url: "https://www.arxiv.org/pdf/1", text });
  const source = await readCitedSource(
    { ...entry, doi: "10.1000/abc", eprint: "1706.03762" },
    [
      item({
        attachments: [
          { id: "f", kind: "file" },
          { id: "s", kind: "stored" },
          { id: "l", kind: "link", url: "https://mine.org/a.pdf" },
        ],
      }),
    ],
  );
  expect(source).toEqual({ coverage: "full", text, origin: "arxiv.org" });
  // A record with another title is another paper, whatever its DOI says.
  expect(fetchPaperText).toHaveBeenCalledWith([
    "https://arxiv.org/pdf/1706.03762",
    "https://open.org/a.pdf",
    "https://mine.org/a.pdf",
  ]);
  expect(searchOpenAlexByTitle).not.toHaveBeenCalled();
});

it("does not take another paper's text, and falls back to the abstract", async () => {
  vi.mocked(searchOpenAlexByTitle).mockResolvedValue([
    record({ abstract, pdfUrl: "https://open.org/a.pdf" }),
  ]);
  fetchPaperText.mockResolvedValue({
    url: "https://open.org/a.pdf",
    text: "Cats and Dogs. A different paper.",
  });
  expect(await readCitedSource(entry, [])).toEqual({
    coverage: "abstract",
    text: abstract,
    origin: "its abstract",
  });
});

it("says when nothing could be read", async () => {
  vi.mocked(searchOpenAlexByTitle).mockRejectedValue(new Error("offline"));
  fetchPaperText.mockRejectedValue(new Error("offline"));
  expect(
    await readCitedSource({ ...entry, eprint: "1706.03762", abstract: "Short." }, []),
  ).toEqual({ coverage: "none", text: "", origin: "" });
});
