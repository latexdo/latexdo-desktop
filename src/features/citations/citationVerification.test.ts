import { afterEach, describe, expect, it, vi } from "vitest";
import type { CitationEntry } from "../../latex/latexIndex";
import {
  __test,
  citationVerificationLabel,
  citationVerificationMarkdown,
  entryDoi,
  peekCachedVerification,
  verifyCitation,
  verifyCitationCached,
  verifyCitations,
} from "./citationVerification";

const { verificationCache, verificationInFlight } = __test;

function entry(partial: Partial<CitationEntry> & { key: string }): CitationEntry {
  return {
    type: "article",
    sourceFile: "refs.bib",
    ...partial,
  };
}

const smithEntry = entry({
  key: "smith2020",
  author: "Smith, Jane and Doe, John",
  title: "Graph neural networks for citation recommendation",
  journal: "Journal of Machine Learning Research",
  year: "2020",
  doi: "10.1000/local",
});

interface Paper {
  title: string;
  authors: string[];
  year: number;
  doi: string;
  retracted?: boolean;
}

const smith: Paper = {
  title: "Graph neural networks for citation recommendation",
  authors: ["Jane Smith", "John Doe"],
  year: 2020,
  doi: "10.1000/local",
};
const pizza: Paper = {
  title: "A history of pizza dough",
  authors: ["Carl Chef"],
  year: 2000,
  doi: "10.7777/pizza",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

const names = (paper: Paper) =>
  paper.authors.map((author) => ({
    given: author.split(" ")[0],
    family: author.split(" ")[1],
  }));

const crossrefItem = (paper: Paper) => ({
  DOI: paper.doi,
  title: [paper.title],
  author: names(paper),
  issued: { "date-parts": [[paper.year]] },
  ...(paper.retracted ? { "updated-by": [{ type: "retraction" }] } : {}),
});

const dataCiteItem = (paper: Paper) => ({
  attributes: {
    doi: paper.doi,
    titles: [{ title: paper.title }],
    creators: names(paper).map(({ given, family }) => ({
      givenName: given,
      familyName: family,
    })),
    publicationYear: paper.year,
    publisher: "arXiv",
  },
});

const openAlexItem = (paper: Paper) => ({
  display_name: paper.title,
  doi: `https://doi.org/${paper.doi}`,
  publication_year: paper.year,
  is_retracted: paper.retracted ?? false,
  authorships: paper.authors.map((author) => ({ author: { display_name: author } })),
});

/** The four services, holding the given papers. A null one is out of order. */
function services({
  crossref = [],
  dataCite = [],
  openAlex = [],
  otherDois = [],
}: {
  crossref?: Paper[] | null;
  dataCite?: Paper[] | null;
  openAlex?: Paper[] | null;
  /** DOIs of agencies whose records nobody here holds. */
  otherDois?: string[] | null;
} = {}) {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    const last = decodeURIComponent(url.pathname.split("/").pop()!);
    const isLookup = last.startsWith("10.");
    if (url.hostname === "doi.org") {
      if (!otherDois) return json({}, 503);
      const known = [...(crossref ?? []), ...(dataCite ?? [])].map(({ doi }) => doi);
      return [...known, ...otherDois].includes(last)
        ? json({ responseCode: 1 })
        : json({ responseCode: 100 }, 404);
    }
    const papers =
      url.hostname === "api.crossref.org"
        ? crossref
        : url.hostname === "api.datacite.org"
          ? dataCite
          : openAlex;
    if (!papers) return json({}, 503);
    const paper = papers.find(({ doi }) => doi === last);
    if (isLookup && !paper) return json({}, 404);
    if (url.hostname === "api.crossref.org") {
      return json({
        message: isLookup ? crossrefItem(paper!) : { items: papers.map(crossrefItem) },
      });
    }
    if (url.hostname === "api.datacite.org") {
      return json({ data: isLookup ? dataCiteItem(paper!) : papers.map(dataCiteItem) });
    }
    return json({ results: papers.map(openAlexItem) });
  });
}

type Services = ReturnType<typeof services>;
const check = (item: CitationEntry, fetcher: Services) =>
  verifyCitation(item, {
    fetcher: fetcher as unknown as typeof fetch,
    retryDelayMs: 0,
  });
const hosts = (fetcher: Services) =>
  fetcher.mock.calls.map(([input]) => new URL(String(input)).hostname);

const invented = {
  title: "Quantum folding for citation integrity in transformers",
  author: "Rivera, Ana and Osei, Kofi",
  year: "2023",
};

describe("citation verification", () => {
  afterEach(() => {
    verificationCache.clear();
    verificationInFlight.clear();
    vi.restoreAllMocks();
  });

  it("verifies an entry whose DOI, title and authors agree, with one request", async () => {
    const fetcher = services({ crossref: [smith] });
    const result = await check(smithEntry, fetcher);
    expect(result).toMatchObject({
      status: "verified",
      checks: { doi: "matched", title: 1, author: 1, year: "matched" },
      providers: ["Crossref"],
    });
    expect(result.matches[0]).toMatchObject({ provider: "Crossref", score: 1 });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("does not trust a real DOI on an invented paper", async () => {
    const result = await check(
      entry({ key: "fake", ...invented, doi: smith.doi }),
      services({ crossref: [smith] }),
    );
    expect(result).toMatchObject({
      status: "mismatch",
      issue: "wrong-doi",
      checks: { doi: "conflict" },
    });
    expect(result.note).toContain(smith.title);
    expect(result.note).toContain("No paper with the entry's title was found");
  });

  it("gives the right DOI when the entry carries another paper's", async () => {
    const result = await check(
      { ...smithEntry, doi: pizza.doi },
      services({ crossref: [pizza, smith] }),
    );
    expect(result).toMatchObject({ status: "mismatch", issue: "wrong-doi" });
    expect(result.note).toContain("The paper's own DOI is 10.1000/local.");
    expect(result.matches[0].doi).toBe(smith.doi);
  });

  it("reports a DOI nobody registered", async () => {
    const known = await check(
      { ...smithEntry, doi: "10.9999/none" },
      services({ crossref: [smith] }),
    );
    expect(known).toMatchObject({
      status: "mismatch",
      issue: "unknown-doi",
      checks: { doi: "missing" },
    });
    expect(known.note).toContain("10.1000/local");

    const fake = await check(
      entry({ key: "fake", ...invented, doi: "10.9999/none" }),
      services({ crossref: [pizza] }),
    );
    expect(fake.issue).toBe("unknown-doi");
    expect(fake.note).toContain("may be invented");

    const untitled = await check(entry({ key: "x", doi: "10.9999/none" }), services());
    expect(untitled.issue).toBe("unknown-doi");
  });

  it("does not call a DOI invented when it only could not be read", async () => {
    const elsewhere = { ...smithEntry, doi: "10.5555/elsewhere" };
    for (const otherDois of [["10.5555/elsewhere"], null]) {
      expect(
        await check(elsewhere, services({ crossref: [smith], otherDois })),
      ).toMatchObject({ status: "probable", checks: { doi: "unavailable" } });
    }
  });

  it("finds a paper without a DOI by its title and authors", async () => {
    const { doi: _doi, ...noDoi } = smithEntry;
    const fetcher = services({ crossref: [pizza, smith] });
    expect(await check(noDoi, fetcher)).toMatchObject({
      status: "verified",
      checks: { doi: "absent" },
    });
    // The free OpenAlex searches are kept for what the others do not know.
    expect(hosts(fetcher)).toEqual(["api.crossref.org"]);
  });

  it("looks further when the first database only has a later copy", async () => {
    const { doi: _doi, ...noDoi } = smithEntry;
    const copy = { ...smith, year: 2025, doi: "10.6666/copy" };
    const result = await check(
      noDoi,
      services({ crossref: [copy], dataCite: [smith] }),
    );
    expect(result.status).toBe("verified");
    expect(result.matches[0].provider).toBe("DataCite");
  });

  it("checks an arXiv number like a DOI", async () => {
    const preprint = { ...smith, doi: "10.48550/arxiv.2001.01234" };
    const { doi: _doi, ...rest } = smithEntry;
    const fetcher = services({ dataCite: [preprint] });
    const cited = { ...rest, eprint: "2001.01234v2", archivePrefix: "arXiv" };
    expect((await check(cited, fetcher)).status).toBe("verified");
    expect(fetcher).toHaveBeenCalledTimes(1);

    const fake = await check(
      entry({ key: "f", ...invented, eprint: "2001.01234" }),
      fetcher,
    );
    expect(fake.issue).toBe("wrong-doi");
    expect(fake.note).toContain("This arXiv number belongs to another paper");
  });

  it.each([
    [{ doi: "https://doi.org/10.1/A\\_b." }, "10.1/a_b"],
    [{ url: "https://doi.org/10.1000/xyz" }, "10.1000/xyz"],
    [{ url: "https://arxiv.org/pdf/1706.03762v5" }, "10.48550/arxiv.1706.03762"],
    [{ journal: "arXiv preprint arXiv:1706.03762" }, "10.48550/arxiv.1706.03762"],
    [{ eprint: "math.GT/0309136" }, "10.48550/arxiv.math.gt/0309136"],
    [{ eprint: "1706.03762", archivePrefix: "hal" }, ""],
    [{ url: "https://example.org/2001.01234" }, ""],
  ])("reads the DOI of %j", (fields, doi) => {
    expect(entryDoi(entry({ key: "k", ...fields }))).toBe(doi);
  });

  it("reports invented authors, with and without a DOI", async () => {
    const { doi: _doi, ...noDoi } = smithEntry;
    for (const item of [smithEntry, noDoi]) {
      for (const author of [invented.author, "Smith, Jane and Rivera, Ana"]) {
        const result = await check(
          { ...item, author },
          services({ crossref: [smith] }),
        );
        expect(result).toMatchObject({ status: "mismatch", issue: "authors" });
        expect(result.note).toContain("Rivera, Ana");
      }
    }
  });

  it("does not blame the authors for sharing a common title", async () => {
    const result = await check(
      entry({ key: "i", title: "Introduction", author: "Rivera, Ana", year: "2020" }),
      services({ crossref: [{ ...pizza, title: "Introduction" }] }),
    );
    expect(result.status).toBe("unverified");
    expect(result.note).toContain("none by these authors");
  });

  it("warns about a retracted paper, found by DOI or by title", async () => {
    const gone = { ...smith, title: `RETRACTED: ${smith.title}`, retracted: true };
    const { doi: _doi, ...noDoi } = smithEntry;
    expect((await check(smithEntry, services({ crossref: [gone] }))).status).toBe(
      "retracted",
    );
    expect(
      (await check(noDoi, services({ openAlex: [{ ...smith, retracted: true }] })))
        .status,
    ).toBe("retracted");
  });

  it("says what is doubtful about a likely match", async () => {
    const found = services({ crossref: [smith] });
    const year = await check({ ...smithEntry, year: "2011" }, found);
    expect(year).toMatchObject({ status: "probable", checks: { year: "unmatched" } });
    expect(year.note).toBe("The year on record is 2020.");

    const title = await check(
      { ...smithEntry, title: "Graph neural networks for citation and recommendation" },
      found,
    );
    expect(title.status).toBe("verified");
    const changed = await check(
      { ...smithEntry, title: "Neural networks for citation recommendation tasks" },
      found,
    );
    expect(changed.note).toContain("The title on record is");

    const nobody = await check({ ...smithEntry, author: undefined }, found);
    expect(nobody.note).toBe("The entry names no authors to compare.");

    const untitled = await check(entry({ key: "u", doi: smith.doi }), found);
    expect(untitled).toMatchObject({ status: "probable" });
    expect(untitled.note).toContain("The entry has no title");
  });

  it("reports what nobody knows as not found, and an outage as an outage", async () => {
    const unknown = entry({ key: "n", ...invented });
    expect((await check(unknown, services({ crossref: [pizza] }))).status).toBe(
      "unverified",
    );
    // OpenAlex still answers, but Crossref holds most papers.
    const down = await check(unknown, services({ crossref: null, openAlex: [pizza] }));
    expect(down).toMatchObject({ status: "error" });
    expect(down.error).toContain("Crossref");
    expect((await check(entry({ key: "empty" }), services())).status).toBe(
      "unverified",
    );
  });

  it("asks OpenAlex for a DOI when Crossref is down", async () => {
    const result = await check(
      smithEntry,
      services({ crossref: null, openAlex: [smith] }),
    );
    expect(result).toMatchObject({
      status: "verified",
      providers: ["DataCite", "OpenAlex"],
    });
  });

  it("stops when the person stops it", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      verifyCitation(smithEntry, {
        signal: controller.signal,
        fetcher: vi.fn(async () => {
          throw new DOMException("stop", "AbortError");
        }) as unknown as typeof fetch,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
  });

  it("caches an answer until any compared part of the entry changes", async () => {
    const fetcher = services({ crossref: [smith] });
    const options = { fetcher: fetcher as unknown as typeof fetch };
    const first = await verifyCitationCached(smithEntry, options);
    expect(await verifyCitationCached({ ...smithEntry }, options)).toBe(first);
    expect(peekCachedVerification(smithEntry)).toBe(first);

    const corrected = { ...smithEntry, author: invented.author };
    expect(peekCachedVerification(corrected)).toBeUndefined();
    expect((await verifyCitationCached(corrected, options)).issue).toBe("authors");
  });

  it("shares one check between concurrent calls and bounds a batch", async () => {
    let active = 0;
    let most = 0;
    const inner = services({ crossref: [smith] });
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      most = Math.max(most, (active += 1));
      await new Promise((resolve) => setTimeout(resolve, 2));
      active -= 1;
      return inner(input);
    }) as unknown as typeof fetch;
    const a = verifyCitationCached(smithEntry, { fetcher });
    const b = verifyCitationCached(smithEntry, { fetcher });
    expect(await a).toBe(await b);
    expect(fetcher).toHaveBeenCalledTimes(1);

    const batch = Array.from({ length: 7 }, (_, i) => ({
      ...smithEntry,
      key: `k${i}`,
    }));
    const results = await verifyCitations(batch, { fetcher });
    expect(results.size).toBe(7);
    expect(most).toBeLessThanOrEqual(__test.verificationConcurrency);
  });

  it("names every outcome", () => {
    expect(
      (
        [
          ["verified"],
          ["probable"],
          ["retracted"],
          ["unverified"],
          ["error"],
          ["mismatch", "authors"],
          ["mismatch", "unknown-doi"],
          ["mismatch", "wrong-doi"],
        ] as const
      ).map(([status, issue]) => citationVerificationLabel({ status, issue })),
    ).toEqual([
      "Verified",
      "Likely",
      "Retracted",
      "Not found",
      "Not checked",
      "Wrong authors",
      "DOI does not exist",
      "Wrong DOI",
    ]);
  });

  it("shows the note as plain text, whatever it quotes", () => {
    const text = citationVerificationMarkdown(smithEntry, {
      status: "mismatch",
      issue: "wrong-doi",
      note: "This DOI belongs to [another](command:x) paper.",
      entry: smithEntry,
      matches: [],
      checks: { doi: "conflict", title: 0, author: 0, year: "unknown" },
      providers: ["Crossref"],
      verifiedAt: Date.now(),
    });
    expect(text).toContain(
      "\u26A0\uFE0E **Wrong DOI.** This DOI belongs to another(command:x) paper.",
    );
  });

  it("renders markdown without a cached verification and with each status", () => {
    expect(citationVerificationMarkdown(smithEntry)).toContain("Checking…");
    expect(citationVerificationMarkdown(smithEntry)).toContain("**Author:**");

    expect(
      citationVerificationMarkdown(smithEntry, {
        status: "verified",
        entry: smithEntry,
        matches: [
          {
            provider: "Crossref",
            title: "Graph neural networks for citation recommendation",
            authors: ["Jane Smith"],
            year: 2020,
            venue: "Journal of Machine Learning Research",
            url: "https://doi.org/10.1000/local",
            score: 1,
          },
        ],
        checks: { doi: "matched", title: 1, author: 1, year: "matched" },
        providers: ["Crossref", "OpenAlex"],
        verifiedAt: Date.now(),
      }),
    ).toContain("✓");
    expect(
      citationVerificationMarkdown(smithEntry, {
        status: "verified",
        entry: smithEntry,
        matches: [
          {
            provider: "Crossref",
            title: "Graph neural networks for citation recommendation",
            authors: ["Jane Smith"],
            year: 2020,
            venue: "Journal of Machine Learning Research",
            url: "https://doi.org/10.1000/local",
            score: 1,
          },
        ],
        checks: { doi: "matched", title: 1, author: 1, year: "matched" },
        providers: ["Crossref"],
        verifiedAt: Date.now(),
      }),
    ).toContain(
      "[Graph neural networks for citation recommendation](https://doi.org/10.1000/local)",
    );
    const markdownWithoutUrl = citationVerificationMarkdown(smithEntry, {
      status: "verified",
      entry: smithEntry,
      matches: [
        {
          provider: "Crossref",
          title: "Graph neural networks for citation recommendation",
          authors: ["Jane Smith"],
          year: 2020,
          venue: "Journal of Machine Learning Research",
          score: 1,
        },
      ],
      checks: { doi: "matched", title: 1, author: 1, year: "matched" },
      providers: ["Crossref"],
      verifiedAt: Date.now(),
    });
    expect(markdownWithoutUrl).toContain(
      "**Match:** Graph neural networks for citation recommendation",
    );
    expect(markdownWithoutUrl).not.toContain("]()");
    expect(
      citationVerificationMarkdown(smithEntry, {
        status: "unverified",
        entry: smithEntry,
        matches: [],
        checks: { doi: "absent", title: 0, author: 0, year: "unknown" },
        providers: ["Crossref"],
        verifiedAt: Date.now(),
      }),
    ).toContain("? **Not found.**");
    expect(
      citationVerificationMarkdown(smithEntry, {
        status: "error",
        entry: smithEntry,
        matches: [],
        checks: { doi: "unavailable", title: 0, author: 0, year: "unknown" },
        providers: [],
        error: "Crossref: HTTP 503",
        verifiedAt: Date.now(),
      }),
    ).toContain("\u26A0\uFE0E **Not checked.** Crossref: HTTP 503");
  });
});
