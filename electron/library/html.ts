/*
 * Reads the bibliographic metadata publishers embed in article pages, the way
 * Zotero's "Embedded Metadata" approach does: Highwire Press citation_* tags
 * (what Google Scholar asks publishers for), Dublin Core, Open Graph, JSON-LD
 * and, last, the page title.
 */
import { cleanArxiv, cleanDoi, cleanIsbn } from "./identifiers.js";
import {
  decodeEntities,
  normalizeDate,
  normalizePages,
  oneLine,
  parseName,
} from "./text.js";
import type { ItemDraft, ItemType } from "./types.js";

export interface MetaTag {
  key: string;
  content: string;
}

function attributes(tag: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const match of tag.matchAll(
    /([\w:.-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+))/g,
  )) {
    result[match[1].toLowerCase()] = decodeEntities(
      match[3] ?? match[4] ?? match[5] ?? "",
    );
  }
  return result;
}

/** Every <meta name|property|itemprop content> in the page, keys lower-cased. */
export function metaTags(html: string): MetaTag[] {
  const head = html.slice(0, 2_000_000);
  const tags: MetaTag[] = [];
  for (const match of head.matchAll(/<meta\b[^>]*>/gi)) {
    const attrs = attributes(match[0]);
    const key = attrs.name ?? attrs.property ?? attrs.itemprop;
    if (key && attrs.content !== undefined) {
      tags.push({ key: key.toLowerCase(), content: attrs.content.trim() });
    }
  }
  return tags;
}

/** <link rel="alternate" type="application/pdf" href> and similar. */
function pdfLinks(html: string, base: string): string[] {
  const links: string[] = [];
  for (const match of html.slice(0, 2_000_000).matchAll(/<link\b[^>]*>/gi)) {
    const attrs = attributes(match[0]);
    if (attrs.type === "application/pdf" && attrs.href) {
      const url = absolute(attrs.href, base);
      if (url) links.push(url);
    }
  }
  return links;
}

function absolute(href: string, base: string): string | null {
  try {
    const url = new URL(href, base);
    return url.protocol === "https:" || url.protocol === "http:"
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

function jsonLd(html: string): Record<string, unknown> | null {
  const scholarly = new Set([
    "ScholarlyArticle",
    "Article",
    "Book",
    "Chapter",
    "Thesis",
    "Report",
    "Dataset",
  ]);
  for (const match of html.matchAll(
    /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  )) {
    try {
      const parsed = JSON.parse(match[1]) as unknown;
      const nodes = (Array.isArray(parsed) ? parsed : [parsed]).flatMap((node) =>
        node &&
        typeof node === "object" &&
        Array.isArray((node as Record<string, unknown>)["@graph"])
          ? ((node as Record<string, unknown>)["@graph"] as unknown[])
          : [node],
      );
      for (const node of nodes) {
        if (!node || typeof node !== "object") continue;
        const type = (node as Record<string, unknown>)["@type"];
        const types = Array.isArray(type) ? type : [type];
        if (types.some((value) => scholarly.has(String(value)))) {
          return node as Record<string, unknown>;
        }
      }
    } catch {
      // Not JSON; pages often ship broken JSON-LD.
    }
  }
  return null;
}

/** What a page says about itself, plus the DOI and PDF links it mentions. */
export function draftFromHtml(html: string, pageUrl: string): ItemDraft {
  const tags = metaTags(html);
  const all = (...keys: string[]) =>
    tags
      .filter((tag) => keys.includes(tag.key) && tag.content)
      .map((tag) => tag.content);
  const one = (...keys: string[]) => {
    for (const key of keys) {
      const value = all(key)[0];
      if (value) return value;
    }
    return "";
  };
  const ld = jsonLd(html);
  const ldText = (key: string) => {
    const value = ld?.[key];
    return typeof value === "string" ? value : "";
  };

  const pageTitle = decodeEntities(
    /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? "",
  );
  const title = oneLine(
    one("citation_title", "dc.title", "eprints.title", "prism.title") ||
      ldText("headline") ||
      ldText("name") ||
      one("og:title", "twitter:title") ||
      pageTitle,
    1000,
  );

  let authors = all("citation_author", "eprints.creators_name");
  if (!authors.length) authors = all("dc.creator", "dc.contributor.author");
  if (!authors.length && ld?.author) {
    const list = Array.isArray(ld.author) ? ld.author : [ld.author];
    authors = list
      .map((author) =>
        typeof author === "string"
          ? author
          : author && typeof author === "object"
            ? String((author as Record<string, unknown>).name ?? "")
            : "",
      )
      .filter(Boolean);
  }
  if (!authors.length)
    authors = all("author", "article:author").filter((name) => !/^https?:/.test(name));
  // Some publishers put every author in one tag, separated by semicolons.
  const creators = authors
    .flatMap((name) =>
      authors.length === 1 && name.includes(";") ? name.split(";") : [name],
    )
    .map((name) => parseName(oneLine(name, 200)))
    .filter((creator) => creator.family || creator.given)
    .slice(0, 500);

  const journal = one("citation_journal_title", "prism.publicationname", "dc.source");
  const conference = one("citation_conference_title", "citation_conference");
  const bookTitle = one("citation_book_title", "citation_inbook_title");
  const thesis = one("citation_dissertation_institution");
  const report = one("citation_technical_report_institution");
  const type: ItemType = journal
    ? "article-journal"
    : conference
      ? "paper-conference"
      : thesis
        ? "thesis"
        : report
          ? "report"
          : bookTitle
            ? "chapter"
            : one("citation_isbn")
              ? "book"
              : tags.some((tag) => tag.key.startsWith("citation_"))
                ? "article-journal"
                : "webpage";

  const firstPage = one("citation_firstpage", "prism.startingpage");
  const lastPage = one("citation_lastpage", "prism.endingpage");

  let doi = cleanDoi(
    one("citation_doi", "prism.doi", "dc.identifier.doi", "bepress_citation_doi"),
  );
  if (!doi) {
    for (const value of all(
      "dc.identifier",
      "dc.identifier.uri",
      "eprints.id_number",
    )) {
      doi = cleanDoi(value);
      if (doi) break;
    }
  }
  if (!doi && typeof ld?.identifier === "string") doi = cleanDoi(ld.identifier);
  if (!doi) {
    const sameAs = typeof ld?.sameAs === "string" ? ld.sameAs : "";
    if (/doi\.org\//.test(sameAs)) doi = cleanDoi(sameAs);
  }

  const pdfUrls = [
    ...all("citation_pdf_url", "eprints.document_url", "bepress_citation_pdf_url"),
    ...pdfLinks(html, pageUrl),
  ]
    .map((href) => absolute(href, pageUrl))
    .filter((url): url is string => Boolean(url))
    .map((url) => ({ url, source: "url" as const }));

  return {
    type,
    title,
    creators,
    date: normalizeDate(
      one(
        "citation_publication_date",
        "citation_date",
        "citation_cover_date",
        "citation_online_date",
        "dc.date",
        "dc.date.issued",
        "prism.publicationdate",
        "article:published_time",
      ) || ldText("datePublished"),
    ),
    containerTitle: oneLine(journal || conference || bookTitle, 500),
    volume: oneLine(one("citation_volume", "prism.volume"), 40),
    issue: oneLine(one("citation_issue", "prism.number"), 40),
    pages: normalizePages(
      firstPage && lastPage ? `${firstPage}-${lastPage}` : firstPage,
    ),
    publisher: oneLine(
      thesis || report || one("citation_publisher", "dc.publisher", "og:site_name"),
      300,
    ),
    doi,
    isbn: cleanIsbn(one("citation_isbn")),
    issn: oneLine(one("citation_issn", "prism.issn"), 40),
    arxiv: cleanArxiv(
      one("citation_arxiv_id") ? `arXiv:${one("citation_arxiv_id")}` : "",
    ),
    pmid: oneLine(one("citation_pmid"), 20),
    url: oneLine(
      // Some sites give a path only.
      absolute(
        one("citation_abstract_html_url", "citation_public_url", "og:url") || pageUrl,
        pageUrl,
      ) ?? pageUrl,
      2000,
    ),
    abstract: oneLine(
      one(
        "citation_abstract",
        "dc.description",
        "dcterms.abstract",
        "description",
        "og:description",
      ) ||
        ldText("abstract") ||
        ldText("description"),
      20_000,
    ),
    language: oneLine(one("citation_language", "dc.language"), 30),
    tags: all("citation_keywords", "keywords")
      .flatMap((value) => value.split(/[;,]/))
      .map((tag) => tag.trim())
      .filter((tag) => tag && tag.length < 100)
      .slice(0, 50),
    source: "web page",
    pdfUrls,
  };
}

/** Whether a page carried real bibliographic metadata, not just a title. */
export function hasScholarlyMetadata(html: string): boolean {
  return metaTags(html).some(
    (tag) =>
      tag.key === "citation_title" ||
      tag.key === "dc.title" ||
      tag.key === "eprints.title",
  );
}
