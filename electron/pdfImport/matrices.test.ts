import { describe, expect, it } from "vitest";
import { analyzeStructure } from "./blocks.js";
import { joinTallDelimiters, type DelimiterPiece } from "./delimiters.js";
import { describeFont } from "./fonts.js";
import { layoutPages } from "./layout.js";
import { isSafeMath, reconstructMath } from "./math.js";
import type { Glyph } from "./model.js";
import {
  delimiterHeight,
  hangingBaselineShift,
  isDelimiterPiece,
  repairGlyphText,
} from "./symbols.js";
import { context, glyph, glyphs, page } from "./__tests__/fixtures.js";

const math = describeFont("m", "CMMI10", 0.001);
const extension = describeFont("e", "CMEX10", 0.001);
const palatino = describeFont("p", "NewPXEX", 0.001);

const letter = (text: string, x: number, y: number) =>
  glyph(text, x, y, { font: math });
const bracket = (text: string, x: number, tall: number) =>
  glyph(text, x, 100, { font: extension, tall });
const render = (items: Glyph[]) =>
  reconstructMath(items, context().math, { display: true }).latex;

/** Two rows of two entries, twelve points apart around the line. */
const cells = [
  letter("a", 60, 94),
  letter("b", 80, 94),
  letter("c", 60, 106),
  letter("d", 80, 106),
];

describe("matrices", () => {
  it.each([
    ["(", ")", "pmatrix"],
    ["[", "]", "bmatrix"],
    ["∣", "∣", "vmatrix"],
  ])("recovers the rows and columns between %s and %s", (open, close, name) => {
    const latex = render([bracket(open, 50, 24), ...cells, bracket(close, 90, 24)]);
    expect(latex).toBe(`\\begin{${name}}a & b \\\\ c & d\\end{${name}}`);
    expect(isSafeMath(latex)).toBe(true);
  });

  it("recovers a case distinction, which has no closing brace", () => {
    const latex = render([bracket("{", 50, 24), ...cells]);
    expect(latex).toBe("\\begin{cases}a & b \\\\ c & d\\end{cases}");
  });

  it("leaves brackets around a single row alone", () => {
    const latex = render([
      bracket("(", 50, 12),
      letter("a", 60, 100),
      letter("b", 66, 100),
      bracket(")", 74, 12),
    ]);
    expect(latex).not.toContain("matrix");
  });

  it("recovers the dots of a matrix with an unknown number of rows", () => {
    const dots = (x: number, y: number, dx: number, dy: number, text = ".") =>
      [0, 1, 2].map((step) => letter(text, x + step * dx, y + step * dy));
    const latex = render([
      bracket("(", 40, 48),
      letter("a", 50, 82),
      ...dots(70, 82, 4.4, 0, "·"),
      letter("b", 100, 82),
      ...dots(50, 96, 0, 4),
      ...dots(70, 97, 4.2, 3),
      ...dots(100, 96, 0, 4),
      letter("c", 50, 118),
      ...dots(70, 118, 4.4, 0),
      letter("d", 100, 118),
      bracket(")", 110, 48),
    ]);
    expect(latex).toBe(
      "\\begin{pmatrix}a & \\cdots & b \\\\ \\vdots & \\ddots & \\vdots \\\\ c & \\ldots & d\\end{pmatrix}",
    );
  });

  it("puts a small matrix in running text between its own brackets", () => {
    const small = cells.map((cell) => ({ ...cell, size: 7 }));
    const latex = render([
      glyph("x", 40, 100, { font: math }),
      bracket("(", 50, 18),
      ...small.map((cell) => ({ ...cell, y: cell.y < 100 ? 96 : 104 })),
      bracket(")", 90, 18),
    ]);
    expect(latex).toContain("matrix}a & b \\\\ c & d");
    expect(isSafeMath(latex)).toBe(true);
  });

  it("keeps the rows of a matrix together as one displayed formula", () => {
    const words = (text: string, y: number) => glyphs(text, 50, y);
    const items = [
      ...words("The text before the matrix fills the whole width of the page here", 60),
      bracket("(", 200, 24),
      ...cells.map((cell) => ({ ...cell, x: cell.x + 150 })),
      bracket(")", 240, 24),
      ...words(
        "The text after the matrix fills the whole width of the page again",
        140,
      ),
    ];
    const pages = [page(items)];
    const { layouts, stats } = layoutPages(pages);
    const { blocks } = analyzeStructure(pages, layouts, stats, context());
    expect(blocks.filter((block) => block.kind === "equation")).toMatchObject([
      { latex: "\\begin{pmatrix}a & b \\\\ c & d\\end{pmatrix}" },
    ]);
  });

  it("refuses a matrix with a broken entry", () => {
    expect(isSafeMath("\\begin{pmatrix}a & \\frac{b \\\\ c & d\\end{pmatrix}")).toBe(
      false,
    );
  });
});

describe("brackets drawn in pieces", () => {
  const piece = (code: number, y: number, font = extension): DelimiterPiece => ({
    code,
    x: 50,
    y,
    width: 8,
    size: 10,
    font,
    pageIndex: 0,
  });

  it.each([
    [[0x30, 0x40], "("],
    [[0x31, 0x41], ")"],
    [[0x32, 0x34], "["],
    [[0x33, 0x35], "]"],
    [[0x32, 0x36], "⌈"],
    [[0x34, 0x36], "⌊"],
    [[0x38, 0x3c, 0x3a], "{"],
  ])("become one bracket: %j", (codes, text) => {
    const heights: Record<number, number> = { 0x36: 6, 0x38: 9, 0x3a: 9 };
    let y = 100;
    const pieces = codes.map((code) => {
      const part = piece(code, y);
      y += heights[code] ?? 18;
      return part;
    });
    const joined = joinTallDelimiters([], pieces);
    expect(joined).toHaveLength(1);
    expect(joined[0].text).toBe(text);
    expect(joined[0].tall).toBeCloseTo(y - 100);
  });

  it.each([
    [[0x30, 0xad, 0x40], "("],
    [[0x31, 0x41], ")"],
    [[0x38, 0x3e, 0x3c], "{"],
    [[0xa9, 0xab], "("],
  ])("have other sizes in newtx and newpx: %j", (codes, text) => {
    const pieces = codes.map((code, index) => piece(code, 100 + index * 9, palatino));
    const joined = joinTallDelimiters([], pieces);
    expect(joined.map((item) => item.text)).toContain(text);
  });

  it.each([
    [0x00, 1.16],
    [0x10, 1.76],
    [0x12, 2.36],
    [0x20, 2.96],
    [0x68, 1.76],
  ])("knows the height of the single large bracket %i", (code, height) => {
    expect(delimiterHeight(extension, code)).toBe(height);
    expect(delimiterHeight(math, code)).toBeNull();
  });

  it("joins the strokes of a tall bar and keeps other glyphs", () => {
    const stroke = (y: number) => glyph("∣", 50, y, { font: extension });
    const other = letter("x", 60, 100);
    const joined = joinTallDelimiters(
      [stroke(94), stroke(100), stroke(106), other],
      [],
    );
    expect(joined).toHaveLength(2);
    expect(joined[1].tall).toBeCloseTo(18);
    const single = [stroke(100), other];
    expect(joinTallDelimiters(single, [])).toBe(single);
  });

  it("knows the pieces and operators that newpx adds", () => {
    expect(isDelimiterPiece(palatino, 0xa9)).toBe(true);
    expect(isDelimiterPiece(extension, 0xa9)).toBe(false);
    expect(repairGlyphText(palatino, 0xd5, "Õ")).toBe("∑");
    expect(repairGlyphText(palatino, 0xcd, "Í")).toBe("∑");
    expect(hangingBaselineShift(palatino, 0xd5)).toBeGreaterThan(
      hangingBaselineShift(palatino, 0xcd),
    );
  });
});
