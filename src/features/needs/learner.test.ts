import { beforeEach, describe, expect, it } from "vitest";
import { paperClues } from "./clues";
import {
  forgetLearned,
  learned,
  learnedSize,
  learnFrom,
  leaning,
  leaningWords,
  readLearned,
} from "./learner";

const paper = (title: string, because: string, venue = "arXiv") =>
  paperClues({ title, because, venue, authors: ["A. Someone"] });
const liked = (n: number) =>
  paper(`Automated code review with agents ${n}`, "code review");
const disliked = (n: number) =>
  paper(`Blockchain contracts and markets ${n}`, "smart contracts");
const teach = (times: number) => {
  for (let n = 0; n < times; n += 1) {
    learnFrom(liked(n), true);
    learnFrom(disliked(n), false, 2);
  }
};

beforeEach(() => {
  localStorage.clear();
  learned.forget();
});

describe("the small model", () => {
  it("knows nothing at first", () => {
    expect(leaning(liked(1))).toBe(0);
  });

  it("is careful after one sign, and clearer after more", () => {
    learnFrom(liked(1), true);
    const first = leaning(liked(2));
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(0.15);
    teach(12);
    expect(leaning(liked(99))).toBeGreaterThan(0.3);
    expect(leaning(disliked(99))).toBeLessThan(-0.3);
    expect(leaning(paper("Whales of the Atlantic", "marine life"))).toBeLessThan(0.3);
  });

  it("follows someone who changes their mind", () => {
    teach(12);
    for (let n = 0; n < 40; n += 1) learnFrom(disliked(n), true);
    expect(leaning(disliked(99))).toBeGreaterThan(0.1);
  });

  it("stays far below 4 MB, however long it learns", () => {
    for (let n = 0; n < 1000; n += 1)
      learnFrom(
        paper(
          `Long title number ${n} about testing large language models in ${n * 7}`,
          "testing",
        ),
        n % 3 > 0,
      );
    expect(learnedSize(learned.get())).toBeLessThan(120_000);
    expect(learned.get().examples).toHaveLength(240);
  });

  it("is the same after a restart", () => {
    teach(5);
    const before = leaning(liked(50));
    learned.forget();
    expect(leaning(liked(50))).toBeCloseTo(before, 3);
  });

  it("learns again from its examples when an update reads clues in another way", () => {
    teach(12);
    const old = JSON.parse(localStorage.getItem("latexdo.learned")!);
    const updated = readLearned({ ...old, version: 0, weights: "of another kind" });
    expect(leaning(liked(99), updated)).toBeCloseTo(leaning(liked(99)), 2);
    expect(leaning(disliked(99), updated)).toBeLessThan(-0.3);
    const damaged = readLearned({ ...old, weights: "???" });
    expect(leaning(liked(99), damaged)).toBeGreaterThan(0.3);
  });

  it("starts afresh from what is no memory at all", () => {
    for (const stored of [null, 3, "x", { examples: [{ clues: 1 }] }])
      expect(readLearned(stored).seen).toBe(0);
  });

  it("can say what it learned, and forget it", () => {
    teach(8);
    const { more, less } = leaningWords(learned.get());
    expect(more).toContain("code review");
    expect(less).toContain("smart contract".concat("s"));
    forgetLearned();
    expect(leaning(liked(1))).toBe(0);
    expect(JSON.parse(localStorage.getItem("latexdo.learned")!).examples).toEqual([]);
  });
});
