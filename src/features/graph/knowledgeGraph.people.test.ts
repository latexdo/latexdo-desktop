import { describe, expect, it } from "vitest";
import type { CitationEntry } from "../../latex/latexIndex";
import { authorLastNames, buildKnowledgeGraph } from "./knowledgeGraph";

const entry = (key: string, more: Partial<CitationEntry>): CitationEntry => ({
  key,
  type: "article",
  sourceFile: "",
  ...more,
});
const linked = (a: string, b: string) =>
  buildKnowledgeGraph([entry("a", { author: a }), entry("b", { author: b })]).edges
    .length === 1;

describe("authors in the graph", () => {
  it("reads names in any script, and TeX's accents", () => {
    expect(
      authorLastNames(
        String.raw`Müller, Jörg and Łukasz Kaiser and 王伟 and Erd{\H o}s, Paul and G{\"o}del, Kurt and {\O}rsted, Hans`,
      ),
    ).toEqual(["muller", "kaiser", "王伟", "erdos", "godel", "orsted"]);
  });

  it("keeps the accents in labels", () => {
    const { nodes } = buildKnowledgeGraph([
      entry("a", { author: "Müller, Jörg", year: "2020" }),
    ]);
    expect(nodes[0].label).toBe("Müller 2020");
  });

  it.each([
    ["Smith, Alice", "Smith, A.", true],
    ["Smith, Alice", "Alice Smith", true],
    ["Smith", "Smith, Alice", true],
    ["Smith, Alice", "Smith, Bob", false],
    ["Dehghani, Morteza", "Dehghani, Mostafa", false],
    [String.raw`G{\"o}del, Kurt`, "Gödel, Kurt", true],
  ])("%s and %s: %s", (a, b, same) => {
    expect(linked(a, b)).toBe(same);
  });

  it("does not link a person's own papers just because they wrote them all", () => {
    const papers = Array.from({ length: 8 }, (_, index) =>
      entry(`p${index}`, {
        author: `Doe, Ada${index < 2 ? " and Roe, Bob" : ""}`,
        title: [
          "Cats",
          "Rivers",
          "Lasers",
          "Bread",
          "Volcanoes",
          "Chess",
          "Ink",
          "Moss",
        ][index],
      }),
    );
    // Only the two with the same co-author have something in common.
    expect(buildKnowledgeGraph(papers).edges).toMatchObject([
      { source: "p0", target: "p1", relations: ["shared-author"] },
    ]);
  });

  it("links papers on one subject by their abstracts", () => {
    const graph = buildKnowledgeGraph([
      entry("a", {
        title: "First steps",
        abstract: "Dialogue agents train soldiers with spoken virtual humans.",
      }),
      entry("b", {
        title: "A second look",
        abstract: "Spoken dialogue with virtual humans, evaluated by soldiers.",
      }),
      entry("c", {
        title: "Elsewhere",
        abstract: "Protein folding predicted from genome sequences.",
      }),
      entry("d", { title: "No abstract" }),
    ]);
    expect(graph.edges).toMatchObject([
      { source: "a", target: "b", relations: ["title-similarity"] },
    ]);
  });

  it("does not take arXiv for a shared venue", () => {
    const at = (journal: string) =>
      buildKnowledgeGraph([entry("a", { journal }), entry("b", { journal })]).edges
        .length;
    expect(at("arXiv")).toBe(0);
    expect(at("Nature")).toBe(1);
  });
});
