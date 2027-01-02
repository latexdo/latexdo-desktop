import { describe, expect, it } from "vitest";
import {
  draftFromBibEntry,
  escapeLatex,
  itemToBibtex,
  latexToText,
  parseBibtex,
  protectCase,
} from "./bibtex.js";
import { baseCitationKey, uniqueCitationKey } from "./citekey.js";
import { draftFromCsl, itemToCsl } from "./csl.js";
import { findDuplicate } from "./duplicates.js";
import { itemToRis } from "./ris.js";
import { sanitizeItem } from "./store.js";
import { normalizeDate, parseName } from "./text.js";
import type { Item } from "./types.js";

function item(overrides: Partial<Item> = {}): Item {
  return sanitizeItem({
    id: "ABCD2345",
    type: "article-journal",
    title: "Deep learning for DNA & RNA_seq at 100% speed",
    creators: [
      { role: "author", family: "LeCun", given: "Yann" },
      { role: "author", family: "Bengio", given: "Yoshua" },
      { role: "author", family: "", given: "", literal: "The Deep Team" },
    ],
    date: "2015-05-27",
    containerTitle: "Nature",
    volume: "521",
    issue: "7553",
    pages: "436-444",
    publisher: "Springer Nature",
    doi: "10.1038/nature14539",
    url: "https://www.nature.com/articles/nature14539",
    tags: ["deep learning", "review"],
    citationKey: "lecun2015",
    ...overrides,
  })!;
}

describe("text helpers", () => {
  it("splits names in both orders and keeps particles with the family name", () => {
    expect(parseName("Doe, Jane A.")).toEqual({
      role: "author",
      family: "Doe",
      given: "Jane A.",
    });
    expect(parseName("Ludwig van Beethoven")).toEqual({
      role: "author",
      family: "van Beethoven",
      given: "Ludwig",
    });
    expect(parseName("Plato")).toEqual({ role: "author", family: "Plato", given: "" });
  });

  it("normalizes dates from many spellings", () => {
    expect(normalizeDate("2024 Mar 7")).toBe("2024-03-07");
    expect(normalizeDate("March 2024")).toBe("2024-03");
    expect(normalizeDate("7 March 2024")).toBe("2024-03-07");
    expect(normalizeDate([2020, 1])).toBe("2020-01");
    expect(normalizeDate("2019-11-05T10:00:00Z")).toBe("2019-11-05");
    expect(normalizeDate("no date")).toBe("");
  });
});

describe("BibTeX export", () => {
  it("escapes LaTeX specials and protects capitals", () => {
    expect(escapeLatex("100% R&D_x")).toBe("100\\% R\\&D\\_x");
    expect(protectCase("Deep learning for DNA and iPhone")).toBe(
      "Deep learning for {DNA} and {iPhone}",
    );
    // Styles only keep the first letter: "DNA repair" was printed "Dna repair".
    expect(protectCase("DNA repair")).toBe("{DNA} repair");
  });

  it("writes a lone brace without unbalancing the file, and reads it back", () => {
    const written = escapeLatex("the set { x of things");
    expect(written).not.toMatch(/\\[{}]/);
    expect(written.split("{").length).toBe(written.split("}").length);
    expect(latexToText(written)).toBe("the set { x of things");
    expect(latexToText(escapeLatex("all {a, b} pairs"))).toBe("all {a, b} pairs");
    expect(latexToText(escapeLatex("about ~5% of æ x"))).toBe("about ~5% of æ x");
    expect(latexToText("{Grouped} \\{kept\\}")).toBe("Grouped {kept}");
  });

  it("writes a complete @article", () => {
    const bib = itemToBibtex(item());
    expect(bib).toBe(
      [
        "@article{lecun2015,",
        "  author = {LeCun, Yann and Bengio, Yoshua and {The Deep Team}},",
        "  title = {Deep learning for {DNA} \\& {RNA\\_seq} at 100\\% speed},",
        "  journal = {Nature},",
        "  year = {2015},",
        "  month = may,",
        "  volume = {521},",
        "  number = {7553},",
        "  pages = {436--444},",
        "  publisher = {Springer Nature},",
        "  doi = {10.1038/nature14539},",
        "  url = {https://www.nature.com/articles/nature14539},",
        "  keywords = {deep learning, review}",
        "}",
        "",
      ].join("\n"),
    );
  });

  it("writes biblatex dates, journaltitle and arXiv eprints", () => {
    const bib = itemToBibtex(
      item({
        type: "preprint",
        arxiv: "1706.03762",
        doi: "",
        url: "",
        containerTitle: "",
      }),
      "biblatex",
    );
    expect(bib).toContain("@online{lecun2015,");
    expect(bib).toContain("date = {2015-05-27}");
    expect(bib).toContain("eprint = {1706.03762}");
    expect(bib).toContain("eprinttype = {arXiv}");
    expect(bib).toContain("url = {https://arxiv.org/abs/1706.03762}");
    expect(itemToBibtex(item(), "biblatex")).toContain("journaltitle = {Nature}");
  });
});

describe("BibTeX import", () => {
  const source = String.raw`
@string{nat = "Nature"}
@comment{ignored {entirely}}
@article{lecun2015,
  author = {LeCun, Yann and Bengio, Yoshua and Hinton, Geoffrey and {Google Brain}},
  title = {Deep {L}earning},
  journal = nat,
  year = 2015,
  month = may,
  volume = "521",
  pages = {436--444},
  doi = {10.1038/nature14539},
  keywords = {ai; review},
}
@inproceedings{goedel, title = "{\"U}ber formal unentscheidbare S{\"a}tze -- {\'E}tude",
  author = "G{\"o}del, Kurt", booktitle = "Proc." # " Vienna", year = {1931}}
@misc{vaswani, title={Attention Is All You Need}, eprint={1706.03762}, archivePrefix={arXiv}, author={Ashish Vaswani and others}, date={2017-06-12}}
@article{broken, title = {Unclosed
@book{knuth, title={The {\TeX}book}, author={Knuth, Donald E.}, publisher={Addison-Wesley}, isbn={0-201-13447-0}, year=1984}
`;

  it("reads entries, macros, concatenation and accents", () => {
    const entries = parseBibtex(source);
    const drafts = entries.map(draftFromBibEntry);
    const lecun = drafts.find((draft) => draft.citationKey === "lecun2015")!;
    expect(lecun).toMatchObject({
      type: "article-journal",
      title: "Deep Learning",
      containerTitle: "Nature",
      date: "2015-05",
      pages: "436–444",
      doi: "10.1038/nature14539",
      tags: ["ai", "review"],
    });
    expect(lecun.creators).toHaveLength(4);
    expect(lecun.creators?.[3]).toEqual({
      role: "author",
      family: "",
      given: "",
      literal: "Google Brain",
    });

    const godel = drafts.find((draft) => draft.citationKey === "goedel")!;
    expect(godel.title).toBe("Über formal unentscheidbare Sätze – Étude");
    expect(godel.containerTitle).toBe("Proc. Vienna");
    expect(godel.creators?.[0]).toMatchObject({ family: "Gödel", given: "Kurt" });

    const vaswani = drafts.find((draft) => draft.citationKey === "vaswani")!;
    expect(vaswani).toMatchObject({
      type: "preprint",
      arxiv: "1706.03762",
      date: "2017-06-12",
    });
    expect(vaswani.creators).toHaveLength(1);
  });

  it("skips a broken entry and keeps reading", () => {
    const keys = parseBibtex(source).map((entry) => entry.key);
    expect(keys).toContain("knuth");
    expect(
      draftFromBibEntry(parseBibtex(source).find((entry) => entry.key === "knuth")!),
    ).toMatchObject({
      type: "book",
      isbn: "0201134470",
    });
  });

  it("round-trips its own export", () => {
    const original = item();
    const [entry] = parseBibtex(itemToBibtex(original));
    const draft = draftFromBibEntry(entry);
    expect(draft).toMatchObject({
      title: original.title,
      containerTitle: "Nature",
      date: "2015-05",
      pages: "436–444",
      doi: original.doi,
      url: original.url,
      citationKey: "lecun2015",
    });
    expect(draft.creators).toEqual(original.creators);
  });

  it("turns LaTeX into text", () => {
    expect(
      latexToText(String.raw`Erd\H{o}s and Pr\"{u}fer, \emph{et al.}~--- {\o}re`),
    ).toBe("Erdős and Prüfer, et al. — øre");
  });
});

describe("CSL-JSON", () => {
  it("maps a Crossref record", () => {
    const draft = draftFromCsl({
      type: "proceedings-article",
      title: ["Attention"],
      subtitle: ["all you need"],
      author: [{ given: "Ashish", family: "Vaswani" }, { name: "OpenAI" }],
      issued: { "date-parts": [[2017, 12]] },
      "container-title": ["NeurIPS"],
      page: "5998-6008",
      DOI: "10.5555/3295222.3295349",
      abstract:
        "<jats:p>The dominant <jats:italic>sequence</jats:italic> models</jats:p>",
      link: [
        {
          URL: "https://example.org/a.pdf",
          "content-type": "application/pdf",
          "intended-application": "text-mining",
        },
        {
          URL: "https://example.org/b.pdf",
          "content-type": "application/pdf",
          "intended-application": "similarity-checking",
        },
      ],
    });
    expect(draft).toMatchObject({
      type: "paper-conference",
      title: "Attention: all you need",
      date: "2017-12",
      containerTitle: "NeurIPS",
      pages: "5998–6008",
      abstract: "The dominant sequence models",
      pdfUrls: [{ url: "https://example.org/a.pdf", source: "doi" }],
    });
    expect(draft.creators).toEqual([
      { role: "author", family: "Vaswani", given: "Ashish" },
      { role: "author", family: "", given: "", literal: "OpenAI" },
    ]);
  });

  it("uses a CSL id as the key only when it looks like one", () => {
    expect(
      draftFromCsl({ id: "https://doi.org/10.5281/zenodo.1", title: "x" }).citationKey,
    ).toBe("");
    expect(draftFromCsl({ id: "doe2020", title: "x" }).citationKey).toBe("doe2020");
    expect(
      draftFromCsl({ id: "1234", "citation-key": "roe:2021", title: "x" }).citationKey,
    ).toBe("roe:2021");
  });

  it("exports and reads back", () => {
    const csl = itemToCsl(item());
    expect(csl).toMatchObject({
      id: "lecun2015",
      type: "article-journal",
      page: "436–444",
    });
    expect(draftFromCsl(csl)).toMatchObject({ title: item().title, doi: item().doi });
  });
});

describe("RIS", () => {
  it("writes tagged lines with CRLF", () => {
    const ris = itemToRis(item());
    expect(ris.startsWith("TY  - JOUR\r\nAU  - LeCun, Yann\r\n")).toBe(true);
    expect(ris).toContain("SP  - 436\r\nEP  - 444");
    expect(ris).toContain("DA  - 2015/05/27/");
    expect(ris.endsWith("ER  - \r\n")).toBe(true);
  });
});

describe("citation keys", () => {
  it("builds keys from author, year and title", () => {
    const entry = {
      creators: [{ role: "author" as const, family: "Gödel", given: "Kurt" }],
      title: "On the formally undecidable",
      date: "1931",
    };
    expect(baseCitationKey(entry)).toBe("godel1931");
    expect(baseCitationKey(entry, "authorYearTitle")).toBe("godel1931Formally");
    expect(baseCitationKey(entry, "authorTitleYear")).toBe("godelFormally1931");
    expect(
      baseCitationKey({ creators: [], title: "The Anonymous Work", date: "" }),
    ).toBe("anonymous");
  });

  it("adds letters when a key is taken", () => {
    const taken = new Set(["doe2020", "doe2020a"]);
    expect(uniqueCitationKey("doe2020", taken)).toBe("doe2020b");
    expect(uniqueCitationKey("roe2020", taken)).toBe("roe2020");
    const many = new Set([
      "k",
      ...Array.from(
        { length: 26 },
        (_v, index) => `k${String.fromCharCode(97 + index)}`,
      ),
    ]);
    expect(uniqueCitationKey("k", many)).toBe("kaa");
  });
});

describe("duplicates", () => {
  it("matches by identifier, then by title and year", () => {
    const library = [
      item(),
      item({
        id: "WXYZ2345",
        doi: "",
        title: "A Long Enough Title Here",
        date: "2020",
      }),
    ];
    expect(findDuplicate(library, { title: "x", doi: "10.1038/NATURE14539" })?.id).toBe(
      "ABCD2345",
    );
    expect(
      findDuplicate(library, { title: "A long enough title here!", date: "2020-01" })
        ?.id,
    ).toBe("WXYZ2345");
    expect(
      findDuplicate(library, { title: "A long enough title here", date: "2021" }),
    ).toBeNull();
    expect(
      findDuplicate([{ ...library[0], deleted: true }], {
        title: "x",
        doi: "10.1038/nature14539",
      }),
    ).toBeNull();
  });
});
