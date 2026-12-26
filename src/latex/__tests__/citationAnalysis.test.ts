import { describe, expect, it } from "vitest";
import {
  analyzeCitationLibrary,
  citationKeysInText,
  createBibtexStub,
  extractCitationUsages,
} from "../citationAnalysis";

describe("citation analysis", () => {
  it("extracts multi-key citations with optional arguments", () => {
    const usages = extractCitationUsages(
      "Intro.\nPrior work \\cite[see][p. 4]{knuth84, smith20}.",
      "main.tex",
    );

    expect(usages).toEqual([
      { key: "knuth84", command: "cite", sourceFile: "main.tex", line: 2 },
      { key: "smith20", command: "cite", sourceFile: "main.tex", line: 2 },
    ]);
  });

  it("extracts cited keys from inline passage text", () => {
    expect(
      citationKeysInText(
        "Local claim \\citep{smith20, knuth84}. Later \\cite{smith20}.",
      ),
    ).toEqual(["smith20", "knuth84"]);
  });

  it("builds project-level citation health from tex and bib files", () => {
    const analysis = analyzeCitationLibrary(
      [
        {
          path: "main.tex",
          content:
            "We build on \\citep{knuth84,missingKey}. " +
            "A modern baseline is \\textcite{smith20}.",
        },
        {
          path: "refs.bib",
          content: `
@article{knuth84,
  title = {The TeXbook},
  author = {Donald Knuth},
  year = {1984},
  journal = {Computers and Typesetting},
  doi = {10.1000/texbook}
}
@inproceedings{smith20,
  title = {Neural Typesetting},
  author = {Jane Smith},
  year = {2020},
  booktitle = {Conference on Documents},
  doi = {10.2000/docs}
}
@inproceedings{smith20dup,
  title = {Neural Typesetting},
  author = {J. Smith},
  year = {2020},
  booktitle = {Conference on Documents},
  doi = {10.2000/docs}
}
@article{unusedOld,
  title = {Old Unused Work},
  author = {A. Author},
  year = {2010},
  journal = {Archive},
  abstract = {Historical background for typesetting systems},
  keywords = {typesetting, history}
}
@misc{metadataDebt,
  year = {2024}
}
`,
        },
      ],
      2026,
    );

    expect(analysis.entries).toHaveLength(5);
    expect(analysis.entries.find((entry) => entry.key === "unusedOld")).toMatchObject({
      abstract: "Historical background for typesetting systems",
      keywords: "typesetting, history",
    });
    expect(analysis.citedKeys).toEqual(["knuth84", "missingKey", "smith20"]);
    expect(analysis.usedKeys).toEqual(["knuth84", "smith20"]);
    expect(analysis.missingKeys).toEqual(["missingKey"]);
    expect(analysis.unusedKeys).toEqual(["metadataDebt", "smith20dup", "unusedOld"]);
    expect(analysis.duplicateGroups).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ reason: "doi", value: "10.2000/docs" }),
        expect.objectContaining({ reason: "title" }),
      ]),
    );
    expect(analysis.staleEntries.map((entry) => entry.key)).toContain("unusedOld");
    expect(analysis.qualityIssues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: "metadataDebt", message: "Missing title" }),
        expect.objectContaining({
          key: "metadataDebt",
          message: "Missing author or editor",
        }),
      ]),
    );
  });

  it("creates BibTeX stubs for missing keys", () => {
    expect(createBibtexStub("newKey")).toContain("@article{newKey,");
    expect(createBibtexStub("newKey")).toContain("doi = {}");
  });
});

describe("citation analysis edge cases", () => {
  it("groups entries that reuse a key and titles without a year", () => {
    const analysis = analyzeCitationLibrary([
      { path: "main.tex", content: "\\cite{zeta,alpha,beta}" },
      {
        path: "refs.bib",
        content: `
@misc{same, title = {A Long Untitled Report}}
@misc{SAME, title = {A Long Untitled Report}}
`,
      },
    ]);
    expect(analysis.duplicateGroups).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ reason: "key", value: "same" }),
        expect.objectContaining({ reason: "title" }),
      ]),
    );
    expect(analysis.missingKeys).toEqual(["alpha", "beta", "zeta"]);
  });

  it("scores an untyped entry without the type bonus", async () => {
    const { citationQualityScore } = await import("../citationAnalysis");
    const typed = citationQualityScore({
      key: "a",
      type: "article",
      title: "T",
    } as never);
    const unknown = citationQualityScore({
      key: "a",
      type: "unknown",
      title: "T",
    } as never);
    const untyped = citationQualityScore({ key: "a", title: "T" } as never);
    expect(typed - unknown).toBe(10);
    expect(untyped).toBe(unknown);
    expect(
      citationQualityScore({
        key: "b",
        type: "article",
        title: "T",
        editor: "E",
        year: "2020",
        journal: "J",
        url: "https://x",
      } as never),
    ).toBe(100);
    expect(citationQualityScore({ key: "c", eprint: "1234" } as never)).toBe(16);
  });

  it("names the venue or says there is none", async () => {
    const { citationVenue } = await import("../citationAnalysis");
    expect(citationVenue({ key: "a", journal: "Nature" } as never)).toBe("Nature");
    expect(citationVenue({ key: "a" } as never)).toBe("No venue");
  });
});

describe("reading citations the way LaTeX does", () => {
  const keys = (content: string) =>
    analyzeCitationLibrary([{ path: "main.tex", content }]).citedKeys;

  it.each([
    ["\\Citet{a} \\Textcite{b} \\fullcite{c} \\nocite{d}", ["a", "b", "c", "d"]],
    ["\\cites{a}{b} \\parencites[1]{c}[2]{d}", ["a", "b", "c", "d"]],
    ["\\cite{a,% note\n  b}", ["a", "b"]],
    ["\\cite[{see [x]}]{a}", ["a"]],
    ["% \\cite{a}\n\\iffalse\\cite{b}\\fi \\verb|\\cite{c}|", []],
    ["\\newcommand{\\mine}[1]{\\cite{#1}}", []],
  ])("%j", (content, expected) => {
    expect(keys(content)).toEqual(expected);
  });

  it("knows references written in the paper, and \\nocite{*}", () => {
    const inPaper =
      "\\cite{a}\\begin{thebibliography}{9}\\bibitem[A]{a}X\\end{thebibliography}";
    expect(
      analyzeCitationLibrary([{ path: "m.tex", content: inPaper }]).missingKeys,
    ).toEqual([]);
    const all = analyzeCitationLibrary([
      { path: "m.tex", content: "\\nocite{*}" },
      { path: "r.bib", content: "@misc{a,title={A}}" },
    ]);
    expect([all.unusedKeys, all.missingKeys]).toEqual([[], []]);
  });

  it("accepts biblatex fields and inherited ones", () => {
    const { entries, qualityIssues } = analyzeCitationLibrary(
      [
        {
          path: "r.bib",
          content:
            "@article{j,title={T},author={B},date={2025-03},journaltitle={J},doi={1}}\n" +
            "@online{o,title={S},author={A},date={2025},url={http://x}}\n" +
            "@inproceedings{p,title={T},author={B},crossref={q},doi={1}}",
        },
      ],
      2026,
    );
    expect(entries[0]).toMatchObject({ year: "2025", journal: "J" });
    expect(qualityIssues).toEqual([]);
  });
});
