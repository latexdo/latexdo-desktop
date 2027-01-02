import { describe, expect, it, vi } from "vitest";
import { loadPaperSource } from "../../checks/paperSource";
import type { RebuttalItem } from "../../types";
import { realQuote, relevantParts } from "./agentTools";
import { findArtifacts } from "./artifactLinks";
import { checkClaims, collectClaims, type CheckedClaim } from "./claimCheck";
import { arxivId } from "./citedSource";
import { feedbackSubject, reviewAnswer } from "./rebuttalFeedback";
import { findReferences } from "./referenceFinder";
import {
  checkSubmission,
  countPages,
  emptyRules,
  extractRules,
  identityTerms,
  judgeOtherRules,
} from "./submissionRules";
import { versionTag } from "./VersionsTab";

const paper = (body: string, head = "\\documentclass{article}") =>
  loadPaperSource("main.tex", async (file) =>
    file === "main.tex"
      ? `${head}\n\\begin{document}\n${body}\n\\end{document}\n`
      : null,
  );
const run = (...replies: unknown[]) => {
  const ask = vi.fn(async (_messages: { content: string }[]) => {
    const reply = replies.shift();
    return typeof reply === "string" ? reply : JSON.stringify(reply);
  });
  return { ask, isStopped: () => false };
};

describe("evidence", () => {
  it("accepts only quotes that are in the text, whatever the PDF did to them", () => {
    const text = "We ob-\ntain an accu\ufb01cation of 94.2% on “ImageNet”, a gain.";
    expect(realQuote('"obtain an accufication of 94.2%"', text)).toContain("94.2");
    expect(realQuote("We obtain ... on ImageNet, a gain", text)).not.toBe("");
    expect(realQuote("a gain ... We obtain an accufication", text)).toBe("");
    expect(realQuote("obtain an accuracy of 97.0% on ImageNet", text)).toBe("");
    expect(realQuote("a gain", text)).toBe("");
    expect(realQuote(null, text)).toBe("");
  });

  it("follows a sentence over a page break, and shows the break", () => {
    const table =
      "VGG-16 73.2 70.4 ResNet-101 76.4 73.8 Table 7. Object detection mAP.";
    const text = (between: string) =>
      `The result of this deeper network is worse than before, although both\n${between}\nhave a similar training error.`;
    const said =
      "The result of this deeper network is worse than before, although both have a similar training error.";
    expect(realQuote(said, text(table))).toBe(
      said.replace("both have", "both […] have"),
    );
    expect(realQuote(said, text("12"))).toContain("both […] have");
    // Left-out words are no page break.
    expect(realQuote(said, text("do not"))).toBe("");
    expect(realQuote(said, text("x ".repeat(6000)))).toBe("");
    expect(realQuote(said.replace("similar", "smaller"), text(table))).toBe("");
    // What was found over a break is found again.
    expect(realQuote(realQuote(said, text(table)), text(table))).toContain("[…]");
  });

  it("sends the parts of a long paper that matter", () => {
    const filler = "Nothing of interest stands here at all. ".repeat(900);
    const text = `Title and abstract. ${filler} Throughput rose by 37.5 percent with batching. ${filler}`;
    const parts = relevantParts(text, "batching improves throughput by 37.5", 6000);
    expect(parts.length).toBeLessThan(7000);
    expect(parts).toContain("Title and abstract");
    expect(parts).toContain("37.5 percent");
  });
});

describe("what citations claim", () => {
  it("collects each citing sentence, with its place", async () => {
    const claims = collectClaims(
      await paper(
        [
          "Intro text without any. Smith et al.~\\cite{smith} report 90\\% accuracy, e.g. on X,",
          "while \\citet{lee,kim} disagree. Something else.",
          "",
          "This was shown before by many groups. \\cite{late}",
          "",
          "See \\cite{short}. \\nocite{hidden}",
        ].join("\n"),
      ),
    );
    expect(claims.map(({ key }) => key)).toEqual(["smith", "lee", "kim", "late"]);
    expect(claims[0]!.text).toMatch(
      /^Smith et al.*\[smith\].*\[lee, kim\] disagree\.$/,
    );
    expect(claims[0]!.text).not.toContain("Something else");
    expect(claims[0]).toMatchObject({ file: "main.tex", line: 3 });
    expect(claims[3]!.text).toContain("shown before by many groups");
  });

  it("keeps the LaTeX of a sentence apart from what surrounds it", async () => {
    const claims = collectClaims(
      await paper(
        [
          "\\section{Related work}\\label{sec:r}",
          "Smith \\cite{a} reaches $97\\%$ on all of these sets.",
          "\\begin{itemize}",
          "\\item Lee \\cite{b} does the same with one model",
          "\\item Nothing here",
          "\\end{itemize}",
        ].join("\n"),
      ),
    );
    expect(claims.map(({ latex, keys }) => [latex, keys])).toEqual([
      ["Smith \\cite{a} reaches $97\\%$ on all of these sets.", ["a"]],
      ["Lee \\cite{b} does the same with one model", ["b"]],
    ]);
  });

  it("drops a verdict whose quote the cited paper does not have", async () => {
    const claims = collectClaims(
      await paper(
        "Smith reaches 97\\% accuracy on ImageNet \\cite{a}. Smith also trains on TPUs in the cloud \\cite{a}. Lee studies cats and dogs in detail \\cite{b}. Unknown work says many things \\cite{c}.",
      ),
    );
    const checked: CheckedClaim[] = [];
    const tools = run({
      claims: [
        {
          id: 1,
          verdict: "contradicted",
          quote: "we reach 94.2% accuracy on ImageNet",
          explanation: "It reports 94.2%.",
          suggestion: "Smith reaches 94.2\\% [a].",
        },
        { id: 2, verdict: "supported", quote: "we train on TPUs in the cloud" },
      ],
    });
    await checkClaims(
      claims,
      [
        { key: "a", type: "article", title: "A", sourceFile: "x.bib" },
        { key: "b", type: "article", title: "B", sourceFile: "x.bib" },
      ],
      {
        ...tools,
        sourceLimit: 5000,
        readSource: async (entry) =>
          entry.key === "a"
            ? {
                coverage: "full",
                text: "Here we reach 94.2% accuracy on ImageNet.",
                origin: "arxiv.org",
              }
            : { coverage: "none", text: "", origin: "" },
        onProgress: () => {},
        onChecked: (list) => checked.push(...list),
      },
    );
    expect(checked.map(({ key, verdict }) => [key, verdict])).toEqual([
      ["a", "contradicted"],
      ["a", "unchecked"],
      ["b", "unchecked"],
      ["c", "unchecked"],
    ]);
    // The paper that could not be read cost no question.
    expect(tools.ask).toHaveBeenCalledTimes(1);
  });

  it("finds the arXiv number wherever a .bib entry keeps it", () => {
    const entry = { key: "a", type: "misc", sourceFile: "" };
    expect(arxivId({ ...entry, eprint: "1706.03762" })).toBe("1706.03762");
    expect(arxivId({ ...entry, journal: "arXiv preprint arXiv:1706.03762" })).toBe(
      "1706.03762",
    );
    expect(arxivId({ ...entry, url: "https://arxiv.org/abs/cs/0112017" })).toBe(
      "cs/0112017",
    );
    expect(arxivId({ ...entry, doi: "10.1145/3292500.3330701" })).toBe("");
  });
});

describe("new references", () => {
  it("suggests only papers an index returned and the paper does not cite", async () => {
    const known = { provider: "OpenAlex" as const, authors: ["A"], year: 2020 };
    const result = await findReferences(
      await paper("\\section{Introduction} We study things."),
      [
        {
          key: "o",
          type: "article",
          title: "An Old Paper Already Cited",
          sourceFile: "",
        },
      ],
      "",
      {
        ...run(
          "not json",
          { queries: ["things study"] },
          {
            references: [
              { number: 1, why: "Same topic.", where: "Introduction" },
              { number: 1, why: "Again." },
              { number: 7, why: "Invented." },
            ],
          },
        ),
        search: async () => [
          { ...known, title: "An Old Paper Already Cited" },
          { ...known, title: "A Paper That Is New Here" },
        ],
        onProgress: () => {},
        thisYear: 2026,
      },
    );
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      why: "Same topic.",
      paper: { title: "A Paper That Is New Here" },
    });
  });
});

describe("submission rules", () => {
  const call =
    "Submissions must not exceed 10 pages for the main text, with 2 additional pages for references. The review process is double-anonymous.";
  const text = "word ".repeat(200);
  const pdf = (pages: string[], info = {}) => ({
    pages,
    info,
    size: { width: 216, height: 279 },
  });

  it("keeps a rule only when the call says it", async () => {
    const rules = await extractRules(
      call,
      "",
      run({
        venue: "Conf",
        pageLimit: 10,
        referencePages: 2,
        anonymous: true,
        abstractWords: 250,
        documentClass: "acmart; rm",
        quotes: {
          pageLimit: "must not exceed 10 pages for the main text",
          anonymous: "The review process is double-anonymous",
          abstractWords: "Abstracts have at most 250 words",
        },
      }),
      9000,
    );
    expect(rules).toMatchObject({
      pageLimit: 10,
      referencePages: 2,
      anonymous: true,
      abstractWords: null,
      documentClass: "",
    });
  });

  it("counts the main text up to the references", () => {
    expect(
      countPages([text, text, `Running title 3\nReferences\n[1] A`]),
    ).toMatchObject({
      main: 2,
      references: 1,
    });
    expect(countPages([text, `${text}\n6 REFERENCES\n[1] A`, "[9] B"])).toMatchObject({
      main: 2,
      references: 2,
    });
    expect(countPages([text, text])).toMatchObject({ main: 2, found: false });
  });

  it("reports pages, class, options, abstract and sections", async () => {
    const source = await paper(
      "\\begin{abstract}one two three four\\end{abstract}\\section{Data availability} x",
      "\\documentclass[sigconf]{acmart}",
    );
    const states = Object.fromEntries(
      checkSubmission(
        {
          ...emptyRules,
          pageLimit: 1,
          documentClass: "acmart",
          classOptions: ["sigconf", "review"],
          abstractWords: 3,
          paperSize: "a4",
          sections: ["Data Availability", "Ethics Statement"],
        },
        source,
        pdf([text, text, "References\n[1] A"]),
        [],
      ).map(({ id, state }) => [id, state]),
    );
    expect(states).toEqual({
      pages: "problem",
      "paper-size": "problem",
      class: "problem",
      abstract: "problem",
      "section-Data Availability": "ok",
      "section-Ethics Statement": "problem",
    });
  });

  it("finds the authors in the PDF, but not in the reference list", async () => {
    const source = await paper("\\author{Anonymous Author(s)} We study things.");
    const check = (pages: string[], info = {}) =>
      checkSubmission(
        { ...emptyRules, anonymous: true },
        source,
        pdf(pages, info),
        identityTerms("Zoé Müller, Lab42"),
      )
        .filter(({ state }) => state === "problem")
        .map(({ id }) => id);
    expect(check([text, "References\n[1] Zoe Muller. A paper."])).toEqual([]);
    expect(check([`${text} thanks to ZOE MULLER`, "References"])).toEqual([
      "name-Zoé Müller",
    ]);
    expect(check([`${text} Lab421 and MyLab42`])).toEqual([]);
    expect(check([text], { Author: "Zoé Müller", Creator: "LaTeX" })).toEqual([
      "info-Author",
    ]);
  });

  it("says when a paper under blind review shows its authors", async () => {
    const source = await paper("\\author{Ada Lovelace} We study things.");
    const found = checkSubmission({ ...emptyRules, anonymous: true }, source, null, [
      "Ada Lovelace",
    ]);
    expect(found.find(({ id }) => id === "authors-shown")).toMatchObject({
      state: "problem",
      file: "main.tex",
      line: 3,
    });
  });

  it("calls a rule met only with a passage from the paper", async () => {
    const findings = await judgeOtherRules(
      ["State the limitations", "Use blue ink", "No appendix"],
      await paper("Our study has clear limitations in its sample."),
      run({
        rules: [
          {
            id: 1,
            state: "met",
            quote: "Our study has clear limitations",
            reason: "r",
          },
          { id: 2, state: "met", quote: "printed in blue ink everywhere" },
        ],
      }),
      9000,
    );
    expect(findings.map(({ state }) => state)).toEqual(["ok", "look", "look"]);
  });
});

describe("data and code", () => {
  it("finds the paper's own links and its promises", async () => {
    const { links, promises } = findArtifacts(
      await paper(
        [
          "We build on PyTorch\\footnote{\\url{https://github.com/pytorch/pytorch}}.",
          "Our code is at \\url{https://github.com/me/tool\\_x}.",
          "The data will be made publicly available upon acceptance.",
          "Read https://example.org/news for more.",
          "% \\url{https://github.com/old/secret}",
        ].join("\n"),
      ),
    );
    expect(links.map(({ url, own }) => [url, own])).toEqual([
      ["https://github.com/me/tool_x", true],
      ["https://github.com/pytorch/pytorch", false],
    ]);
    expect(promises).toHaveLength(1);
    expect(promises[0]).toMatchObject({ line: 5 });
  });
});

describe("answers to reviewers", () => {
  const item: RebuttalItem = {
    id: "1",
    reviewerComment: "Add a baseline and fix the typo.",
    authorComment: "We added the baseline BM25 in Section 4.",
    modificationMade: "",
  };
  it("looks up claimed changes in the paper and keeps the verdict consistent", async () => {
    const result = await reviewAnswer(
      item,
      await paper("\\section{Results} We compare with the baseline BM25 here."),
      run({
        addressed: "yes",
        missing: ["The typo"],
        confidence: "very high",
        changes: [
          { claim: "BM25 added", quote: "We compare with the baseline BM25" },
          { claim: "Table 3 added", quote: "Table 3 shows the new baseline" },
        ],
        betterAnswer: "Thank you.",
      }),
      9000,
    );
    expect(result).toMatchObject({
      addressed: "partly",
      confidence: "low",
      about: feedbackSubject(item),
    });
    expect(result.changes.map(({ quote }) => Boolean(quote))).toEqual([true, false]);
  });
});

it("turns a version's name into a tag Git accepts", () => {
  expect(versionTag("After rebuttal (ICSE'27)")).toBe("after-rebuttal-icse-27");
  expect(versionTag("v1.0")).toBe("v1.0");
  expect(versionTag("Révision ..")).toBe("revision");
  expect(versionTag("???")).toBe("");
});
