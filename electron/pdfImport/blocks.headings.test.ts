import { describe, expect, it } from "vitest";
import { describeFont } from "./fonts.js";
import { analyzeStructure } from "./blocks.js";
import type { PageLayout, TextLine } from "./layout.js";
import type { PageContent } from "./model.js";
import { context, line, page, stats } from "./__tests__/fixtures.js";

const italic = describeFont("i", "CMTI10", 0.001);
const bold = describeFont("b", "CMBX10", 0.001);

function analyze(lines: TextLine[], options: Partial<PageContent> = {}) {
  const content = page(
    lines.flatMap((entry) => entry.glyphs),
    options,
  );
  const layout: PageLayout = {
    pageIndex: 0,
    width: 612,
    height: 792,
    lines,
    columns: [{ index: 0, left: 50, right: 562 }],
    bodyLeft: 50,
    bodyRight: 562,
    bodyTop: 50,
    bodyBottom: 742,
  };
  return analyzeStructure([content], [layout], stats, context());
}

describe("headings of an IEEE paper", () => {
  const result = () =>
    analyze([
      line("A Paper About Science", 160, 60, { size: 18, font: bold }),
      line("Abstract", 50, 120, { font: bold }),
      line("We study something.", 50, 150),
      line("II. METHODS", 250, 200),
      line("Some prose about the methods.", 50, 230),
      line("A. Setup", 50, 270, { font: italic }),
      line("Some prose about the setup.", 50, 300),
    ]);

  it("drops the Roman number, which LaTeX prints itself, and keeps a label", () => {
    const { blocks, labels } = result();
    expect(blocks).toContainEqual(
      expect.objectContaining({
        kind: "section",
        level: 1,
        latex: "METHODS",
        numbering: "2",
        label: "sec:2",
      }),
    );
    expect(labels.sections.get("2")).toBe("sec:2");
  });

  it("makes the lettered heading a subsection without its letter", () => {
    expect(result().blocks).toContainEqual(
      expect.objectContaining({ kind: "section", level: 2, latex: "Setup" }),
    );
  });
});

describe("text that only looks like a heading", () => {
  it("keeps a small numbered note at the foot of the page out of the sections", () => {
    const { blocks } = analyze([
      line("Normal body prose of the paper.", 50, 100),
      line("1 See the appendix", 50, 720, { size: 7 }),
    ]);
    expect(blocks.filter((block) => block.kind === "section")).toEqual([]);
    expect(JSON.stringify(blocks)).toContain("See the appendix");
  });
});

describe("a caption without anything to show", () => {
  it.each(["Figure 1: A missing picture.", "Table 1: A missing table."])(
    "keeps the words of %s",
    (caption) => {
      const { blocks } = analyze([
        line("Normal body prose of the paper.", 50, 100),
        line(caption, 50, 300),
      ]);
      expect(JSON.stringify(blocks)).toContain("A missing");
    },
  );

  it("does not turn a speck next to the caption into a picture", () => {
    const { blocks } = analyze(
      [
        line("Normal body prose of the paper.", 50, 100),
        line("Figure 1: A speck.", 50, 300),
      ],
      { graphics: [{ x: 100, y: 280, width: 3, height: 2 }] as never },
    );
    expect(blocks).toContainEqual(
      expect.objectContaining({ kind: "figure", caption: "A speck.", region: null }),
    );
  });
});
