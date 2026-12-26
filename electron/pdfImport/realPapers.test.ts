import { describe, expect, it } from "vitest";
import { analyzeStructure } from "./blocks.js";
import { describeFont } from "./fonts.js";
import { findGutters, layoutPages, lineText } from "./layout.js";
import { isSafeMath, reconstructMath } from "./math.js";
import type { Glyph, RuleSegment } from "./model.js";
import { renderDocument } from "./render.js";
import { hangingBaselineShift, plainMathLetter, repairGlyphText } from "./symbols.js";
import { context, glyph, glyphs, page } from "./__tests__/fixtures.js";

const math = describeFont("m", "CMMI10", 0.001);
const extension = describeFont("e", "CMEX10", 0.001);
const bold = describeFont("b", "CMBX12", 0.001);

const rule = (x1: number, x2: number, y: number): RuleSegment => ({
  x1,
  x2,
  y1: y,
  y2: y,
  thickness: 0.5,
  pageIndex: 0,
  horizontal: true,
  vertical: false,
});

function render(items: Glyph[], rules: RuleSegment[] = [], display = false): string {
  const math = { ...context().math, rules };
  return reconstructMath(items, math, { display }).latex;
}

function analyze(items: Glyph[]) {
  const pages = [page(items)];
  const { layouts, stats } = layoutPages(pages);
  const inline = context();
  const structure = analyzeStructure(pages, layouts, stats, inline);
  return { layouts, stats, structure };
}

describe("papers set in two columns", () => {
  const left = "words that fill the whole left column";
  const right = "other words that fill the right side";

  it("keeps the columns apart when both use the same baselines", () => {
    const items = Array.from({ length: 20 }, (_, row) => [
      ...glyphs(left, 50, 100 + row * 12),
      // Ten points between the columns, as in LaTeX's own two column papers.
      ...glyphs(right, 50 + left.length * 5 + 10, 100 + row * 12),
    ]).flat();
    const { layouts } = layoutPages([page(items, { width: 480 })]);
    const text = layouts[0].lines.map(lineText);
    expect(text).toHaveLength(40);
    expect(text.slice(0, 20).every((line) => line === left)).toBe(true);
    expect(text.slice(20).every((line) => line === right)).toBe(true);
  });

  it("leaves a title that runs across both columns whole", () => {
    const title = "A title that runs across both of the columns of the page here";
    const items = [
      ...glyphs(title, 60, 60),
      ...Array.from({ length: 20 }, (_, row) => [
        ...glyphs(left, 50, 100 + row * 12),
        ...glyphs(right, 245, 100 + row * 12),
      ]).flat(),
    ];
    const { layouts } = layoutPages([page(items, { width: 480 })]);
    expect(lineText(layouts[0].lines[0])).toBe(title);
  });

  it("does not take the cells of a table for columns", () => {
    const items = Array.from({ length: 20 }, (_, row) => [
      ...glyphs("Method name", 50, 100 + row * 12),
      ...glyphs("0.123", 300, 100 + row * 12),
    ]).flat();
    expect(findGutters(page(items), 10)).toEqual([]);
  });
});

describe("symbols that TeX hangs below their position", () => {
  it("moves sums, integrals and tall brackets onto the baseline", () => {
    expect(hangingBaselineShift(extension, 0x58)).toBeCloseTo(0.95);
    expect(hangingBaselineShift(extension, 0x5a)).toBeCloseTo(1.36);
    expect(hangingBaselineShift(extension, 0x00)).toBeCloseTo(0.83);
    expect(
      hangingBaselineShift(describeFont("s", "CMSY10", 0.001), 0x70),
    ).toBeGreaterThan(0.5);
    expect(hangingBaselineShift(math, 0x58)).toBe(0);
  });

  it.each([
    [0x22, "["],
    [0x28, "{"],
    [0x2e, "/"],
    [0x44, "⟨"],
    [0x48, "∮"],
    [0x4c, "⨁"],
    [0x4e, "⨂"],
  ])("reads slot %i of the large symbol font", (code, text) => {
    expect(repairGlyphText(extension, code, "")).toBe(text);
  });

  it("reads styled Unicode letters as ordinary letters", () => {
    expect(plainMathLetter("𝑥")).toEqual({ letter: "x", alphabet: null, italic: true });
    expect(render([glyph("𝐀"), glyph("𝑥", 55)])).toBe("\\mathbf{A}x");
    expect(plainMathLetter("x")).toBeNull();
  });
});

describe("formulas that must compile", () => {
  it("attaches a limit that starts left of its sum", () => {
    const small = { font: math, size: 7, width: 4 };
    const latex = render([
      glyph("=", 40, 100, { font: math }),
      glyph("∑", 52, 100, { font: extension, width: 10 }),
      glyph("i", 50, 113, small),
      glyph("=", 54, 113, small),
      glyph("1", 58, 113, small),
      glyph("n", 55, 88, small),
      glyph("x", 63, 100, { font: math }),
    ]);
    expect(latex).toBe("=\\sum_{i=1}^{n}x");
  });

  it("keeps a radical inside the fraction around it", () => {
    const latex = render(
      [
        glyph("a", 55, 92, { font: math }),
        glyph("√", 50, 108, { font: math, width: 6 }),
        glyph("x", 57, 108, { font: math }),
      ],
      [rule(50, 63, 96), rule(56, 63, 100)],
    );
    expect(latex).toBe("\\frac{a}{\\sqrt{x}}");
  });

  it("braces an atom that would get two scripts of one kind", () => {
    const small = { font: math, size: 6, width: 3 };
    const latex = render([
      glyph("x", 50, 100, { font: math }),
      glyph("a", 55, 103, small),
      glyph("b", 66, 103, small),
    ]);
    expect(latex).toBe("{x_{a}}_{b}");
    expect(isSafeMath(latex)).toBe(true);
  });

  it("puts accents and negation on the right symbol", () => {
    expect(
      render([
        glyph("ˆ", 51, 98, { font: math, width: 3 }),
        glyph("X", 50, 100, { font: math }),
      ]),
    ).toBe("\\hat{X}");
    const negated = render([
      glyph("\u0338", 50, 100, { font: math, width: 0 }),
      glyph("=", 50, 100, { font: math }),
    ]);
    expect(negated).toMatch(/^\\not ?=$/);
  });

  it("never aligns rows inside a group", () => {
    const small = { font: math, size: 6, width: 3 };
    const latex = render(
      [
        glyph("x", 50, 100, { font: math }),
        glyph("i", 55, 103, small),
        glyph("=", 58, 103, small),
        glyph("1", 61, 103, small),
        ...glyphs("y=2", 50, 130, { font: math }),
      ],
      [],
      true,
    );
    expect(latex).toBe("& x_{i=1} \\\\\ny &=2");
    expect(isSafeMath(latex)).toBe(true);
  });

  it.each([
    "x_{a}_{b}",
    "x^{a}^{b}",
    "x^{2}'",
    "x_",
    "x^{a &= b}",
    "\\left( x",
    "{\\left( x} \\right)",
    "a $ b",
    "{x",
  ])("refuses %s", (latex) => expect(isSafeMath(latex)).toBe(false));

  it.each([
    "x_{a}^{b}",
    "x''",
    "x'^{2}",
    "{x_{a}}_{b}",
    "\\left( x \\right)",
    "a &= b",
  ])("accepts %s", (latex) => expect(isSafeMath(latex)).toBe(true));
});

describe("what follows the reference list", () => {
  it("returns an appendix to the paper instead of the .bib file", () => {
    const heading = { font: bold, size: 14, width: 7 };
    const { structure, stats } = analyze([
      ...glyphs("The Title", 50, 50, { font: bold, size: 18, width: 5 }),
      ...glyphs("1 Introduction", 50, 80, heading).map((g, i) => ({
        ...g,
        x: 50 + i * 7,
      })),
      ...glyphs("Some ordinary text about the work in this paper.", 50, 110),
      ...glyphs("References", 50, 150, heading).map((g, i) => ({
        ...g,
        x: 50 + i * 7,
      })),
      ...glyphs("[1] A. Smith. First title. Journal, 2020.", 50, 180),
      ...glyphs("[2] B. Jones. Second title. Journal, 2021.", 50, 200),
      ...glyphs("A Proof", 50, 240, heading).map((g, i) => ({ ...g, x: 50 + i * 7 })),
      ...glyphs("This text belongs to the appendix of the paper.", 50, 270),
    ]);
    const kinds = structure.blocks.map((block) => block.kind);
    expect(kinds.slice(-3)).toEqual(["appendix", "section", "paragraph"]);
    const references = structure.blocks.find((block) => block.kind === "references");
    expect(references?.kind === "references" && references.lines).toHaveLength(2);
    const latex = renderDocument({
      stats,
      structure,
      geometry: {
        paper: "a4paper",
        widthPt: 595,
        heightPt: 842,
        left: 72,
        right: 72,
        top: 72,
        bottom: 72,
      },
      references: [],
      sourceAssetPath: null,
      bibStem: null,
      authorYearCitations: false,
      reportLines: [],
    });
    expect(latex).toContain("\\appendix\n\n\\section{Proof}");
    expect(latex).toContain("This text belongs to the appendix");
  });
});
