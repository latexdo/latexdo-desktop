// Finding a researcher by name and listing their papers, on a fake network.
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { draftFromOpenAlex, sameName } from "./authors.js";
import { Http } from "./http.js";
import { Library } from "./library.js";
import { LibraryStore } from "./store.js";

const orcid = "0000-0002-1825-0097";
const person = (id: string, name: string, works: number, more: object = {}) => ({
  id: `https://openalex.org/${id}`,
  display_name: name,
  display_name_alternatives: [],
  orcid: null,
  works_count: works,
  last_known_institutions: [{ display_name: "Test University" }],
  topics: [{ display_name: "Graph Theory" }],
  ...more,
});
const paper = (title: string, more: object = {}) => ({
  title,
  type: "article",
  publication_date: "2021-05-04",
  authorships: [
    {
      raw_author_name: "Ada Doe",
      author: { id: "https://openalex.org/A1111", display_name: "Ada Doe" },
    },
  ],
  primary_location: { source: { display_name: "Journal of Tests", type: "journal" } },
  ...more,
});
const orcidPerson = (id: string, given: string, family: string, place = "") => ({
  "orcid-id": id,
  "given-names": given,
  "family-names": family,
  "institution-name": place ? [place] : [],
});

const people = "https://api.openalex.org/authors?";
const works = "https://api.openalex.org/works?";
const names = "https://pub.orcid.org/v3.0/expanded-search/";

let directory: string;
let store: LibraryStore;
let library: Library;
let calls: string[];
let answers: Array<[start: string, answer: unknown]>;

beforeEach(async () => {
  directory = await mkdtemp(path.join(os.tmpdir(), "library-authors-"));
  store = new LibraryStore({ directory });
  await store.load();
  calls = [];
  answers = [];
  library = new Library({
    store,
    arxivPause: 0,
    settings: () => ({
      pdfMode: "link",
      findPdfOnAdd: true,
      contactEmail: "",
      citationKeyPattern: "authorYear",
    }),
    http: new Http({
      userAgent: "test",
      fetch: (async (input: string | URL) => {
        const url = decodeURIComponent(String(input)).replace(/\+/g, " ");
        calls.push(url);
        const answer = answers.find(([start]) => url.includes(start))?.[1] ?? 404;
        return typeof answer === "number"
          ? new Response("", { status: answer })
          : Response.json(answer);
      }) as typeof fetch,
    }),
  });
});
afterEach(() => rm(directory, { recursive: true, force: true }));

describe("whose name it is", () => {
  it.each([
    ["Jane Doe", "Jane Doe", true],
    ["jane doe", "Doe, Jane", true],
    ["J. Doe", "Jane Doe", true],
    ["Jane Doe", "J. M. Doe", true],
    ["Bernhard Scholkopf", "Bernhard Schölkopf", true],
    ["王伟", "王伟", true],
    ["Jane Doe", "John Doe", false],
    ["Jane Doe", "Jane Roe", false],
    // Two initials name nobody.
    ["J. D.", "Jane Doe", false],
  ])("%s, %s: %s", (typed, candidate, same) => {
    expect(sameName(typed, candidate)).toBe(same);
  });
});

describe("finding an author", () => {
  it("lists the people of that name, the exact name and most papers first", async () => {
    answers = [
      [
        people,
        {
          meta: { count: 4 },
          results: [
            person("A3333", "Ada Mary Doe", 900),
            person("A2222", "Ada Doe", 3),
            person("A1111", "Ada Doe", 40, { orcid: `https://orcid.org/${orcid}` }),
            person("A4444", "Bob Roe", 5000),
            person("A5555", "Ada Doe", 0),
          ],
        },
      ],
      [
        names,
        {
          "expanded-result": [
            orcidPerson(orcid, "Ada", "Doe", "Same person"),
            orcidPerson("0000-0001-5109-3700", "Ada", "Doe", "Elsewhere"),
            orcidPerson("0000-0002-1694-233X", "Ada", "Doe"),
          ],
        },
      ],
    ];
    const found = await library.sources.authors("  Ada Doe ");
    expect(found.matches.map((match) => match.id || match.orcid)).toEqual([
      "A1111",
      "A2222",
      "A3333",
      // Known to ORCID only; the one that says nothing about itself is left out.
      "0000-0001-5109-3700",
    ]);
    expect(found.matches[0]).toEqual({
      id: "A1111",
      orcid,
      name: "Ada Doe",
      institution: "Test University",
      topics: ["Graph Theory"],
      papers: 40,
    });
    expect(found).toMatchObject({ more: false, partial: false });
  });

  it("answers from ORCID when OpenAlex has reached its daily limit", async () => {
    answers = [
      [people, 429],
      [names, { "expanded-result": [orcidPerson(orcid, "Ada", "Doe")] }],
    ];
    const found = await library.sources.authors("Ada Doe");
    expect(found.partial).toBe(true);
    expect(found.matches).toMatchObject([{ id: "", orcid, papers: null }]);
  });

  it("says so when nobody answers, and asks for a name", async () => {
    await expect(library.sources.authors("Ada Doe")).rejects.toThrow(/openalex/);
    await expect(library.sources.authors(" . ")).rejects.toThrow(/Type the author/);
  });
});

describe("an author's papers", () => {
  it("reads every page and adds what only their ORCID record has", async () => {
    answers = [
      [
        "&page=2",
        {
          meta: { count: 201 },
          results: [paper("The second page of papers", { publication_date: "2019" })],
        },
      ],
      [
        works,
        {
          meta: { count: 201 },
          results: [
            paper("A paper that both of them list", {
              doi: "https://doi.org/10.1234/one",
            }),
            ...Array.from({ length: 199 }, () =>
              paper("Front matter", { type: "paratext" }),
            ),
          ],
        },
      ],
      [
        "https://api.crossref.org/works?rows",
        {
          message: {
            items: [
              {
                DOI: "10.1234/ONE",
                type: "proceedings-article",
                title: ["A paper that both of them list"],
                author: [{ family: "Doe", given: "Ada" }],
                "container-title": ["Proceedings of Tests"],
              },
            ],
          },
        },
      ],
      [
        "/works",
        {
          group: [
            ["A paper that both of them list", 1],
            ["Only on the ORCID record", 2],
          ].map(([title, code]) => ({
            "work-summary": [
              {
                "put-code": code,
                title: { title: { value: title } },
                type: "journal-article",
                "publication-date": { year: { value: "2020" } },
              },
            ],
          })),
        },
      ],
      ["/personal-details", { name: { "credit-name": { value: "Ada Doe" } } }],
    ];
    const list = await library.sources.list(`A1111 ${orcid}`, "author");
    expect(list).toMatchObject({
      name: "Ada Doe",
      service: "OpenAlex and ORCID",
      total: 3,
    });
    expect(list.entries.map((entry) => entry.title)).toEqual([
      "A paper that both of them list",
      "Only on the ORCID record",
      "The second page of papers",
    ]);

    const result = await library.sources.add(list.id, [0, 1, 2], null);
    expect(result).toEqual({ added: 3, duplicates: 0, failed: 0 });
    const saved = store
      .snapshot()
      .items.find((item) => item.doi.toLowerCase() === "10.1234/one");
    // The registry knows the venue better.
    expect(saved).toMatchObject({
      type: "paper-conference",
      containerTitle: "Proceedings of Tests",
    });
    // A second time, everything is already there.
    const again = await library.sources.list(`A1111 ${orcid}`, "author");
    expect(again.entries.every((entry) => entry.itemId)).toBe(true);
  });

  it("asks for numbered pages, which need no key, and tells when one is missing", async () => {
    const full = Array.from({ length: 200 }, (_, index) =>
      // The first two are one paper, listed twice.
      paper(`Paper ${index}`, { doi: `10.1234/${Math.max(index, 1)}` }),
    );
    answers = [
      ["&page=2", 401],
      [works, { meta: { count: 350 }, results: full }],
    ];
    const part = await library.sources.list("A1111", "author");
    expect(part.entries).toHaveLength(199);
    expect(part.total).toBe(349);
    expect(calls.join()).not.toContain("cursor");

    answers[0][1] = { meta: { count: 350 }, results: full.slice(0, 1) };
    answers[1][1] = { meta: { count: 201 }, results: full };
    const all = await library.sources.list("A1111", "author");
    expect(all.total).toBe(all.entries.length);
  });

  it("lists a work once that OpenAlex has several times", async () => {
    const by = (...names: string[]) => ({
      authorships: names.map((raw_author_name) => ({ raw_author_name })),
    });
    const team = by("Ada Doe", "Bob Roe", "Cy Poe");
    const none = { primary_location: null };
    answers = [
      [
        works,
        {
          meta: { count: 9 },
          results: [
            paper("OBELiX", { ...team, doi: "10.5281/zenodo.1" }),
            paper("OBELiX", { ...team, doi: "10.5281/zenodo.2" }),
            paper("Greedy training of networks", { ...none, doi: "10.1234/a" }),
            paper("Greedy Training of Networks.", { doi: "10.1234/b" }),
            // Different works: the preprint, another year, other authors.
            paper("Greedy training of networks", { type: "preprint" }),
            paper("Greedy training of networks", { publication_date: "2001" }),
            paper("Greedy training of networks", by("Bob Roe")),
            paper("Editorial", { doi: "10.1234/c" }),
            paper("Editorial", { doi: "10.1234/d" }),
          ],
        },
      ],
    ];
    const list = await library.sources.list("A1111", "author");
    expect(list.entries).toHaveLength(7);
    expect(list.total).toBe(7);
    expect(
      list.entries.filter((entry) => entry.title === "Greedy Training of Networks."),
    ).toMatchObject([{ venue: "Journal of Tests" }]);
  });

  it("goes from an ORCID iD to everything OpenAlex has on that person", async () => {
    answers = [
      [`/authors/orcid:${orcid}`, { id: "https://openalex.org/A1111" }],
      [works, { meta: { count: 1 }, results: [paper("Never put on ORCID at all")] }],
    ];
    const list = await library.sources.list(orcid, "author");
    expect(list.entries.map((entry) => entry.title)).toEqual([
      "Never put on ORCID at all",
    ]);
  });

  it("uses the ORCID record when OpenAlex fails, and says when both do", async () => {
    answers = [
      [works, 429],
      [
        "/works",
        {
          group: [
            {
              "work-summary": [
                { "put-code": 1, title: { title: { value: "From ORCID" } } },
              ],
            },
          ],
        },
      ],
    ];
    const list = await library.sources.list(`A1111 ${orcid}`, "author");
    expect(list).toMatchObject({ service: "ORCID", total: 1 });
    await expect(library.sources.list("A1111", "author")).rejects.toThrow(/429/);
  });

  it("takes a name only when one person has it", async () => {
    answers = [
      [people, { results: [person("A1111", "Ada Doe", 1)] }],
      [works, { meta: { count: 1 }, results: [paper("The only paper")] }],
    ];
    expect((await library.sources.list("Ada Doe", "author")).entries).toHaveLength(1);

    answers[0][1] = {
      results: [person("A1111", "Ada Doe", 1), person("A2222", "Ada Doe", 9)],
    };
    await expect(library.sources.list("Ada Doe", "author")).rejects.toThrow(
      /2 people .*9 papers \[A2222\].*\[A1111\]/,
    );
    answers[0][1] = { results: [] };
    answers.push([names, { "expanded-result": null }]);
    await expect(library.sources.list("Ada Doe", "author")).rejects.toThrow(
      /No papers were found/,
    );
    await expect(library.sources.list("0000-0002-1825-0098", "author")).rejects.toThrow(
      /not a valid ORCID/,
    );
  });
});

describe("an OpenAlex record", () => {
  it("becomes a library entry", () => {
    expect(
      draftFromOpenAlex({
        title: "On <i>graphs</i>",
        type: "conference-paper",
        doi: "https://doi.org/10.48550/arXiv.2401.00001",
        publication_date: "2024-01-02",
        authorships: [
          { raw_author_name: "Doe, Ada (author)" },
          { raw_author_name: ":" },
          { author: { display_name: "Bob Roe" } },
        ],
        primary_location: { source: { display_name: "TestConf", type: "conference" } },
        best_oa_location: { pdf_url: "https://arxiv.org/pdf/2401.00001" },
        biblio: { first_page: "3", last_page: "3" },
        abstract_inverted_index: { Abstract: [0], graphs: [2], We: [1], connect: [3] },
      }),
    ).toMatchObject({
      type: "paper-conference",
      title: "On graphs",
      creators: [
        { family: "Doe", given: "Ada" },
        { family: "Roe", given: "Bob" },
      ],
      containerTitle: "TestConf",
      arxiv: "2401.00001",
      pages: "3",
      abstract: "We graphs connect",
      pdfUrls: [{ url: "https://arxiv.org/pdf/2401.00001", source: "oa" }],
    });
  });

  it("does not call an archive the venue, nor a cover page a paper", () => {
    const archived = { source: { display_name: "Some archive", type: "repository" } };
    expect(
      draftFromOpenAlex(paper("Kept", { primary_location: archived })),
    ).toMatchObject({ containerTitle: "" });
    expect(draftFromOpenAlex(paper("Cover", { is_paratext: true }))).toBeNull();
    expect(draftFromOpenAlex({ title: null })).toBeNull();
  });
});
