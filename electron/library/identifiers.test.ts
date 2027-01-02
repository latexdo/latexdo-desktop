import { describe, expect, it } from "vitest";
import {
  cleanArxiv,
  cleanDoi,
  cleanIsbn,
  extractIdentifiers,
  identifierFromUrl,
  isbn13,
} from "./identifiers.js";

describe("cleanDoi", () => {
  it("reads DOIs from links and text, lower-cased", () => {
    expect(cleanDoi("https://doi.org/10.1038/NATURE14539")).toBe("10.1038/nature14539");
    expect(cleanDoi("doi:10.1145/3442188.3445922.")).toBe("10.1145/3442188.3445922");
    expect(cleanDoi("https://doi.org/10.1000%2Fabc")).toBe("10.1000/abc");
  });

  it("keeps balanced brackets and drops a closing one that is not its own", () => {
    expect(
      cleanDoi("10.1002/(SICI)1097-4636(199706)35:4<487::AID-JBM9>3.0.CO;2-K"),
    ).toBe("10.1002/(sici)1097-4636(199706)35:4");
    expect(cleanDoi("(see 10.1000/xyz123)")).toBe("10.1000/xyz123");
  });

  it("refuses what is not a DOI", () => {
    expect(cleanDoi("11.1000/abc")).toBe("");
    expect(cleanDoi("hello")).toBe("");
  });
});

describe("ISBNs", () => {
  it("accepts valid ISBN-10 and ISBN-13 only", () => {
    expect(cleanIsbn("0-306-40615-2")).toBe("0306406152");
    expect(cleanIsbn("978-0-306-40615-7")).toBe("9780306406157");
    expect(cleanIsbn("978-0-306-40615-8")).toBe("");
    expect(cleanIsbn("0-306-40615-3")).toBe("");
    expect(cleanIsbn("080442957X")).toBe("080442957X");
  });

  it("converts ISBN-10 to ISBN-13", () => {
    expect(isbn13("0306406152")).toBe("9780306406157");
  });
});

describe("arXiv IDs", () => {
  it("reads new and old style IDs and drops the version", () => {
    expect(cleanArxiv("arXiv:1706.03762v5")).toBe("1706.03762");
    expect(cleanArxiv("https://arxiv.org/pdf/2106.01234")).toBe("2106.01234");
    expect(cleanArxiv("arXiv:hep-th/9711200")).toBe("hep-th/9711200");
    expect(cleanArxiv("arXiv:math.GT/0309136")).toBe("math.GT/0309136");
  });

  it("rejects impossible months", () => {
    expect(cleanArxiv("arXiv:1713.01234")).toBe("");
  });
});

describe("extractIdentifiers", () => {
  it("finds every kind in mixed text, without repeats", () => {
    const found = extractIdentifiers(
      [
        "Vaswani et al., https://doi.org/10.48550/arXiv.1706.03762",
        "LeCun 2015 doi:10.1038/nature14539",
        "ISBN 978-0-262-03384-8 and again 9780262033848",
        "arXiv:2303.08774",
        "PMID: 31452104",
        "10.1038/nature14539",
      ].join("\n"),
    );
    expect(found).toEqual([
      { type: "doi", value: "10.48550/arxiv.1706.03762" },
      { type: "doi", value: "10.1038/nature14539" },
      { type: "arxiv", value: "2303.08774" },
      { type: "isbn", value: "9780262033848" },
      { type: "pmid", value: "31452104" },
    ]);
  });

  it("does not read numbers inside a DOI as an ISBN or arXiv ID", () => {
    expect(
      extractIdentifiers("10.1103/PhysRevLett.116.061102 and 10.5555/0306406152"),
    ).toEqual([
      { type: "doi", value: "10.1103/physrevlett.116.061102" },
      { type: "doi", value: "10.5555/0306406152" },
    ]);
  });

  it("takes a bare number as a PubMed ID and a bare YYMM.NNNNN as arXiv", () => {
    expect(extractIdentifiers("31452104")).toEqual([
      { type: "pmid", value: "31452104" },
    ]);
    expect(extractIdentifiers(" 2303.08774 ")).toEqual([
      { type: "arxiv", value: "2303.08774" },
    ]);
    expect(extractIdentifiers("nothing here")).toEqual([]);
  });
});

describe("identifierFromUrl", () => {
  it("recognises DOI, arXiv and PubMed addresses", () => {
    expect(identifierFromUrl("https://doi.org/10.1000/ABC")).toEqual({
      type: "doi",
      value: "10.1000/abc",
    });
    expect(identifierFromUrl("https://arxiv.org/abs/1706.03762v7")).toEqual({
      type: "arxiv",
      value: "1706.03762",
    });
    expect(identifierFromUrl("https://arxiv.org/pdf/1706.03762.pdf")).toEqual({
      type: "arxiv",
      value: "1706.03762",
    });
    expect(identifierFromUrl("https://pubmed.ncbi.nlm.nih.gov/31452104/")).toEqual({
      type: "pmid",
      value: "31452104",
    });
    expect(identifierFromUrl("https://example.org/paper")).toBeNull();
    expect(identifierFromUrl("not a url")).toBeNull();
  });
});
