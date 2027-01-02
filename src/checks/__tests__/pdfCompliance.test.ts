import { describe, expect, it } from "vitest";
import { messages, paper, words } from "./paperFixture";

const log = (pages: number) =>
  `Output written on main.pdf (${pages} pages, 1234 bytes).`;
const pages = (count: number, settings = {}, text = paper()) =>
  messages(text, settings, { compileOutput: log(count) });

describe("page count", () => {
  it("compares the real PDF with the limit", () => {
    expect(pages(8)).toEqual([]);
    expect(pages(9)).toEqual(["The PDF has 9 pages (your limit: 8)"]);
    expect(pages(9, { maxPages: 12 })).toEqual([]);
  });
  it("uses the last run, and survives wrapped log lines", () => {
    expect(messages(paper(), {}, { compileOutput: `${log(12)}\n${log(7)}` })).toEqual(
      [],
    );
    expect(
      messages(
        paper(),
        {},
        { compileOutput: "Output written on /a/long/fol\nder/main.pdf (9 pag\nes)" },
      ),
    ).toEqual([]);
    expect(
      messages(
        paper(),
        {},
        { compileOutput: "Output written on /a/long/fol\nder/main.pdf (9 pages)" },
      ),
    ).toHaveLength(1);
  });
  it("applies the built-in conference limit to no journal paper", () => {
    const journal = paper({ documentClass: "\\documentclass[journal]{IEEEtran}" });
    expect(pages(30, {}, journal)).toEqual([]);
    expect(pages(30, { maxPages: 20 }, journal)).toEqual([
      "The PDF has 30 pages (your limit: 20)",
    ]);
  });
});

it("finds bitmap fonts in the log", () => {
  const run = (compileOutput: string) => messages(paper(), {}, { compileOutput });
  expect(run("</texmf/fonts/pk/ljfour/ecrm1000.600pk>")).toEqual([
    "The PDF contains bitmap (Type 3) fonts",
  ]);
  expect(run("</texmf/fonts/type1/cmr10.pfb> No type 3 fonts.")).toEqual([]);
});

describe("sections without citations", () => {
  it("only questions sections about other people's work", () => {
    const introduction = `Watering is hard. We present a planner. ${words(150)}`;
    expect(messages(paper({ introduction }))).toEqual(['"Introduction" cites nothing']);
    // Approach, Evaluation and Conclusion cite nothing in the fixture.
    expect(messages(paper())).toEqual([]);
  });
  it("counts citations in subsections", () => {
    const body = `\\section{Background}${words(150)}\\subsection{Soil}\\citep[see][]{a}`;
    expect(messages(paper({ body }))).toEqual([]);
  });
});
