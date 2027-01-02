import { describe, expect, it } from "vitest";
import { messages, paper, words } from "./paperFixture";

describe("abstract", () => {
  const filler = words(70);
  // The false alarm a reviewer of the LatexDo paper reported.
  it.each([
    "Teams face several challenges when they plan.",
    "Current tools have limitations.",
    "This problem is unsolved.",
    "Existing planners fail on wet soil.",
    "Little is known about watering order.",
    "Planning by hand is \\emph{error-prone}.",
    "However, planners ignore the season.",
  ])("accepts the problem stated as: %s", (sentence) => {
    const text = `${sentence} ${filler} We propose an order. It improves the rounds.`;
    expect(messages(paper({ abstract: text }))).toEqual([]);
  });

  it("says what may be missing, and only that", () => {
    expect(
      messages(
        paper({ abstract: `We propose an order. It improves rounds. ${filler}` }),
      ),
    ).toEqual(["Abstract may not say what problem it addresses"]);
    expect(
      messages(
        paper({ abstract: `Plans are difficult. Order improves rounds. ${filler}` }),
      ),
    ).toEqual(["Abstract may not say what the paper does"]);
    expect(
      messages(paper({ abstract: `Plans are difficult. We sort them. ${filler}` })),
    ).toEqual(["Abstract may not say what came out of the work"]);
  });

  it("leaves a stub and other languages alone", () => {
    expect(messages(paper({ abstract: "To do." }))).toEqual([]);
    const french =
      "Le jardinier marche le long de la rivière avec les arbres du parc. ".repeat(15);
    expect(
      messages(
        `\\documentclass{article}\\begin{document}\\begin{abstract}${french}\\end{abstract}\\section{Introduction}${french} \\cite{a}\\end{document}`,
      ),
    ).toEqual([]);
  });
});

describe("introduction", () => {
  it.each([
    "\\section{Introduction}",
    "\\section*{Introduction}",
    "\\section[Intro]{Introduction}",
  ])("reads %s", (heading) => {
    const text = paper({ introduction: `${words(160)} \\cite{a}` }).replace(
      "\\section{Introduction}",
      heading,
    );
    expect(messages(text)).toEqual([
      "Introduction may not say what is missing today",
      "Introduction may not say what the paper contributes",
    ]);
  });
});

describe("related work", () => {
  const related = (text: string) => paper({ body: `\\section{Related Work}\n${text}` });
  it("counts works and words, not source lines", () => {
    expect(messages(related(`${words(60)} \\cite{a,b}`))).toEqual([
      '"Related Work" is short: 60 words, 2 cited works',
    ]);
    // One long source line is not a short section.
    expect(messages(related(`${words(400)} \\cite{a}`))).toEqual([]);
    expect(
      messages(
        related(`${words(60)} \\citep[see][p.~3]{a,b} \\textcite{c} \\citet*{d,e}`),
      ),
    ).toEqual([]);
  });
});

describe("results", () => {
  const results = (text: string) => paper({ body: `\\section{Results}\n${text}` });
  it("wants a number, table or figure in a long results section", () => {
    expect(messages(results(words(200)))).toEqual([
      '"Results" has no number, table or figure',
    ]);
    expect(messages(results(`${words(200)} It took 12 minutes.`))).toEqual([]);
    expect(messages(results(`${words(200)} \\begin{table*}x\\end{table*}`))).toEqual(
      [],
    );
    expect(messages(results(`${words(200)} \\input{tables/main}`))).toEqual([]);
  });
});

describe("numbers in the abstract and conclusion", () => {
  const claim = (sentence: string, body = "") =>
    messages(paper({ conclusion: sentence, body: `\\section{Trial}\n${body}` }));

  it("finds a number the paper no longer supports", () => {
    expect(
      claim("Rounds were 42.5\\% shorter.", "Rounds were 38.1\\% shorter."),
    ).toEqual(["42.5% appears in the conclusion but nowhere else in the paper"]);
  });

  it.each([
    ["the same number", "Rounds were 42.5\\% shorter.", "It fell by $42.5\\%$."],
    ["a rounded number", "Rounds were 43\\% shorter.", "It fell by 42.7\\%."],
    ["a ratio", "Rounds were 87\\% shorter.", "The ratio is 0.873."],
    ["other separators", "We saw 12,400 plants.", "In total 12{,}400 plants."],
    ["a macro", "We saw 175 gardens.", "\\newcommand{\\gardens}{175}\\gardens"],
    ["years and small counts", "Since 2019 we tried 3 orders.", ""],
    ["names", "We used Java 17 and Python 3.11.", ""],
    ["round figures", "We saw over 1,000 plants.", ""],
    ["citation keys and labels", "As shown~\\cite{a:9999} in~\\ref{t:8888}.", ""],
  ])("accepts %s", (_name, sentence, body) => {
    expect(claim(sentence, body)).toEqual([]);
  });

  it("does not read the reference list as part of the conclusion", () => {
    const end =
      "\\begin{thebibliography}{9}\\bibitem{green2021} Green. Soil 48(3), 10.1371/x.\\end{thebibliography}";
    expect(messages(paper({ end }))).toEqual([]);
  });
});

it("does not judge a thesis, slides, a letter or a CV as a paper", () => {
  const body = `\\begin{abstract}${words(80)}\\end{abstract}\\section{Introduction}${words(200)}`;
  for (const name of ["beamer", "letter", "moderncv", "book"])
    expect(
      messages(`\\documentclass{${name}}\\begin{document}${body}\\end{document}`),
    ).toEqual([]);
});
