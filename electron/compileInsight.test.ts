import { describe, expect, it } from "vitest";
import {
  createPassRecorder,
  describeCommand,
  describeCompile,
  describeSetup,
  readCompileLog,
} from "./compileInsight.js";

describe("compile insight", () => {
  it("times each step and says why it ran again", () => {
    const recorder = createPassRecorder(0);
    recorder.feed("Run number 1 of rule 'pdfl", 150);
    recorder.feed("atex'\n", 200);
    recorder.feed("Latexmk: References changed.\n", 600);
    recorder.feed("Run number 1 of rule 'bibtex out/main'\n", 700);
    recorder.feed("Run number 2 of rule 'pdflatex'\n", 800);
    recorder.feed("Latexmk: References changed.\n", 1300);
    recorder.feed("Run number 2 of rule 'bibtex out/main'\n", 1400);
    recorder.feed("Run number 3 of rule 'pdflatex'\n", 1500);
    expect(recorder.finish(2000)).toEqual([
      { tool: "Getting ready", ms: 200 },
      { tool: "pdflatex", ms: 500 },
      { tool: "bibtex", ms: 100 },
      { tool: "pdflatex", ms: 600, reason: "Adds the bibliography" },
      { tool: "bibtex", ms: 100 },
      { tool: "pdflatex", ms: 500, reason: "References changed" },
    ]);
    expect(createPassRecorder(0).finish(10)).toEqual([]);
  });

  it("reads the engine, packages, pages and warnings from TeX's log", () => {
    const facts = readCompileLog(
      [
        "This is pdfTeX, Version 3.141592653-2.6-1.40.26 (TeX Live 2024) (preloaded format=pdflatex 2025.2.27)",
        "Document Class: article 2023/05/17 v1.4n Standard LaTeX document class",
        "Package: url 2013/09/16  ver 3.4  Verb mode for urls, etc.",
        "Package: amsmath 2023/05/13 v2.17o AMS math features",
        "Package hyperref Info: Hyper figures OFF on input line 4179.",
        "Overfull \\hbox (12.0pt too wide) in paragraph at lines 5--6",
        "LaTeX Warning: Reference `nope' on page 1 undefined on input line 5.",
        "LaTeX Warning: Reference `nope' on page 2 undefined on input line 9.",
        "Package natbib Warning: Citation `x' on page 1 undefined on input line 5.",
        "Output written on out/main.pdf (12 pages, 44989 bytes).",
      ].join("\n"),
    );
    expect(facts).toEqual({
      engine: "pdfTeX 1.40.26 (TeX Live 2024)",
      documentClass: { name: "article", date: "2023-05-17", version: "1.4n" },
      packages: [
        { name: "amsmath", date: "2023-05-13", version: "2.17o" },
        { name: "url", date: "2013-09-16", version: "3.4" },
      ],
      pages: 12,
      bytes: 44989,
      overfull: 1,
      unresolved: 2,
    });
    const compile = { ...facts, id: 1, at: 0, file: "secret.tex", ok: true, ms: 1500 };
    const text = describeCompile({
      ...compile,
      passes: [{ tool: "pdflatex", ms: 900 }],
    });
    expect(text).toContain("Compiled in 1.50 s\n  pdflatex: 0.90 s\nPages: 12");
    expect(text).not.toContain("secret");
    expect(describeSetup({ ...compile, passes: [] })).toBe(
      "pdfTeX 1.40.26 (TeX Live 2024)\nClass: article 1.4n (2023-05-17)\nPackages (2):\n  amsmath 2.17o (2023-05-13)\n  url 3.4 (2013-09-16)",
    );
  });

  it("survives a log with nothing in it", () => {
    expect(readCompileLog("")).toMatchObject({ engine: "", pages: null, packages: [] });
  });

  it("gives the command for a terminal, safely quoted", () => {
    const compile = (file: string, tool: string) =>
      describeCommand({ file, passes: [{ tool, ms: 1 }] } as never);
    expect(compile("chapters/main.tex", "pdflatex")).toMatch(
      /^latexmk -pdf .* main\.tex$/,
    );
    expect(compile("Ada's $(rm).tex", "xelatex")).toMatch(
      /^latexmk -xelatex .* 'Ada'\\''s \$\(rm\)\.tex'$/,
    );
  });
});
