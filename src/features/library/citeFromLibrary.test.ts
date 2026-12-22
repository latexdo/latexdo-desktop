import { describe, expect, it } from "vitest";
import { sanitizeItem } from "../../../electron/library/store";
import type { Item } from "../../../electron/library/types";
import {
  isPastedReference,
  planLibraryCitation,
  usesBiblatex,
} from "./citeFromLibrary";

const item = (fields: Partial<Item>): Item =>
  sanitizeItem({
    type: "article-journal",
    title: "Attention is all you need",
    creators: [{ role: "author", family: "Vaswani", given: "Ashish" }],
    date: "2017",
    citationKey: "vaswani2017",
    ...fields,
  })!;
const bib = (content: string) => [{ path: "refs.bib", content }];

describe("planLibraryCitation", () => {
  it.each([
    ["DOI", { doi: "10.1234/ab_c" }, "doi={https://doi.org/10.1234/AB\\_C}"],
    ["arXiv ID", { arxiv: "1706.03762" }, "eprint={1706.03762v5}"],
    ["title", {}, "title={{Attention} Is All You Need}, year=2017"],
  ])("reuses the paper's entry with the same %s", (_label, fields, field) => {
    expect(
      planLibraryCitation([item(fields)], bib(`@article{mykey, ${field}}`), "bibtex"),
    ).toEqual({ keys: ["mykey"], bibtex: "" });
  });

  it("matches titles written with LaTeX accents", () => {
    const plan = planLibraryCitation(
      [item({ title: "Über die Gödelschen Sätze" })],
      bib('@article{g, title={{\\"U}ber die G{\\"o}delschen S{\\"a}tze}}'),
      "bibtex",
    );
    expect(plan.keys).toEqual(["g"]);
  });

  it("adds a version with another DOI under a key that is free", () => {
    const { keys, bibtex } = planLibraryCitation(
      [item({ doi: "10.1234/new" })],
      bib(
        "@article{Vaswani2017, title={Attention is all you need}, doi={10.9999/old}}",
      ),
      "bibtex",
    );
    expect(keys).toEqual(["vaswani2017a"]);
    expect(bibtex).toContain("@article{vaswani2017a,");
  });

  it("keeps personal notes, tags and abstracts out of the paper", () => {
    const { bibtex } = planLibraryCitation(
      [item({ note: "reviewer 2?", tags: ["weak"], abstract: "Long" })],
      [],
      "bibtex",
    );
    expect(bibtex).toContain("title = {Attention is all you need}");
    expect(bibtex).not.toMatch(/reviewer|weak|Long/);
  });

  it("gives several new items distinct keys", () => {
    const { keys } = planLibraryCitation(
      [item({ doi: "10.1234/1" }), item({ doi: "10.1234/2" })],
      [],
      "bibtex",
    );
    expect(keys).toEqual(["vaswani2017", "vaswani2017a"]);
  });
});

it("writes biblatex fields only for biblatex papers", () => {
  expect(usesBiblatex(["\\usepackage[style=apa]{biblatex}"])).toBe(true);
  expect(usesBiblatex(["\\addbibresource{a.bib}"])).toBe(true);
  expect(usesBiblatex(["% \\usepackage{biblatex}\n\\usepackage{natbib}"])).toBe(false);
});

it.each([
  ["10.1038/nature14539", true],
  ["https://www.example.org/article/12", true],
  ["arXiv:1706.03762", true],
  ["1706.03762", true],
  ["PMID: 123456", true],
  ["2017", false],
  ["vaswani 2017", false],
  ["", false],
])("tells a pasted reference from a search: %s", (text, expected) => {
  expect(isPastedReference(text)).toBe(expected);
});
