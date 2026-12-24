// Fetchers and "Find PDF" against a fake network: no real request is made.
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { draftFromArxivAtom, draftFromMods, Fetchers } from "./fetchers.js";
import { PdfFinder } from "./findPdf.js";
import { draftFromHtml } from "./html.js";
import { Http } from "./http.js";
import { Library } from "./library.js";
import { LibraryStore, sanitizeItem } from "./store.js";
import type { LibrarySettings } from "./types.js";

type Route = (url: URL, init?: RequestInit) => Response | undefined;

const pdfBytes = "%PDF-1.7\n1 0 obj\n<<>>\nendobj\n";

function fakeHttp(routes: Record<string, Route | Response | string>) {
  const calls: string[] = [];
  const answer = async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    calls.push(url.toString());
    for (const [prefix, route] of Object.entries(routes)) {
      if (!url.toString().startsWith(prefix)) continue;
      const response =
        typeof route === "function"
          ? route(url, init)
          : typeof route === "string"
            ? new Response(route, { headers: { "content-type": "text/html" } })
            : route.clone();
      if (response) return response;
    }
    return new Response("not found", { status: 404 });
  };
  return {
    http: new Http({ fetch: answer as typeof fetch, userAgent: "test" }),
    calls,
  };
}

/** A response that, like a real one, says where redirects ended. */
function redirected(response: Response, url: string): Response {
  Object.defineProperty(response, "url", { value: url });
  return response;
}

const json = (value: unknown) =>
  new Response(JSON.stringify(value), {
    headers: { "content-type": "application/json" },
  });
const pdf = () =>
  new Response(pdfBytes, { headers: { "content-type": "application/pdf" } });

const arxivAtom = `<?xml version="1.0"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:arxiv="http://arxiv.org/schemas/atom">
  <entry>
    <id>http://arxiv.org/abs/1706.03762v7</id>
    <published>2017-06-12T17:57:34Z</published>
    <title>Attention Is All
      You Need</title>
    <summary>  The dominant sequence transduction models &amp; more. </summary>
    <author><name>Ashish Vaswani</name></author>
    <author><name>Noam Shazeer</name></author>
    <arxiv:doi>10.48550/arXiv.1706.03762</arxiv:doi>
    <link title="pdf" href="http://arxiv.org/pdf/1706.03762v7" rel="related" type="application/pdf"/>
    <arxiv:primary_category term="cs.CL" scheme="http://arxiv.org/schemas/atom"/>
  </entry>
</feed>`;

const articlePage = `<!doctype html><html><head>
<title>Ignored page title</title>
<meta name="citation_title" content="Graphs &amp; Things">
<meta name="citation_author" content="Doe, Jane">
<meta name="citation_author" content="Richard Roe">
<meta name="citation_publication_date" content="2021/04/09">
<meta name="citation_journal_title" content="Journal of Graphs">
<meta name="citation_volume" content="12">
<meta name="citation_firstpage" content="100">
<meta name="citation_lastpage" content="120">
<meta name="citation_pdf_url" content="/content/graphs.pdf">
<meta name="citation_keywords" content="graphs; networks">
<meta property="og:title" content="Not this">
</head><body></body></html>`;

describe("embedded metadata", () => {
  it("reads Highwire tags and resolves the PDF link", () => {
    const draft = draftFromHtml(articlePage, "https://journal.example/article/7");
    expect(draft).toMatchObject({
      type: "article-journal",
      title: "Graphs & Things",
      date: "2021-04-09",
      containerTitle: "Journal of Graphs",
      volume: "12",
      pages: "100–120",
      tags: ["graphs", "networks"],
      pdfUrls: [{ url: "https://journal.example/content/graphs.pdf", source: "url" }],
    });
    expect(draft.creators).toEqual([
      { role: "author", family: "Doe", given: "Jane" },
      { role: "author", family: "Roe", given: "Richard" },
    ]);
  });

  it("falls back to JSON-LD and the page title", () => {
    const draft = draftFromHtml(
      `<title>Plain page</title><script type="application/ld+json">{"@type":"ScholarlyArticle","headline":"LD title","author":[{"name":"Ada Lovelace"}],"datePublished":"1843-09","identifier":"https://doi.org/10.1000/ld"}</script>`,
      "https://x.example/",
    );
    expect(draft).toMatchObject({
      title: "LD title",
      date: "1843-09",
      doi: "10.1000/ld",
    });
    expect(
      draftFromHtml("<title>Just a page</title>", "https://x.example/").title,
    ).toBe("Just a page");
  });
});

describe("fetchers", () => {
  it("reads arXiv's Atom answer", () => {
    expect(draftFromArxivAtom(arxivAtom)).toMatchObject({
      type: "preprint",
      title: "Attention Is All You Need",
      arxiv: "1706.03762",
      date: "2017-06-12",
      doi: "10.48550/arxiv.1706.03762",
      abstract: "The dominant sequence transduction models & more.",
      pdfUrls: [{ url: "https://arxiv.org/pdf/1706.03762v7", source: "arxiv" }],
    });
    expect(
      draftFromArxivAtom(
        "<feed><entry><id>http://arxiv.org/api/errors</id><title>Error</title></entry></feed>",
      ),
    ).toBeNull();
  });

  it("asks Crossref first, with mailto only when set", async () => {
    const { http, calls } = fakeHttp({
      "https://api.crossref.org/works/": json({
        message: {
          type: "journal-article",
          title: ["Deep learning"],
          DOI: "10.1038/nature14539",
          issued: { "date-parts": [[2015, 5, 27]] },
        },
      }),
    });
    const withEmail = new Fetchers({ http, contactEmail: () => "me@example.org" });
    expect(await withEmail.doi("10.1038/NATURE14539")).toMatchObject({
      title: "Deep learning",
      source: "Crossref",
    });
    expect(calls[0]).toBe(
      "https://api.crossref.org/works/10.1038%2Fnature14539?mailto=me%40example.org",
    );
    await new Fetchers({ http }).doi("10.1038/nature14539");
    expect(calls[1]).not.toContain("mailto");
  });

  it("falls back to doi.org content negotiation for other registries", async () => {
    const { http } = fakeHttp({
      "https://doi.org/10.5281/zenodo.1": (_url, init) =>
        (init?.headers as Record<string, string>).accept ===
        "application/vnd.citationstyles.csl+json"
          ? json({ type: "dataset", title: "A dataset", DOI: "10.5281/zenodo.1" })
          : undefined,
    });
    expect(await new Fetchers({ http }).doi("10.5281/zenodo.1")).toMatchObject({
      type: "dataset",
      title: "A dataset",
      source: "doi.org",
    });
  });

  it("says when no registry knows a DOI", async () => {
    const { http } = fakeHttp({});
    await expect(new Fetchers({ http }).doi("10.9999/none")).rejects.toThrow(
      /No registry knows/,
    );
  });

  it("reads library catalogue records (MODS)", () => {
    const loc = `<zs:searchRetrieveResponse><zs:records><zs:record><zs:recordData>
      <mods xmlns="http://www.loc.gov/mods/v3" version="3.8">
        <titleInfo><nonSort>The </nonSort><title>art of computer programming /</title><subTitle>fundamental algorithms</subTitle></titleInfo>
        <titleInfo type="alternative"><title>TAOCP</title></titleInfo>
        <name type="personal"><namePart>Knuth, Donald E.</namePart></name>
        <name type="personal"><namePart type="family">Doe</namePart><namePart type="given">Jane</namePart><role><roleTerm type="code">edt</roleTerm></role></name>
        <name type="corporate"><namePart>Addison-Wesley</namePart></name>
        <originInfo><place><placeTerm type="code">mau</placeTerm></place><dateIssued encoding="marc">1997</dateIssued>
          <place><placeTerm type="text">Reading, Mass. :</placeTerm></place><publisher>Addison-Wesley,</publisher><dateIssued>c1997.</dateIssued><edition>3rd ed.</edition></originInfo>
        <language><languageTerm authority="iso639-2b" type="code">eng</languageTerm></language>
      </mods></zs:recordData></zs:record></zs:records></zs:searchRetrieveResponse>`;
    expect(draftFromMods(loc, "0201896834")).toEqual({
      type: "book",
      title: "The art of computer programming: fundamental algorithms",
      creators: [
        { role: "author", family: "Knuth", given: "Donald E." },
        { role: "editor", family: "Doe", given: "Jane" },
      ],
      date: "1997",
      publisher: "Addison-Wesley",
      place: "Reading, Mass.",
      edition: "3rd ed.",
      isbn: "0201896834",
      language: "eng",
      tags: [],
    });
    expect(draftFromMods("<zs:numberOfRecords>0</zs:numberOfRecords>", "x")).toBeNull();
  });

  it("asks library catalogues before Open Library", async () => {
    const { http, calls } = fakeHttp({
      "https://lx2.loc.gov/": new Response("<numberOfRecords>0</numberOfRecords>"),
      "https://sru.k10plus.de/": new Response(
        '<mods><titleInfo><title>Introduction to algorithms</title></titleInfo><name type="personal"><namePart type="family">Cormen</namePart><namePart type="given">Thomas H.</namePart></name><originInfo eventType="publication"><dateIssued>2009</dateIssued><agent><namePart>MIT Press</namePart></agent></originInfo></mods>',
      ),
    });
    expect(await new Fetchers({ http }).isbn("978-0-262-03384-8")).toMatchObject({
      title: "Introduction to algorithms",
      publisher: "MIT Press",
      date: "2009",
      source: "K10plus",
    });
    expect(calls.some((call) => call.includes("openlibrary"))).toBe(false);
  });

  it("looks books up in Open Library, then Google Books", async () => {
    const { http } = fakeHttp({
      "https://lx2.loc.gov/": new Response("", { status: 503 }),
      "https://sru.k10plus.de/": new Response("<numberOfRecords>0</numberOfRecords>"),
      "https://openlibrary.org/": json({}),
      "https://www.googleapis.com/books/": json({
        items: [
          {
            volumeInfo: {
              title: "The TeXbook",
              authors: ["Donald E. Knuth"],
              publishedDate: "1984",
              publisher: "Addison-Wesley",
            },
          },
        ],
      }),
    });
    expect(await new Fetchers({ http }).isbn("0-201-13447-0")).toMatchObject({
      type: "book",
      title: "The TeXbook",
      creators: [{ role: "author", family: "Knuth", given: "Donald E." }],
      isbn: "0201134470",
      source: "Google Books",
    });
  });

  it("reads PubMed summaries, with initials and the PMC page", async () => {
    const { http } = fakeHttp({
      "https://eutils.ncbi.nlm.nih.gov/": json({
        result: {
          "123": {
            title: "A trial.",
            authors: [{ name: "Smith JA", authtype: "Author" }],
            pubdate: "2019 Aug 27",
            fulljournalname: "The Lancet",
            articleids: [
              { idtype: "doi", value: "10.1016/x" },
              { idtype: "pmc", value: "PMC6712345" },
            ],
          },
        },
      }),
    });
    expect(await new Fetchers({ http }).pubmed("123")).toMatchObject({
      title: "A trial",
      date: "2019-08-27",
      containerTitle: "The Lancet",
      doi: "10.1016/x",
      creators: [{ role: "author", family: "Smith", given: "J. A." }],
      pdfUrls: [
        { url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC6712345/", source: "pmc" },
      ],
    });
  });

  it("saves a page by its DOI when it names one, keeping the page's PDF link", async () => {
    const { http } = fakeHttp({
      "https://journal.example/article/7": articlePage.replace(
        "</head>",
        '<meta name="citation_doi" content="10.1234/graphs"></head>',
      ),
      "https://api.crossref.org/works/10.1234": json({
        message: {
          type: "journal-article",
          title: ["Graphs and Things"],
          DOI: "10.1234/graphs",
        },
      }),
    });
    const draft = await new Fetchers({ http }).url("https://journal.example/article/7");
    expect(draft).toMatchObject({
      title: "Graphs and Things",
      doi: "10.1234/graphs",
      source: "Crossref",
      url: "https://journal.example/article/7",
    });
    expect(draft.pdfUrls?.[0].url).toBe("https://journal.example/content/graphs.pdf");
  });

  it("turns a link to a PDF into an item that holds the link", async () => {
    const { http } = fakeHttp({ "https://files.example/my_great-paper.pdf": pdf() });
    expect(
      await new Fetchers({ http }).url("https://files.example/my_great-paper.pdf"),
    ).toMatchObject({
      title: "my great paper",
      pdfUrls: [{ url: "https://files.example/my_great-paper.pdf", source: "user" }],
    });
  });
});

describe("Find PDF", () => {
  const base = sanitizeItem({
    id: "ITEM2345",
    title: "x",
    doi: "10.1234/graphs",
    url: "https://journal.example/article/7",
  })!;

  it("follows the publisher page to citation_pdf_url and checks the bytes", async () => {
    const { http, calls } = fakeHttp({
      // doi.org redirects to the publisher; relative links resolve against it.
      "https://doi.org/10.1234/graphs": () =>
        redirected(
          new Response(articlePage, { headers: { "content-type": "text/html" } }),
          "https://journal.example/article/7",
        ),
      "https://journal.example/content/graphs.pdf": pdf(),
    });
    const result = await new PdfFinder(http).find(base);
    expect(result.found).toEqual({
      url: "https://journal.example/content/graphs.pdf",
      source: "doi",
      version: undefined,
    });
    expect(calls).toEqual([
      "https://doi.org/10.1234/graphs",
      "https://journal.example/content/graphs.pdf",
    ]);
  });

  it("refuses a 'PDF' link that answers with a login page, then tries open access", async () => {
    const { http, calls } = fakeHttp({
      "https://doi.org/": articlePage,
      "https://journal.example/content/graphs.pdf": "<html>Please sign in</html>",
      "https://journal.example/article/7": articlePage,
      "https://api.openalex.org/works/doi:10.1234": json({
        best_oa_location: {
          pdf_url: "https://repo.example/graphs.pdf",
          is_oa: true,
          version: "acceptedVersion",
        },
      }),
      "https://repo.example/graphs.pdf": pdf(),
    });
    const result = await new PdfFinder(http).find(base);
    expect(result.found).toEqual({
      url: "https://repo.example/graphs.pdf",
      source: "oa",
      version: "acceptedVersion",
    });
    // The same PDF link is not tried twice; Unpaywall is not asked without an email.
    expect(
      calls.filter((call) => call === "https://journal.example/content/graphs.pdf"),
    ).toHaveLength(1);
    expect(calls.some((call) => call.includes("unpaywall"))).toBe(false);
  });

  it("tries arXiv for preprints and reports what it tried when nothing works", async () => {
    const { http } = fakeHttp({});
    const preprint = sanitizeItem({ id: "ITEM2345", title: "x", arxiv: "1706.03762" })!;
    const result = await new PdfFinder(http).find(preprint);
    expect(result.found).toBeNull();
    expect(result.tried).toEqual(["https://arxiv.org/pdf/1706.03762"]);
  });
});

describe("Library", () => {
  let directory: string;
  let settings: LibrarySettings;

  beforeEach(async () => {
    directory = await mkdtemp(path.join(os.tmpdir(), "library-flow-"));
    settings = {
      pdfMode: "link",
      findPdfOnAdd: true,
      contactEmail: "",
      citationKeyPattern: "authorYear",
    };
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  function setup(routes: Parameters<typeof fakeHttp>[0]) {
    const { http, calls } = fakeHttp(routes);
    const store = new LibraryStore({ directory });
    return {
      store,
      calls,
      library: new Library({ store, http, settings: () => settings }),
    };
  }

  it("adds pasted identifiers, links their PDF, and spots duplicates", async () => {
    const { store, library } = setup({
      "https://export.arxiv.org/api/query": arxivAtom,
      "https://arxiv.org/pdf/1706.03762v7": pdf(),
    });
    await store.load();
    const [first] = await library.add("see arXiv:1706.03762 please", null);
    expect(first).toMatchObject({
      status: "added",
      title: "Attention Is All You Need",
      pdf: true,
    });
    const item = store.get(first.itemId!)!;
    expect(item.citationKey).toBe("vaswani2017");
    expect(item.attachments).toEqual([
      expect.objectContaining({
        kind: "link",
        url: "https://arxiv.org/pdf/1706.03762v7",
        source: "arxiv",
      }),
    ]);
    const [again] = await library.add("https://arxiv.org/abs/1706.03762", null);
    expect(again).toMatchObject({ status: "duplicate", itemId: item.id });
  });

  it("looks for no PDF when that is turned off", async () => {
    settings.findPdfOnAdd = false;
    const { store, library, calls } = setup({
      "https://export.arxiv.org/api/query": arxivAtom,
      "https://arxiv.org/pdf/1706.03762v7": pdf(),
    });
    await store.load();
    const [added] = await library.add("arXiv:1706.03762", null);
    expect(added).toMatchObject({ status: "added", pdf: false });
    expect(store.get(added.itemId!)!.attachments).toEqual([]);
    expect(calls.filter((address) => address.includes("/pdf/"))).toEqual([]);
  });

  it("keeps a copy in storage when set to, and explains failures", async () => {
    settings.pdfMode = "store";
    const { store, library } = setup({
      "https://export.arxiv.org/api/query": arxivAtom,
      "https://arxiv.org/pdf/1706.03762v7": pdf(),
    });
    await store.load();
    const [added, failed] = await library.add(
      "arXiv:1706.03762\nhttps://nowhere.example/x",
      null,
    );
    const attachment = store.get(added.itemId!)!.attachments[0];
    expect(attachment).toMatchObject({
      kind: "stored",
      url: "https://arxiv.org/pdf/1706.03762v7",
    });
    expect(await readFile(store.filePath(added.itemId!, attachment.id)!, "utf8")).toBe(
      pdfBytes,
    );
    expect(attachment.path).toMatch(
      /^[A-Z0-9]{8}[/\\]Vaswani 2017 - Attention Is All You Need\.pdf$/,
    );
    expect(failed).toMatchObject({
      status: "failed",
      input: "https://nowhere.example/x",
    });
  });

  it("downloads a linked PDF on request", async () => {
    const { store, library } = setup({ "https://files.example/a.pdf": pdf() });
    await store.load();
    const item = await store.add({ title: "A" });
    const link = await store.addLink(item.id, {
      url: "https://files.example/a.pdf",
      source: "user",
    });
    await library.keepCopy(item.id, link.id);
    const [stored] = store.get(item.id)!.attachments;
    expect(stored.kind).toBe("stored");
    expect(await readFile(store.filePath(item.id, stored.id)!, "utf8")).toBe(pdfBytes);
  });

  it("refuses to keep a page that is not a PDF", async () => {
    const { store, library } = setup({
      "https://files.example/a.pdf": "<html>login</html>",
    });
    await store.load();
    const item = await store.add({ title: "A" });
    const link = await store.addLink(item.id, {
      url: "https://files.example/a.pdf",
      source: "user",
    });
    await expect(library.keepCopy(item.id, link.id)).rejects.toThrow(
      /does not serve a PDF/,
    );
    expect(store.get(item.id)!.attachments[0].kind).toBe("link");
  });

  it("says when the text holds nothing to add", async () => {
    const { store, library } = setup({});
    await store.load();
    expect(await library.add("hello world", null)).toEqual([
      expect.objectContaining({
        status: "failed",
        error: expect.stringMatching(/No DOI, ISBN/),
      }),
    ]);
  });

  it("imports BibTeX and CSL-JSON and exports every format", async () => {
    const { store, library } = setup({});
    await store.load();
    expect(
      await library.import(
        "@article{a, title={One Long Enough Title}, author={Doe, J.}, year=2020}\n@article{a2, title={One long enough title.}, author={Doe, J.}, year=2020}",
        null,
      ),
    ).toEqual({
      added: 1,
      duplicates: 1,
      failed: 0,
    });
    expect(
      await library.import(
        JSON.stringify([{ type: "book", title: "Two Books Are Better" }, 7]),
        null,
      ),
    ).toEqual({
      added: 1,
      duplicates: 0,
      failed: 1,
    });
    expect(library.export(null, "bibtex")).toContain("@article{a,");
    expect(JSON.parse(library.export(null, "csl-json"))).toHaveLength(2);
    expect(library.export(null, "ris")).toContain("TY  - BOOK");
  });
});

describe("services with a request limit", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("are asked one request at a time, and once more after a refusal", async () => {
    vi.useFakeTimers();
    let active = 0;
    let most = 0;
    let calls = 0;
    vi.stubGlobal("fetch", async () => {
      most = Math.max(most, (active += 1));
      await new Promise((resolve) => setTimeout(resolve, 10));
      active -= 1;
      calls += 1;
      return calls === 1 ? new Response("", { status: 429 }) : json({ ok: true });
    });
    const http = new Http({ userAgent: "test" });
    const all = Promise.all(
      ["a", "b", "c"].map((query) =>
        http.json(`https://api.crossref.org/works?query=${query}`),
      ),
    );
    await vi.advanceTimersByTimeAsync(900);
    expect(calls).toBe(1);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await all).toHaveLength(3);
    expect([calls, most]).toEqual([4, 1]);
  });
});

describe("pages as they really are", () => {
  it("reads a page in the character set it names", async () => {
    const page = (head: string) =>
      Buffer.from(
        `<html><head>${head}<meta name="citation_title" content="\u00c9tude"><meta name="citation_author" content="M\u00fcller, J\u00f6rg"></head></html>`,
        "latin1",
      );
    const { http } = fakeHttp({
      "https://header.org/": new Response(page(""), {
        headers: { "content-type": "text/html; charset=ISO-8859-1" },
      }),
      "https://meta.org/": new Response(page('<meta charset="windows-1252">'), {
        headers: { "content-type": "text/html" },
      }),
      "https://odd.org/": new Response("<title>Plain</title>", {
        headers: { "content-type": "text/html; charset=no-such-set" },
      }),
    });
    const fetchers = new Fetchers({ http });
    for (const address of ["https://header.org/a", "https://meta.org/a"]) {
      expect(await fetchers.url(address)).toMatchObject({
        title: "\u00c9tude",
        creators: [
          expect.objectContaining({ family: "M\u00fcller", given: "J\u00f6rg" }),
        ],
      });
    }
    expect((await fetchers.url("https://odd.org/a")).title).toBe("Plain");
  });

  it("takes a link to a large PDF, whatever its name", async () => {
    const { http } = fakeHttp({
      "https://example.org/": new Response(pdfBytes, {
        headers: { "content-type": "application/pdf", "content-length": "20000000" },
      }),
    });
    expect(
      await new Fetchers({ http }).url("https://example.org/100%_done.pdf"),
    ).toMatchObject({
      title: "100% done",
      pdfUrls: [{ url: "https://example.org/100%_done.pdf" }],
    });
  });

  it("completes an address the page gives as a path", () => {
    expect(
      draftFromHtml(
        '<meta property="og:url" content="/article/1"><title>A</title>',
        "https://example.org/x",
      ).url,
    ).toBe("https://example.org/article/1");
  });

  it("does not say nobody knows a book when nobody answered", async () => {
    const offline = new Http({
      fetch: (async () => {
        throw new TypeError("fetch failed");
      }) as typeof fetch,
      userAgent: "test",
    });
    await expect(
      new Fetchers({ http: offline }).isbn("978-0-262-03384-8"),
    ).rejects.toThrow(/could not be reached/);
    const { http } = fakeHttp({});
    await expect(new Fetchers({ http }).isbn("978-0-262-03384-8")).rejects.toThrow(
      /No catalogue knows/,
    );
  });
});
