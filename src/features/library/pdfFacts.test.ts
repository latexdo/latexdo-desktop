import { describe, expect, it, vi } from "vitest";
import { factsFromPieces, pdfFacts } from "./pdfFacts";

const piece = (str: string, size = 10, hasEOL = false, angle = 0) => ({
  str,
  hasEOL,
  transform: [size, angle, -angle, size, 0, 0],
});

describe("what a PDF says about itself", () => {
  it("takes the largest words as the title, over several lines", () => {
    const { titles, text } = factsFromPieces([
      piece("Journal of Graphs 12", 8, true),
      piece("Learning graphs from recur-", 18, true),
      piece("sive", 18),
      piece(" ", 18),
      piece("trees", 18, true),
      piece("Ada Doe", 12, true),
      piece("We learn graphs. doi:10.1234/x", 10),
    ]);
    expect(titles[0]).toBe("Learning graphs from recursive trees");
    expect(text).toContain("recursive trees");
    expect(text).toContain("10.1234/x");
  });

  it("puts the margin stamp first, and never takes it for the title", () => {
    const { titles, text } = factsFromPieces([
      piece("arXiv:2401.00001v1 [cs.LG]", 20, true, 20),
      piece("A title that is long enough", 16, true),
    ]);
    expect(text.trimStart()).toMatch(/^arXiv:2401\.00001v1/);
    expect(titles).toEqual(["A title that is long enough"]);
  });

  it("believes the file's own title unless a program made it up", () => {
    const body = [piece("Printed title of the paper", 16)];
    expect(factsFromPieces(body, "The stored title of it").titles[0]).toBe(
      "The stored title of it",
    );
    for (const made of [
      "Microsoft Word - draft_final.docx",
      "untitled document",
      "camera-ready.dvi",
      "x",
    ])
      expect(factsFromPieces(body, made).titles).toEqual([
        "Printed title of the paper",
      ]);
    expect(factsFromPieces([]).titles).toEqual([]);
  });
});

describe("pdfFacts", () => {
  it("knows nothing of a locked PDF, and still reports a damaged one", async () => {
    const failure = (name: string) => Object.assign(new Error(name), { name });
    const getDocument = vi.fn();
    vi.doMock("pdfjs-dist", () => ({ GlobalWorkerOptions: {}, getDocument }));
    vi.doMock("pdfjs-dist/build/pdf.worker.min.mjs?url", () => ({ default: "worker" }));
    const load = (name: string) => {
      getDocument.mockImplementationOnce(() => ({
        promise: Promise.reject(failure(name)),
      }));
      return pdfFacts(new Uint8Array([1]));
    };
    await expect(load("PasswordException")).resolves.toEqual({ titles: [], text: "" });
    await expect(load("InvalidPDFException")).rejects.toThrow("InvalidPDF");
  });
});
