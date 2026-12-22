import { describe, expect, it } from "vitest";
import { familyNames, matchAuthors, titleSimilarity } from "./scholarlyMatching";

describe("titleSimilarity", () => {
  it.each([
    ["{BERT}: Pre-training of {T}ransformers", "BERT: Pretraining of Transformers"],
    ["Attention Is All You Need", "Attention is all you need"],
    [String.raw`Schr{\"o}dinger's \emph{cat}`, "Schrödinger’s cat"],
    ["A <i>new</i> method", "A new method"],
    ["Bad science", "RETRACTED: Bad science"],
    ["深度学习", "深度学习"],
  ])("sees %j and %j as one title", (a, b) => {
    expect(titleSimilarity(a, b)).toBe(1);
  });

  it("allows for a plural and a missing subtitle", () => {
    expect(titleSimilarity("Random forest", "Random Forests")).toBe(1);
    expect(titleSimilarity("BERT", "BERT: Pre-training of Transformers")).toBe(0.8);
  });

  it("tells related titles apart", () => {
    expect(titleSimilarity("Graph networks", "A history of pizza dough")).toBe(0);
    expect(titleSimilarity("Graph networks for text", "Graph coloring")).toBeLessThan(
      0.75,
    );
    expect(titleSimilarity(undefined, "Anything")).toBe(0);
    expect(titleSimilarity("???", "Anything")).toBe(0);
  });
});

describe("matchAuthors", () => {
  const paper = {
    authors: ["Jürgen Müller", "Łukasz Kaiser", "Laurens van der Maaten", "Wei Zhang"],
  };

  it.each([
    String.raw`M{\"u}ller, J. and Kaiser, {\L}ukasz`,
    "Mueller, Jurgen and van der Maaten, L.",
    "Laurens van der Maaten and Zhang Wei",
    "Müller, Jürgen and others",
  ])("recognises %j", (field) => {
    expect(matchAuthors(field, paper)).toEqual({ share: 1, missing: [], known: true });
  });

  it("names the authors who are not on the record", () => {
    expect(matchAuthors("Kaiser, L. and Rivera, Ana", paper)).toEqual({
      share: 0.5,
      missing: ["Rivera, Ana"],
      known: true,
    });
  });

  it("cannot judge without names on both sides", () => {
    expect(matchAuthors(undefined, paper).known).toBe(false);
    expect(matchAuthors("Kaiser, L.", { authors: [] }).known).toBe(false);
  });

  it("does not call a collaboration wrong when the record lists its people", () => {
    expect(matchAuthors("{ATLAS Collaboration}", paper).known).toBe(false);
    expect(
      matchAuthors("The ATLAS Collaboration", { authors: ["ATLAS Collaboration"] })
        .share,
    ).toBe(1);
  });

  it("judges only the first author when the record is cut short", () => {
    const long = { ...paper, moreAuthors: true };
    expect(matchAuthors("Müller, J. and Rivera, Ana", long).share).toBe(1);
    expect(matchAuthors("Rivera, Ana and Müller, J.", long).share).toBe(0);
  });
});

describe("familyNames", () => {
  it("reads both orders and keeps a group's name whole", () => {
    expect(
      familyNames(
        "Ana Rivera and van der Maaten, Laurens and {Research and Development} and others",
      ),
    ).toEqual(["rivera", "maaten", "research and development"]);
  });
});
