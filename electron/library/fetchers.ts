/*
 * Turns an identifier or a link into item metadata, asking the registry that
 * owns it (the order Zotero's identifier search uses):
 *
 *   DOI    → Crossref, then doi.org content negotiation (DataCite, mEDRA…)
 *   arXiv  → the arXiv API
 *   ISBN   → Open Library, then Google Books
 *   PMID   → NCBI E-utilities
 *   link   → the page's embedded metadata; its DOI when it has one
 */
import { draftFromCsl } from "./csl.js";
import { draftFromHtml, hasScholarlyMetadata } from "./html.js";
import { Http, HttpError, isUnanswered } from "./http.js";
import { cleanArxiv, cleanDoi, cleanIsbn, identifierFromUrl } from "./identifiers.js";
import {
  decodeEntities,
  normalizeDate,
  normalizePages,
  oneLine,
  parseName,
} from "./text.js";
import type { Creator, Identifier, ItemDraft } from "./types.js";

export interface FetcherOptions {
  http: Http;
  /** Sent to Crossref as mailto= only when the person set one. */
  contactEmail?: () => string;
}

export class Fetchers {
  constructor(private readonly options: FetcherOptions) {}

  private get http() {
    return this.options.http;
  }

  async lookup(identifier: Identifier): Promise<ItemDraft> {
    switch (identifier.type) {
      case "doi":
        return this.doi(identifier.value);
      case "arxiv":
        return this.arxiv(identifier.value);
      case "isbn":
        return this.isbn(identifier.value);
      case "pmid":
        return this.pubmed(identifier.value);
    }
  }

  async doi(doi: string): Promise<ItemDraft> {
    const clean = cleanDoi(doi);
    if (!clean) throw new Error(`${doi} is not a DOI.`);
    const email = this.options.contactEmail?.().trim();
    const crossref = new URL(
      `https://api.crossref.org/works/${encodeURIComponent(clean)}`,
    );
    if (email) crossref.searchParams.set("mailto", email);
    try {
      const response = await this.http.json<{ message?: Record<string, unknown> }>(
        crossref.toString(),
      );
      if (response.message)
        return withSource(draftFromCsl(response.message), "Crossref", clean);
    } catch (error) {
      // Crossref answers 404 for DOIs other registries own; those answer
      // through doi.org. Unreachable means offline: no point trying more.
      if (!(error instanceof HttpError) || error.status === null) throw error;
    }
    try {
      const csl = await this.http.json<Record<string, unknown>>(
        `https://doi.org/${encodeURIComponent(clean).replace(/%2F/gi, "/")}`,
        "application/vnd.citationstyles.csl+json",
      );
      return withSource(draftFromCsl(csl), "doi.org", clean);
    } catch (error) {
      if (error instanceof HttpError && error.status === 404) {
        throw new Error(`No registry knows the DOI ${clean}.`);
      }
      throw error;
    }
  }

  /** The best matches for a title; the caller judges them. */
  async crossrefByTitle(title: string): Promise<ItemDraft[]> {
    const url = new URL("https://api.crossref.org/works");
    url.searchParams.set("query.bibliographic", title);
    url.searchParams.set("rows", "5");
    const email = this.options.contactEmail?.().trim();
    if (email) url.searchParams.set("mailto", email);
    const { message } = await this.http.json<{
      message?: { items?: Array<Record<string, unknown>> };
    }>(url.toString());
    return (message?.items ?? []).map((record) =>
      withSource(draftFromCsl(record), "Crossref", cleanDoi(String(record.DOI ?? ""))),
    );
  }

  async arxivByTitle(title: string): Promise<ItemDraft[]> {
    const words = title.replace(/[^\p{L}\p{N}\s-]+/gu, " ").trim();
    const url = new URL("https://export.arxiv.org/api/query");
    url.searchParams.set("search_query", `ti:"${words}"`);
    url.searchParams.set("max_results", "5");
    const { body } = await this.http.text(url.toString(), "application/atom+xml");
    return (body.match(/<entry\b[^>]*>[\s\S]*?<\/entry>/gi) ?? []).flatMap(
      (entry) => draftFromArxivAtom(entry) ?? [],
    );
  }

  async arxiv(id: string): Promise<ItemDraft> {
    const clean = cleanArxiv(`arXiv:${id}`) || cleanArxiv(id);
    if (!clean) throw new Error(`${id} is not an arXiv ID.`);
    const { body } = await this.http.text(
      `https://export.arxiv.org/api/query?id_list=${encodeURIComponent(clean)}&max_results=1`,
      "application/atom+xml",
    );
    const draft = draftFromArxivAtom(body);
    if (!draft) throw new Error(`arXiv has no paper ${clean}.`);
    return draft;
  }

  /**
   * Library catalogues first (Library of Congress, then the K10plus union
   * catalogue), as Zotero does: their records are curated. Open Library and
   * Google Books, open to anyone's edits or sparse, come after.
   */
  async isbn(isbn: string): Promise<ItemDraft> {
    const clean = cleanIsbn(isbn);
    if (!clean) throw new Error(`${isbn} is not a valid ISBN.`);
    const catalogues = [
      `https://lx2.loc.gov/sru/lcdb?version=1.1&operation=searchRetrieve&query=bath.isbn%3D${clean}&maximumRecords=1&recordSchema=mods`,
      `https://sru.k10plus.de/opac-de-627?version=1.1&operation=searchRetrieve&query=pica.isb%3D${clean}&maximumRecords=1&recordSchema=mods36`,
    ];
    // "Nobody knows it" is only true when somebody answered.
    let answered = false;
    let silence: unknown;
    const failed = (error: unknown) => {
      if (isUnanswered(error)) silence = error;
      else answered = true;
    };
    for (const [index, url] of catalogues.entries()) {
      try {
        const { body } = await this.http.text(url, "application/xml,text/xml");
        answered = true;
        const draft = draftFromMods(body, clean);
        if (draft)
          return { ...draft, source: index === 0 ? "Library of Congress" : "K10plus" };
      } catch (error) {
        // Try the next catalogue.
        failed(error);
      }
    }

    const openLibrary = await this.http
      .json<Record<string, Record<string, unknown>>>(
        `https://openlibrary.org/api/books?bibkeys=ISBN:${clean}&format=json&jscmd=data`,
      )
      .then((found) => {
        answered = true;
        return found;
      })
      .catch((error: unknown) => {
        failed(error);
        return {} as Record<string, Record<string, unknown>>;
      });
    const book = openLibrary[`ISBN:${clean}`];
    if (book) return draftFromOpenLibrary(book, clean);

    const google = await this.http
      .json<{
        items?: Array<{ volumeInfo?: Record<string, unknown> }>;
      }>(`https://www.googleapis.com/books/v1/volumes?q=isbn:${clean}`)
      .then((found) => {
        answered = true;
        return found;
      })
      .catch((error: unknown) => {
        failed(error);
        return {} as { items?: Array<{ volumeInfo?: Record<string, unknown> }> };
      });
    const volume = google.items?.[0]?.volumeInfo;
    if (!volume && !answered && silence) throw silence;
    if (!volume) throw new Error(`No catalogue knows the ISBN ${clean}.`);
    return draftFromGoogleBooks(volume, clean);
  }

  async pubmed(pmid: string): Promise<ItemDraft> {
    if (!/^\d{1,9}$/.test(pmid)) throw new Error(`${pmid} is not a PubMed ID.`);
    const summary = await this.http.json<{ result?: Record<string, unknown> }>(
      `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&retmode=json&id=${pmid}`,
    );
    const record = summary.result?.[pmid];
    if (!record || typeof record !== "object" || "error" in record) {
      throw new Error(`PubMed has no article ${pmid}.`);
    }
    return draftFromPubmed(record as Record<string, unknown>, pmid);
  }

  /**
   * A link: a DOI, arXiv or PubMed address is looked up as that identifier; a
   * PDF becomes an item holding the link; a page is read for its metadata.
   */
  async url(address: string): Promise<ItemDraft> {
    const known = identifierFromUrl(address);
    if (known) {
      const draft = await this.lookup(known);
      return draft;
    }
    const page = await this.http.text(address);
    if (/application\/pdf/i.test(page.contentType) || page.body.startsWith("%PDF-")) {
      const name = readableName(new URL(page.url).pathname.split("/").pop() ?? "");
      return {
        type: "other",
        title:
          name
            .replace(/\.pdf$/i, "")
            .replace(/[_-]+/g, " ")
            .trim() || "Untitled PDF",
        url: address,
        source: "link",
        pdfUrls: [{ url: address, source: "user" }],
      };
    }
    const fromPage = draftFromHtml(page.body, page.url);
    // A page that names its DOI gets the registry's (cleaner) record, keeping
    // the PDF links and address found on the page.
    if (fromPage.doi) {
      try {
        const registered = await this.doi(fromPage.doi);
        return {
          ...registered,
          url: registered.url || fromPage.url,
          pdfUrls: [...(fromPage.pdfUrls ?? []), ...(registered.pdfUrls ?? [])],
          abstract: registered.abstract || fromPage.abstract,
          tags: registered.tags?.length ? registered.tags : fromPage.tags,
        };
      } catch {
        // The page's own metadata is still better than nothing.
      }
    }
    if (!fromPage.title) throw new Error("That page has no title or metadata to save.");
    if (!hasScholarlyMetadata(page.body)) fromPage.type = "webpage";
    return fromPage;
  }
}

/** The file name in an address; as it is written when its % codes are broken. */
function readableName(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

function withSource(draft: ItemDraft, source: string, doi: string): ItemDraft {
  if (!draft.title) throw new Error(`The record for ${doi} has no title.`);
  return { ...draft, doi: draft.doi || doi, source };
}

// --- arXiv Atom -------------------------------------------------------------

function tag(xml: string, name: string): string {
  const match = new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`, "i").exec(xml);
  return match
    ? decodeEntities(match[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")).trim()
    : "";
}

export function draftFromArxivAtom(xml: string): ItemDraft | null {
  const entry = /<entry\b[^>]*>([\s\S]*?)<\/entry>/i.exec(xml)?.[1];
  if (!entry) return null;
  const idUrl = tag(entry, "id");
  const arxiv = cleanArxiv(idUrl);
  const title = oneLine(tag(entry, "title"), 1000);
  // The API answers an unknown ID with an "Error" entry.
  if (!arxiv || !title || /^error$/i.test(title)) return null;
  const creators = [...entry.matchAll(/<author\b[^>]*>([\s\S]*?)<\/author>/gi)]
    .map((match) => parseName(tag(match[1], "name")))
    .filter((creator) => creator.family);
  const pdf =
    /<link\b[^>]*title=["']pdf["'][^>]*href=["']([^"']+)["']/i.exec(entry)?.[1] ??
    /<link\b[^>]*href=["']([^"']+)["'][^>]*title=["']pdf["']/i.exec(entry)?.[1];
  const category =
    /<arxiv:primary_category\b[^>]*term=["']([^"']+)["']/i.exec(entry)?.[1] ?? "";
  const journalRef = oneLine(tag(entry, "arxiv:journal_ref"), 500);
  return {
    type: "preprint",
    title,
    creators,
    date: normalizeDate(tag(entry, "published")),
    containerTitle: "",
    publisher: "arXiv",
    doi: cleanDoi(tag(entry, "arxiv:doi")),
    arxiv,
    url: `https://arxiv.org/abs/${arxiv}`,
    abstract: oneLine(tag(entry, "summary"), 20_000),
    note: [
      journalRef ? `Published as: ${journalRef}` : "",
      category ? `arXiv category: ${category}` : "",
    ]
      .filter(Boolean)
      .join("\n"),
    tags: [],
    source: "arXiv",
    pdfUrls: [
      {
        url: pdf ? pdf.replace(/^http:/, "https:") : `https://arxiv.org/pdf/${arxiv}`,
        source: "arxiv",
      },
    ],
  };
}

// --- Books --------------------------------------------------------------------

/** MARC punctuation left at the end of catalogue fields: " /", " :", ".". */
function catalogueText(value: string, max: number, dropPeriod = true): string {
  const text = oneLine(value, max).replace(/\s*[/:;,=]\s*$/, "");
  // A final period is punctuation in a title, but part of "3rd ed." or "Mass.".
  return (dropPeriod ? text.replace(/(?<![A-Z])\.$/, "") : text).trim();
}

function children(xml: string, name: string): string[] {
  return [
    ...xml.matchAll(
      new RegExp(`<(?:mods:)?${name}\\b[^>]*>([\\s\\S]*?)</(?:mods:)?${name}>`, "gi"),
    ),
  ].map((match) => match[0]);
}

function inner(xml: string, name: string, attribute?: string): string {
  for (const element of children(xml, name)) {
    if (attribute && !element.slice(0, element.indexOf(">")).includes(attribute))
      continue;
    return decodeEntities(
      element
        .replace(/^<[^>]*>/, "")
        .replace(/<\/[^>]*>$/, "")
        .replace(/<[^>]+>/g, " "),
    );
  }
  return "";
}

/** The first record of an SRU answer in MODS (library catalogues). */
export function draftFromMods(xml: string, isbn: string): ItemDraft | null {
  const record = children(xml, "mods")[0];
  if (!record) return null;
  const titleInfo =
    children(record, "titleInfo").find((element) => !/^<[^>]*\btype=/.test(element)) ??
    children(record, "titleInfo")[0] ??
    "";
  const title = catalogueText(
    [inner(titleInfo, "nonSort"), inner(titleInfo, "title")]
      .join(" ")
      .replace(/\s+/g, " "),
    1000,
  );
  if (!title) return null;
  const subtitle = catalogueText(inner(titleInfo, "subTitle"), 500);

  const people = children(record, "name").filter((element) =>
    /type="personal"/.test(element.slice(0, 200)),
  );
  const creators = people
    .map((element) => {
      const role = inner(element, "roleTerm").toLowerCase();
      const family = catalogueText(inner(element, "namePart", 'type="family"'), 200);
      const given = catalogueText(inner(element, "namePart", 'type="given"'), 200);
      const kind: Creator["role"] = /^(edt|editor|hrsg)/.test(role)
        ? "editor"
        : /^(trl|translator)/.test(role)
          ? "translator"
          : "author";
      return family
        ? { role: kind, family, given }
        : parseName(catalogueText(inner(element, "namePart"), 200), kind);
    })
    .filter((creator) => creator.family);

  const origins = children(record, "originInfo");
  const origin =
    origins.find((element) => /eventType="publication"/.test(element)) ??
    origins[0] ??
    "";
  const anyOrigin = (name: string, attribute?: string) => {
    for (const element of [origin, ...origins]) {
      const value = inner(element, name, attribute);
      if (value) return value;
    }
    return "";
  };
  const agent = children(origin, "agent")[0];
  return {
    type: "book",
    title: subtitle ? `${title}: ${subtitle}` : title,
    creators,
    date: normalizeDate(
      anyOrigin("dateIssued", 'encoding="marc"') || anyOrigin("dateIssued"),
    ),
    publisher: catalogueText(
      anyOrigin("publisher") || (agent ? inner(agent, "namePart") : ""),
      300,
    ),
    place: catalogueText(
      anyOrigin("placeTerm", 'type="text"').replace(/\[u\.a\.\]/g, ""),
      200,
      false,
    ),
    edition: catalogueText(anyOrigin("edition"), 40, false),
    isbn,
    language: oneLine(inner(record, "languageTerm", 'type="code"'), 30),
    tags: [],
  };
}

function names(value: unknown): string[] {
  return Array.isArray(value)
    ? value
        .map((entry) =>
          typeof entry === "string"
            ? entry
            : entry && typeof entry === "object"
              ? String((entry as Record<string, unknown>).name ?? "")
              : "",
        )
        .filter(Boolean)
    : [];
}

export function draftFromOpenLibrary(
  book: Record<string, unknown>,
  isbn: string,
): ItemDraft {
  const title = oneLine(book.title, 1000);
  const subtitle = oneLine(book.subtitle, 500);
  return {
    type: "book",
    title: subtitle ? `${title}: ${subtitle}` : title,
    creators: names(book.authors).map((name) => parseName(name)),
    date: normalizeDate(book.publish_date),
    publisher: oneLine(names(book.publishers)[0], 300),
    place: oneLine(names(book.publish_places)[0], 200),
    isbn,
    url: oneLine(book.url, 2000),
    tags: [],
    source: "Open Library",
  };
}

export function draftFromGoogleBooks(
  volume: Record<string, unknown>,
  isbn: string,
): ItemDraft {
  const title = oneLine(volume.title, 1000);
  const subtitle = oneLine(volume.subtitle, 500);
  return {
    type: "book",
    title: subtitle ? `${title}: ${subtitle}` : title,
    creators: names(volume.authors).map((name) => parseName(name)),
    date: normalizeDate(volume.publishedDate),
    publisher: oneLine(volume.publisher, 300),
    isbn,
    abstract: oneLine(volume.description, 20_000),
    language: oneLine(volume.language, 30),
    tags: [],
    source: "Google Books",
  };
}

// --- PubMed -------------------------------------------------------------------

export function draftFromPubmed(
  record: Record<string, unknown>,
  pmid: string,
): ItemDraft {
  const ids = Array.isArray(record.articleids)
    ? (record.articleids as Array<Record<string, unknown>>)
    : [];
  const id = (type: string) =>
    String(ids.find((entry) => entry.idtype === type)?.value ?? "");
  const pmc = /PMC\d+/i.exec(id("pmc") || id("pmcid"))?.[0]?.toUpperCase() ?? "";
  // PubMed writes authors as "Smith JA": family name, then initials.
  const creators = (
    Array.isArray(record.authors)
      ? (record.authors as Array<Record<string, unknown>>)
      : []
  )
    .filter((author) => author.authtype === "Author" || author.authtype === undefined)
    .map((author) => {
      const name = oneLine(author.name, 200);
      const match = /^(.+?)\s+([A-Z]{1,4})$/.exec(name);
      return match
        ? {
            role: "author" as const,
            family: match[1],
            given: match[2].split("").join(". ") + ".",
          }
        : { role: "author" as const, family: "", given: "", literal: name };
    })
    .filter((creator) => creator.family || creator.literal);
  return {
    type: "article-journal",
    title: oneLine(record.title, 1000).replace(/\.$/, ""),
    creators,
    date: normalizeDate(record.pubdate ?? record.epubdate),
    containerTitle: oneLine(record.fulljournalname ?? record.source, 500),
    volume: oneLine(record.volume, 40),
    issue: oneLine(record.issue, 40),
    pages: normalizePages(record.pages),
    doi: cleanDoi(id("doi")),
    issn: oneLine(record.issn || record.essn, 40),
    pmid,
    url: `https://pubmed.ncbi.nlm.nih.gov/${pmid}/`,
    language: oneLine(Array.isArray(record.lang) ? record.lang[0] : "", 30),
    tags: [],
    source: "PubMed",
    // PMC article pages name their PDF in citation_pdf_url.
    pdfUrls: pmc
      ? [{ url: `https://pmc.ncbi.nlm.nih.gov/articles/${pmc}/`, source: "pmc" }]
      : [],
  };
}
