// Lists of papers from ORCID, arXiv, HAL, Zotero and links, on a fake network.
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Http } from "./http.js";
import { Library } from "./library.js";
import { orcidId } from "./sources.js";
import { LibraryStore } from "./store.js";

const atom = (...papers: Array<[id: string, title: string]>) =>
  `<feed xmlns:opensearch="x"><title>Ada Doe's articles on arXiv</title>
  <opensearch:totalResults>${papers.length + 300}</opensearch:totalResults>${papers
    .map(
      ([
        id,
        title,
      ]) => `<entry><id>http://arxiv.org/abs/${id}v1</id><title>${title}</title>
  <published>2024-01-02T00:00:00Z</published><author><name>Ada Doe</name></author>
  <link title="pdf" href="http://arxiv.org/pdf/${id}v1"/></entry>`,
    )
    .join("")}</feed>`;
const bib = (key: string, title: string) =>
  `@article{${key}, title = {${title}}, author = {Doe, Ada}, year = {2021}}\n`;
const work = (code: number, title: string, ids: Array<[string, string, string?]>) => ({
  "work-summary": [
    {
      "put-code": code,
      title: { title: { value: title } },
      type: "journal-article",
      "publication-date": { year: { value: "2020" }, month: { value: "03" } },
      "journal-title": { value: "Journal of Tests" },
      "external-ids": {
        "external-id": ids.map(([type, value, relation = "self"]) => ({
          "external-id-type": type,
          "external-id-value": value,
          "external-id-relationship": relation,
        })),
      },
    },
  ],
});

let directory: string;
let store: LibraryStore;
let library: Library;
let calls: string[];
let answers: Record<string, unknown>;
let findPdfOnAdd: boolean;

beforeEach(async () => {
  directory = await mkdtemp(path.join(os.tmpdir(), "library-sources-"));
  store = new LibraryStore({ directory });
  await store.load();
  calls = [];
  answers = {};
  findPdfOnAdd = true;
  library = new Library({
    store,
    arxivPause: 0,
    settings: () => ({
      pdfMode: "link",
      findPdfOnAdd,
      contactEmail: "",
      citationKeyPattern: "authorYear",
    }),
    http: new Http({
      userAgent: "test",
      fetch: (async (input: string | URL) => {
        const url = decodeURIComponent(String(input)).replace(/\+/g, " ");
        calls.push(url);
        const match = Object.entries(answers).find(([start]) => url.startsWith(start));
        if (!match) return new Response("", { status: 404 });
        const [, answer] = match;
        if (typeof answer === "number") return new Response("", { status: answer });
        return typeof answer === "string"
          ? new Response(answer)
          : Response.json(answer);
      }) as typeof fetch,
    }),
  });
});
afterEach(() => rm(directory, { recursive: true, force: true }));

const all = (listing: { entries: unknown[] }) => listing.entries.map((_, i) => i);
const saved = () => store.snapshot().items;

describe("an ORCID record", () => {
  const id = "0000-0002-1825-0097";
  const base = `https://pub.orcid.org/v3.0/${id}`;
  beforeEach(() => {
    answers = {
      [`${base}/works/`]: {
        bulk: [
          {
            work: {
              "put-code": 4,
              contributors: { contributor: [{ "credit-name": { value: "Ada Doe" } }] },
            },
          },
        ],
      },
      [`${base}/works`]: {
        group: [
          work(1, "Known to Crossref", [
            ["issn", "0264-3561", "part-of"],
            ["doi", "10.1234/one"],
          ]),
          work(2, "A preprint", [["doi", "10.48550/arXiv.2401.00001"]]),
          work(3, "Known to another registry", [["doi", "10.5281/three"]]),
          work(4, "Known to nobody", []),
          work(5, "The same preprint", [["doi", "10.48550/arXiv.2401.00001"]]),
          { "work-summary": [] },
        ],
      },
      [`${base}/personal-details`]: {
        name: { "given-names": { value: "Ada" }, "family-name": { value: "Doe" } },
      },
      "https://api.crossref.org/works?rows": {
        message: {
          items: [
            {
              DOI: "10.1234/ONE",
              type: "journal-article",
              title: ["Known to Crossref"],
              author: [{ family: "Doe", given: "Ada" }],
              volume: "7",
              issued: { "date-parts": [[2020]] },
            },
          ],
        },
      },
      "https://doi.org/10.5281/three": {
        title: "Known to another registry",
        author: [{ family: "Roe", given: "Bo" }],
      },
      "https://export.arxiv.org/api/query?id_list=2401.00001": atom([
        "2401.00001",
        "A preprint",
      ]),
    };
  });

  it("lists the works once, then saves the chosen ones with full details", async () => {
    const listing = await library.sources.list(`https://orcid.org/${id}`, "link");
    expect(listing).toMatchObject({ name: "Ada Doe", service: "ORCID", total: 4 });
    expect(listing.entries[0]).toEqual({
      title: "Known to Crossref",
      authors: "",
      year: "2020",
      venue: "Journal of Tests",
      itemId: null,
    });
    const folder = await store.createCollection("Mine", null);
    expect(
      await library.sources.add(listing.id, [...all(listing), 0, 99], folder.id),
    ).toEqual({ added: 4, duplicates: 0, failed: 0 });
    const byTitle = Object.fromEntries(saved().map((item) => [item.title, item]));
    expect(byTitle["Known to Crossref"]).toMatchObject({
      volume: "7",
      source: "Crossref",
    });
    expect(byTitle["A preprint"]).toMatchObject({
      arxiv: "2401.00001",
      attachments: [{ kind: "link", url: "https://arxiv.org/pdf/2401.00001v1" }],
    });
    expect(byTitle["Known to another registry"].creators[0].family).toBe("Roe");
    expect(byTitle["Known to nobody"]).toMatchObject({
      creators: [{ family: "Doe", given: "Ada" }],
      containerTitle: "Journal of Tests",
      date: "2020-03",
    });
    expect(saved().every((item) => item.collections[0] === folder.id)).toBe(true);

    // Looked up again later, only what is new is left to add.
    const again = await library.sources.list(id, "orcid");
    expect(again.entries.every((entry) => entry.itemId)).toBe(true);
    calls = [];
    expect(await library.sources.add(again.id, all(again), null)).toMatchObject({
      added: 0,
      duplicates: 4,
    });
    expect(calls).toEqual([]);
  });

  it("keeps what ORCID says when no registry answers", async () => {
    answers = { [`${base}/works`]: answers[`${base}/works`] };
    const listing = await library.sources.list(id, "orcid");
    expect(listing.name).toBe(id);
    await library.sources.add(listing.id, all(listing), null);
    expect(saved()).toHaveLength(4);
    expect(saved().every((item) => item.date === "2020-03")).toBe(true);
  });

  it("explains a wrong iD, an unknown one, and an empty record", async () => {
    expect(orcidId("0000-0002-9079-593X")).toBe("0000-0002-9079-593X");
    await expect(library.sources.list("0000-0002-1825-0098", "orcid")).rejects.toThrow(
      "not a valid ORCID iD",
    );
    await expect(library.sources.list("Ada", "orcid")).rejects.toThrow("looks like");
    answers = { [`${base}/works`]: { group: [] } };
    await expect(library.sources.list(id, "orcid")).rejects.toThrow("lists no papers");
    answers = {};
    await expect(library.sources.list(id, "orcid")).rejects.toThrow("no public ORCID");
    answers = { [`${base}/works`]: 500 };
    await expect(library.sources.list(id, "orcid")).rejects.toThrow("HTTP 500");
  });
});

describe("arXiv", () => {
  beforeEach(() => {
    answers = {
      "https://export.arxiv.org/": atom(["2401.00001", "One"], ["2401.00002", "Two"]),
      "https://arxiv.org/a/doe_a_1.atom": atom(["2401.00003", "Three"]),
    };
  });
  it.each([
    ["Ada Doe", "arxiv-author", 'search_query=au:"Ada Doe"', "Ada Doe"],
    [
      "program repair",
      "arxiv-topic",
      "search_query=all:program AND all:repair",
      "program repair",
    ],
    [
      "cat:cs.SE AND ti:repair",
      "arxiv-topic",
      "search_query=cat:cs.SE AND ti:repair",
      "cat:cs.SE AND ti:repair",
    ],
    [
      "https://arxiv.org/list/cs.CL/recent",
      "link",
      "search_query=cat:cs.CL",
      "arXiv cs.CL",
    ],
    [
      "https://arxiv.org/search/?query=Doe&searchtype=author",
      "link",
      'search_query=au:"Doe"',
      "Doe",
    ],
    [
      "https://arxiv.org/search/?query=parsing&searchtype=all",
      "link",
      "search_query=all:parsing",
      "parsing",
    ],
    ["arxiv.org/a/doe_a_1", "link", "https://arxiv.org/a/doe_a_1.atom", "Ada Doe"],
  ] as const)("reads %s", async (text, kind, request, name) => {
    const listing = await library.sources.list(text, kind);
    expect(calls[0]).toContain(request);
    expect(listing).toMatchObject({ name, service: "arXiv" });
    expect(listing.entries[0].authors).toBe("Doe");
  });

  it("says how many there are, and adds no PDF link when that is turned off", async () => {
    findPdfOnAdd = false;
    const listing = await library.sources.list("Ada Doe", "arxiv-author");
    expect(listing).toMatchObject({ total: 302, entries: { length: 2 } });
    await library.sources.add(listing.id, [1], null);
    expect(saved()).toMatchObject([{ title: "Two", attachments: [] }]);
  });
});

describe("HAL, Zotero and files", () => {
  it("reads a HAL author page and makes its own citation keys", async () => {
    answers = {
      'https://api.archives-ouvertes.fr/search/?q=authIdHal_s:"ada-doe"': bib(
        "doe:hal-01",
        "On testing",
      ),
    };
    const listing = await library.sources.list(
      "https://cv.hal.science/ada-doe",
      "link",
    );
    expect(listing).toMatchObject({ name: "Ada Doe", service: "HAL", total: 1 });
    await library.sources.add(listing.id, [0], null);
    expect(saved()[0].citationKey).toBe("doe2021");
  });

  it("reads every page of a public Zotero group or one of its collections", async () => {
    const items = "https://api.zotero.org/groups/12/items/top?format=bibtex&limit=100";
    answers = {
      [`${items}&start=0`]: bib("a", "First of the group"),
      [`${items}&start=100`]: bib("b", "Second of the group"),
      [`${items}&start=200`]: "",
      [`${items}&start=300`]: "",
      [`${items}&start=400`]: "",
      "https://api.zotero.org/groups/12/collections/ABCD2345/items/top?format=bibtex&limit=100&start=0":
        bib("c", "Third of the group"),
      "https://api.zotero.org/groups/12/collections/": "",
      "https://api.zotero.org/groups/13": 403,
      "https://api.zotero.org/groups/14": 502,
    };
    const group = "https://www.zotero.org/groups/12/test_group";
    expect(await library.sources.list(group, "link")).toMatchObject({
      name: "test group",
      total: 2,
    });
    expect(
      await library.sources.list(`${group}/collections/ABCD2345/items`, "link"),
    ).toMatchObject({ total: 1 });
    await expect(
      library.sources.list("https://www.zotero.org/groups/13/x", "link"),
    ).rejects.toThrow("not public");
    calls = [];
    await expect(
      library.sources.list("https://www.zotero.org/groups/14/x", "link"),
    ).rejects.toThrow("HTTP 502");
    expect(calls).toHaveLength(2);
  });

  it("reads a .bib or CSL-JSON file and refuses other pages", async () => {
    answers = {
      "https://example.org/my_papers.bib": bib("a", "In a file"),
      "https://example.org/list.json": [{ title: "In JSON" }],
      "https://example.org/page": "<!doctype html><p>@article{x}</p>",
    };
    expect(
      await library.sources.list("https://example.org/my_papers.bib", "link"),
    ).toMatchObject({ name: "my papers", service: "example.org" });
    expect(
      (await library.sources.list("https://example.org/list.json", "link")).entries,
    ).toMatchObject([{ title: "In JSON" }]);
    await expect(
      library.sources.list("https://example.org/page", "link"),
    ).rejects.toThrow("no BibTeX");
    await expect(
      library.sources.list("https://dblp.org/pid/1/2.html", "link"),
    ).rejects.toThrow("Export BibTeX");
    await expect(library.sources.list("words", "link")).rejects.toThrow("web address");
    await expect(library.sources.list("  ", "link")).rejects.toThrow("where to look");
  });

  it("asks to look again when the list is gone or nothing is chosen", async () => {
    await expect(library.sources.add("AAAA2222", [0], null)).rejects.toThrow(
      "Look it up again",
    );
    answers = { "https://example.org/a.bib": bib("a", "In a file") };
    const listing = await library.sources.list("https://example.org/a.bib", "link");
    await expect(library.sources.add(listing.id, [], null)).rejects.toThrow(
      "at least one",
    );
  });
});
