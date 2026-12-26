import { describe, expect, it } from "vitest";
import { analyzeNotation } from "../notationManager";
import { messages, paper, words } from "./paperFixture";

const symbols = (math: string) => analyzeNotation(math).map((item) => item.symbol);

it.each([
  ["$x_i + y$", ["x_i", "y"]],
  ["$\\mathcal{L}(\\theta)$", ["\\mathcal{L}", "\\theta"]],
  ["$R_{\\text{int}}$", ["R_int"]],
  ["\\[ \\frac{a}{b} \\]", ["a", "b"]],
  ["\\begin{align*} c &= d \\end{align*}", ["c", "d"]],
  ["$\\text{if } \\mathrm{max}$", []],
  ["costs \\$5 and x", []],
])("reads the symbols of %s", (math, expected) => {
  expect(symbols(math)).toEqual(expected);
});

it("tells $\\mathcal{X}$ from $\\mathbb{X}$, and x from x_i", () => {
  const all = analyzeNotation("$\\mathcal{X}, \\mathbb{X}, x, x_i, X$");
  expect(all).toHaveLength(5);
  expect(all.every((item) => item.similarSymbols.length === 0)).toBe(true);
});

it("reports two shapes of one letter, once", () => {
  expect(
    messages(paper({ body: "Let $\\epsilon$ and $\\varepsilon$ be small." })),
  ).toEqual(["Both $\\epsilon$ and $\\varepsilon$ are used"]);
});

it.each([
  ["Let $x$ denote the sleep time. Then $x$ denotes the number of people.", 1],
  ["Let $x$ denote the sleep time. Then $x$ denotes the time asleep.", 0],
  ["Let $x$ be a point. Later, let $x$ be a line.", 0],
  ["Let $x_1$ denote the sleep time. Then $x_2$ denotes the number of people.", 0],
])("one symbol with two meanings: %s", (body, count) => {
  expect(
    messages(paper({ body })).filter((message) => /two different/.test(message)),
  ).toHaveLength(count);
});

describe("symbols that are never introduced", () => {
  const far = "Rain falls. ".repeat(30);
  it("reports one used several times without any introduction", () => {
    expect(messages(paper({ body: `${far}$q$ ${far} $q$ ${far}` }))).toEqual([
      "$q$ may never be introduced",
    ]);
  });
  it("accepts an introduction near any use", () => {
    expect(
      messages(paper({ body: `${far}$q$ ${far} where $q$ is the rate. ${far}` })),
    ).toEqual([]);
  });
  it("is off unless asked for", () => {
    expect(
      messages(paper({ body: `${words(20)} $q$ $q$` }), {
        detectUndefinedNotation: false,
      }),
    ).toEqual([]);
  });
});
