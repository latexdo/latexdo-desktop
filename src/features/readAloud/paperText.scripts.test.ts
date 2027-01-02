import { describe, expect, it } from "vitest";
import { paperSentences, type PaperTextItem } from "./paperText";

/** Pieces of one typeset line: text, x, height above the line, and size. */
type Piece = [text: string, x: number, rise?: number, size?: number, eol?: boolean];

function read(pieces: Piece[], extra: PaperTextItem[] = []) {
  const items: PaperTextItem[] = pieces.map(([str, x, rise = 0, size = 10, eol]) => ({
    str,
    transform: [size, 0, 0, size, x, 700 + rise],
    width: str.length * size * 0.5,
    height: size,
    hasEOL: eol ?? false,
  }));
  items[items.length - 1].hasEOL = true;
  // Body text, so that ten points is the size of the paper.
  const body = Array.from({ length: 6 }, (_, i) => ({
    str: "This is ordinary body text that fills the page of the paper here.",
    transform: [10, 0, 0, 10, 72, 500 - i * 12],
    width: 325,
    height: 10,
    hasEOL: true,
  }));
  return paperSentences([
    { pageNumber: 1, viewBox: [0, 0, 612, 792], items: [...items, ...extra, ...body] },
  ])
    .map((sentence) => sentence.spoken)
    .join(" ");
}

describe("small raised and lowered pieces of a line", () => {
  it("does not read the number of a footnote", () => {
    const spoken = read([
      ["We use transformers", 72],
      ["3", 167, 4, 7],
      [" in every test.", 171],
    ]);
    expect(spoken).toContain("We use transformers in every test.");
  });

  it("keeps the ending of an ordinal", () => {
    const spoken = read([
      ["It was the 20", 72],
      ["th", 137, 4, 7],
      [" century of science.", 145],
    ]);
    expect(spoken).toMatch(/20\s?th century|twentieth century/);
  });

  it("reads a power as a power, not as a bigger number", () => {
    const spoken = read([
      ["The area grows with x", 72],
      ["2", 177, 4, 7],
      [" in this model.", 181],
    ]);
    expect(spoken).not.toContain("x2");
    expect(spoken).toMatch(/x squared|x to the/);
  });

  it("reads an inline fraction with its line between the two halves", () => {
    const spoken = read([
      ["The value is ", 72],
      ["1", 138, 4, 7],
      ["2", 138, -4, 7],
      [" of the total.", 143],
    ]);
    expect(spoken).toMatch(/1 over 2|one half/);
    expect(spoken).toContain("of the total.");
  });

  it("skips the stamp that runs up the side of the page", () => {
    const spoken = read(
      [["We study the problem in detail.", 72]],
      [
        {
          str: "arXiv:1706.03762v7 [cs.CL] 2 Aug 2023",
          transform: [0, 20, -20, 0, 30, 200],
          width: 300,
          height: 20,
          hasEOL: true,
        },
      ],
    );
    expect(spoken).toContain("We study the problem in detail.");
    expect(spoken).not.toContain("arXiv");
  });
});
