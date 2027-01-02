/*
 * "Find PDF": the method Zotero calls "Find Available PDF". Build an ordered
 * list of places that may hold the item's PDF, try each, and keep the first
 * that really serves one (its bytes start with %PDF):
 *
 *   1. PDF links the metadata source already gave (arXiv, citation_pdf_url);
 *   2. the arXiv PDF;
 *   3. the publisher's page the DOI resolves to, read for citation_pdf_url;
 *   4. the item's own address (a PDF, or a page naming its PDF);
 *   5. open-access copies: OpenAlex, and Unpaywall when a contact address is set;
 *   6. a PubMed Central page.
 *
 * Pages are fetched, not PDFs: only the first bytes of each candidate are read
 * until one is confirmed.
 */
import { draftFromHtml } from "./html.js";
import { Http } from "./http.js";
import type { Attachment, AttachmentSource, Item } from "./types.js";

export interface PdfCandidate {
  url: string;
  source: AttachmentSource;
  /** A page to read for its PDF link, rather than a PDF itself. */
  page?: boolean;
  version?: Attachment["version"];
}

export interface FoundPdf {
  url: string;
  source: AttachmentSource;
  version?: Attachment["version"];
}

const maxCandidates = 14;

export class PdfFinder {
  constructor(
    private readonly http: Http,
    private readonly contactEmail: () => string = () => "",
  ) {}

  /** The fixed candidates, before any open-access lookup. */
  static directCandidates(item: Item, known: PdfCandidate[] = []): PdfCandidate[] {
    const list: PdfCandidate[] = [...known];
    if (item.arxiv)
      list.push({ url: `https://arxiv.org/pdf/${item.arxiv}`, source: "arxiv" });
    if (item.doi)
      list.push({ url: `https://doi.org/${item.doi}`, source: "doi", page: true });
    if (item.url) list.push({ url: item.url, source: "url", page: true });
    return list;
  }

  /** Open-access locations for a DOI, best first. */
  async openAccess(doi: string): Promise<PdfCandidate[]> {
    const list: PdfCandidate[] = [];
    const versions = new Set([
      "submittedVersion",
      "acceptedVersion",
      "publishedVersion",
    ]);
    const version = (value: unknown) =>
      typeof value === "string" && versions.has(value)
        ? (value as Attachment["version"])
        : undefined;
    try {
      const work = await this.http.json<{
        best_oa_location?: Record<string, unknown> | null;
        locations?: Array<Record<string, unknown>>;
      }>(`https://api.openalex.org/works/doi:${encodeURIComponent(doi)}`);
      for (const location of [work.best_oa_location, ...(work.locations ?? [])]) {
        if (
          location &&
          typeof location.pdf_url === "string" &&
          location.is_oa !== false
        ) {
          list.push({
            url: location.pdf_url,
            source: "oa",
            version: version(location.version),
          });
        }
      }
    } catch {
      // Not indexed, or offline; the other sources may still know.
    }
    const email = this.contactEmail().trim();
    if (email) {
      try {
        const work = await this.http.json<{
          oa_locations?: Array<Record<string, unknown>>;
        }>(
          `https://api.unpaywall.org/v2/${encodeURIComponent(doi)}?email=${encodeURIComponent(email)}`,
        );
        for (const location of work.oa_locations ?? []) {
          if (typeof location.url_for_pdf === "string") {
            list.push({
              url: location.url_for_pdf,
              source: "oa",
              version: version(location.version),
            });
          } else if (typeof location.url_for_landing_page === "string") {
            list.push({ url: location.url_for_landing_page, source: "oa", page: true });
          }
        }
      } catch {
        // Same: optional.
      }
    }
    return list;
  }

  /** The first candidate that serves a PDF, and every address tried. */
  async find(
    item: Item,
    known: PdfCandidate[] = [],
  ): Promise<{ found: FoundPdf | null; tried: string[] }> {
    const tried: string[] = [];
    const seen = new Set<string>();
    const queue = PdfFinder.directCandidates(item, known);
    let openAccessAdded = false;

    while (tried.length < maxCandidates) {
      let candidate = queue.shift();
      if (!candidate && !openAccessAdded && item.doi) {
        openAccessAdded = true;
        queue.push(...(await this.openAccess(item.doi)));
        candidate = queue.shift();
      }
      if (!candidate) break;
      if (seen.has(candidate.url)) continue;
      seen.add(candidate.url);
      tried.push(candidate.url);

      if (!candidate.page) {
        const check = await this.http.isPdf(candidate.url);
        if (check.ok) return { found: pdfOf(candidate), tried };
        continue;
      }
      // A page may itself be the PDF (an item address pointing at one).
      let page: Awaited<ReturnType<Http["text"]>>;
      try {
        page = await this.http.text(candidate.url);
      } catch {
        continue;
      }
      if (/application\/pdf/i.test(page.contentType) || page.body.startsWith("%PDF-")) {
        return { found: pdfOf(candidate), tried };
      }
      const links = draftFromHtml(page.body, page.url).pdfUrls ?? [];
      // Links read from a page go first: they are the likeliest to work.
      queue.unshift(
        ...links.map((link) => ({
          url: link.url,
          source: candidate.source,
          version: candidate.version,
        })),
      );
    }
    return { found: null, tried };
  }
}

function pdfOf(candidate: PdfCandidate): FoundPdf {
  return { url: candidate.url, source: candidate.source, version: candidate.version };
}
