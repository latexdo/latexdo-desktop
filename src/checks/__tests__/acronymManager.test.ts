import { describe, expect, it } from "vitest";
import { check, messages, paper, words } from "./paperFixture";

const body = (text: string) => messages(paper({ body: text }));

describe("abbreviations that are never spelled out", () => {
  it("reports one that is used often, once, at its first use", () => {
    const text = paper({ body: "\nThe QZR is slow.\nThe QZR is old. A QZR breaks." });
    const found = check(text);
    expect(found.map((item) => item.message)).toEqual([
      '"QZR" may never be spelled out',
    ]);
    expect(text.split("\n")[found[0]!.line - 1]).toBe("The QZR is slow.");
  });

  it.each([
    ["seldom used", "The QZR is slow."],
    ["well known", "An API, an API and an API. AI, AI and AI. LLMs, LLMs and LLMs."],
    ["part of a name", "QZR-bench, QZR-Bench and QZR-bench."],
    ["a cited tool", "QZR~\\cite{q} is fast. QZR is new. QZR helps."],
    ["words in capitals", "Rain OR sun, wind OR snow, day OR night, or not."],
    ["in tables only", "\\begin{tabular}{l}QZR\\\\QZR\\\\QZR\\end{tabular}"],
    ["code and keys", "\\texttt{QZR} \\ref{QZR} $QZR$ \\label{QZR}"],
  ])("stays silent when it is %s", (_name, text) => {
    expect(body(text)).toEqual([]);
  });

  it.each([
    "A quick zone round (QZR) helps. The QZR is new. A QZR ends. QZR.",
    "Quick zone rounds (QZRs) help. The QZR is new. A QZR ends. QZR.",
    "\\emph{Quick Zone Round} (QZR) helps. The QZR is new. A QZR ends. QZR.",
    "A QZR (Quick Zone Round) helps. The QZR is new. A QZR ends. QZR.",
    "\\newacronym{q}{QZR}{quick zone round} The QZR is new. A QZR ends. QZR.",
    "The planner (QZR) helps. The QZR is new. A QZR ends. QZR.",
  ])("accepts: %s", (text) => {
    expect(body(text)).toEqual([]);
  });
});

it("reports one used before it is spelled out", () => {
  expect(body("The QZR is new. A quick zone round (QZR) helps.")).toEqual([
    '"QZR" is used before it is spelled out',
  ]);
});

describe("definitions", () => {
  const first = "A quick zone round (QZR) helps. The QZR is new.";
  it("reports a second one, but not the abstract's", () => {
    expect(body(`${first} The quick zone rounds (QZRs) end.`)).toEqual([
      '"QZR" is spelled out again',
    ]);
    const abstract = `${first} We solve a hard problem. ${words(60)}`;
    expect(messages(paper({ abstract, body: first }))).toEqual([]);
  });

  it("reports two meanings", () => {
    expect(body(`${first} A quiet zebra run (QZR) is another.`)).toEqual([
      '"QZR" stands for two different things',
    ]);
  });

  it("reports one introduced and never used, and counts plurals as use", () => {
    expect(body("A quick zone round (QZR) helps.")).toEqual([
      '"QZR" is introduced but never used',
    ]);
    expect(body("A quick zone round (QZR) helps. Many QZRs exist.")).toEqual([]);
  });
});
