import { describe, expect, it } from "vitest";
import { detectConferenceTemplate } from "../conferenceChecker";
import { check, messages, paper, words } from "./paperFixture";

it("has nothing to say about a well-formed paper", () => {
  expect(check(paper())).toEqual([]);
});

it.each([
  ["\\documentclass[10pt,conference]{IEEEtran}", "ieee"],
  ["\\documentclass[acmsmall,review]{acmart}", "acm"],
  ["\\documentclass{llncs}", "springer"],
  ["\\documentclass[preprint]{elsarticle}", "elsevier"],
  ["\\documentclass{article}\\usepackage[final]{neurips_2025}", "neurips"],
  ["\\documentclass{article}", null],
  ["", null],
])("reads the venue from %s", (line, venue) => {
  expect(detectConferenceTemplate(line)).toBe(venue);
});

describe("page layout", () => {
  it("finds changed margins in the preamble only", () => {
    expect(messages(paper({ preamble: "\\usepackage[margin=1in]{geometry}" }))).toEqual(
      ["The geometry package changes the IEEE page layout"],
    );
    expect(messages(paper({ preamble: "\\addtolength{\\textwidth}{1cm}" }))).toEqual([
      "\\textwidth changes the IEEE page layout",
    ]);
    const table =
      "\\begin{table}\\caption{T}\\label{t}\\begin{tabular}{p{\\dimexpr0.3\\textwidth-2\\tabcolsep}}a\\end{tabular}\\end{table} See~\\ref{t}.";
    expect(messages(paper({ body: table }))).toEqual([]);
  });

  it("knows IEEE conference text is 10pt and does not ask for it to be written", () => {
    const documentClass = "\\documentclass[conference,12pt]{IEEEtran}";
    expect(messages(paper({ documentClass }))).toEqual([
      "IEEE conference papers use 10pt text, not 12pt",
    ]);
  });

  it("has no rules for a class it does not know", () => {
    const documentClass =
      "\\documentclass[12pt]{article}\\usepackage[margin=1in]{geometry}";
    const end = "\\bibliographystyle{plain}\\bibliography{refs}";
    expect(messages(paper({ documentClass, end }))).toEqual([]);
    expect(
      messages(paper({ documentClass, end }), { conferenceTemplate: "ieee" }),
    ).toContain("The geometry package changes the IEEE page layout");
    expect(
      messages(paper({ documentClass, end }), {
        conferenceTemplate: "custom",
        conferenceChecker_customTemplate: "\\documentclass{acmart}",
      }),
    ).toContain("The geometry package changes the ACM page layout");
  });
});

describe("abstract and keywords", () => {
  it("reports a missing abstract once the paper has sections", () => {
    const text = paper().replace(/\\begin\{abstract\}[\s\S]*?\\end\{abstract\}/, "");
    expect(messages(text)).toEqual(["No abstract found"]);
  });

  it("reports one length, against the person's own limit first", () => {
    const text = paper({
      abstract: `We solve a hard problem. It improves rounds. ${words(300)}`,
    });
    expect(messages(text)).toEqual(["Abstract is 308 words (limit: 250)"]);
    expect(messages(text, { maxAbstractWords: 400 })).toEqual([
      "Abstract is 308 words (limit: 250)",
    ]);
  });

  it.each([
    "\\begin{IEEEkeywords}a, b\\end{IEEEkeywords}",
    "\\begin{keyword} a \\sep b \\end{keyword}",
    "\\keywords{a, b}",
    "\\textbf{Keywords:} a, b",
    "\\textbf{Index Terms}---a, b",
  ])("accepts %s", (keywords) => {
    const text = paper().replace(
      /\\begin\{IEEEkeywords\}.*\\end\{IEEEkeywords\}/,
      () => keywords,
    );
    expect(messages(text)).toEqual([]);
  });

  it("reports missing keywords next to the abstract", () => {
    const text = paper().replace(/\\begin\{IEEEkeywords\}.*\\end\{IEEEkeywords\}/, "");
    const [found, ...others] = check(text);
    expect(others).toEqual([]);
    expect(found!.message).toBe("No keywords found");
    expect(text.split("\n")[found!.line - 1]).toBe("\\end{abstract}");
  });
});

describe("figures and tables", () => {
  const float = (kind: string, label: string) =>
    `\\begin{${kind}}\\caption{C}\\label{${label}}\\end{${kind}}`;

  it("reports each one that is never mentioned, once, on its own line", () => {
    const text = paper({
      body: `\n${float("figure*", "fig:a")}\n${float("table", "tab:b")}`,
    });
    const found = check(text);
    expect(found.map((item) => item.message)).toEqual([
      'Figure "fig:a" is never referenced',
      'Table "tab:b" is never referenced',
    ]);
    expect(text.split("\n")[found[0]!.line - 1]).toContain("fig:a");
  });

  it.each([
    ["\\ref", "Figure~\\ref{fig:a}"],
    ["\\cref with several", "\\Cref{sec:intro, fig:a}"],
    ["\\autoref", "\\autoref{fig:a}"],
    ["\\hyperref", "\\hyperref[fig:a]{the figure}"],
    [
      "a macro of the author",
      "\\newcommand{\\figref}[1]{Figure~\\ref{fig:#1}}\\figref{a}",
    ],
    ["a label inside a subfigure", "\\ref{fig:a-left}"],
  ])("accepts %s", (_name, mention) => {
    const figure =
      "\\begin{figure}\\begin{subfigure}\\label{fig:a-left}\\end{subfigure}\\caption{C}\\label{fig:a}\\end{figure}";
    expect(messages(paper({ body: `${mention} ${figure}` }))).toEqual([]);
  });

  it("ignores what is not printed", () => {
    const figure = float("figure", "fig:a");
    expect(messages(paper({ body: `\\iffalse ${figure} \\fi` }))).toEqual([]);
    expect(
      messages(paper({ body: `\\begin{comment}${figure}\\end{comment}` })),
    ).toEqual([]);
    expect(
      messages(
        paper({
          preamble:
            "\\newcommand{\\f}[2]{\\begin{figure}\\caption{#1}\\label{#2}\\end{figure}}",
        }),
      ),
    ).toEqual([]);
  });

  it("does not report a figure still being typed", () => {
    expect(messages(paper({ body: "\\begin{figure}\\caption{C" }))).toEqual([]);
  });

  it("only questions image formats LaTeX cannot read", () => {
    const image = (file: string) =>
      messages(paper({ body: `\\includegraphics[width=1cm]{${file}}` }));
    expect(image("a/plot.svg")).toEqual([
      'LaTeX cannot include SVG images: "a/plot.svg"',
    ]);
    for (const file of [
      "plot",
      "a.b/plot",
      "plot.png",
      "plot.JPG",
      "plot.eps",
      "\\dir/plot.pdf",
    ])
      expect(image(file)).toEqual([]);
  });
});

describe("references", () => {
  it("knows the usual styles and inline lists", () => {
    const style = (name: string, documentClass?: string) =>
      messages(
        paper({ documentClass, end: `\\bibliographystyle{${name}}\\bibliography{r}` }),
      );
    expect(style("IEEEtranS")).toEqual([]);
    expect(style("plain")).toEqual([
      'IEEE papers normally use the IEEEtran reference style, not "plain"',
    ]);
    expect(style("ACM-Reference-Format", "\\documentclass[acmsmall]{acmart}")).toEqual(
      [],
    );
    expect(messages(paper({ end: "\\bibliography{r}" }))).toEqual([
      "No \\bibliographystyle found",
    ]);
    expect(
      messages(
        paper({
          end: "\\begin{thebibliography}{1}\\bibitem{green2021} G.\\end{thebibliography}",
        }),
      ),
    ).toEqual([]);
  });
});

describe("authors", () => {
  it("accepts the ways affiliations are given", () => {
    for (const front of [
      "\\author{Ada Example\\\\ Somewhere}",
      "\\author{Ada\\fnref{l}}\\fntext[l]{Inst}",
      "\\author[1]{Ada}\\affil[1]{Inst}",
      "\\author{Ada}\\affiliation{\\institution{I}}",
      "\\author{\\IEEEauthorblockN{Anonymous Author(s)}}",
    ])
      expect(messages(paper({ front }))).toEqual([]);
    expect(messages(paper({ front: "\\author{Ada Example}" }))).toEqual([
      "Authors have no affiliation",
    ]);
  });
});

describe("anonymous review", () => {
  const anonymous = "\\author{Anonymous Author(s)}";
  it("does nothing in a paper that shows its authors", () => {
    const body =
      "Our previous work~\\cite{resourceful2020} is at \\url{https://github.com/ada/tool}.";
    expect(messages(paper({ body }))).toEqual([]);
  });

  it("finds what reveals the authors of an anonymous one", () => {
    const text = paper({
      front: anonymous,
      body: `As in our previous work~\\cite{x}, we go on. Our code is at \\url{https://github.com/ada/tool}.\n\\section*{Acknowledgments}\nWe thank the people of the garden club.`,
    });
    const found = messages(text);
    expect(found).toContain("Acknowledgments may reveal the authors");
    expect(found).toContain('"our previous work" with a citation reveals the authors');
    expect(found).toContain("This repository link may reveal the authors");
  });

  it("accepts other people's repositories, and any citation key", () => {
    const text = paper({
      front: anonymous,
      body: "The plotting library~\\cite{noresource2020,ourania2019} is hosted at \\url{https://github.com/plot/plot}.",
    });
    expect(messages(text).filter((item) => /reveal/.test(item))).toEqual([]);
  });
});

it("mentions a font package that needs another compiler", () => {
  expect(messages(paper({ preamble: "\\usepackage{fontspec}" }))).toEqual([
    "fontspec does not work with pdfLaTeX",
  ]);
  expect(
    messages(paper({ preamble: "\\usepackage{tikz}\\usepackage[english]{babel}" })),
  ).toEqual([]);
});
