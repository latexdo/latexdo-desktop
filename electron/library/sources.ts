/*
 * Fills the library from a place that lists papers: an ORCID record, arXiv (an
 * author, a topic, a category), a HAL author, a public Zotero group, or any
 * BibTeX or CSL-JSON file on the web. It works in two steps: list what is
 * there, then save what the person picked.
 */
import {
  findAuthors,
  openAlexAuthorId,
  openAlexAuthorOf,
  openAlexWorks,
} from "./authors.js";
import type { Fetchers } from "./fetchers.js";
import { draftFromArxivAtom } from "./fetchers.js";
import { draftFromCsl } from "./csl.js";
import { DuplicateIndex } from "./duplicates.js";
import { HttpError, webUrl, type Http } from "./http.js";
import { cleanArxiv, cleanDoi, cleanIsbn } from "./identifiers.js";
import { newId, type LibraryStore } from "./store.js";
import { normalizeDate, normalizedTitle, oneLine, parseName, yearOf } from "./text.js";
import {
  mainLibraryId,
  type AuthorSearch,
  type ImportResult,
  type ItemDraft,
  type ItemType,
  type SourceKind,
  type SourceListing,
} from "./types.js";

/** One listing holds at most this many papers. */
const maxEntries = 2000;
const arxivPage = 200;
// Crossref answers one request at a time, as fast for a hundred papers as for ten.
const crossrefBatch = 100;

interface Found {
  name: string;
  service: string;
  drafts: ItemDraft[];
  /** What the source says it has; 0 when the drafts are all of it. */
  total: number;
  /** ORCID: the record, to ask for authors no registry knows. */
  orcid?: string;
  /** Which of the drafts come from that record, and their numbers there. */
  putCodes?: Map<ItemDraft, number>;
}

export interface SourcesDeps {
  http: Http;
  fetchers: Fetchers;
  store: LibraryStore;
  /** Reads BibTeX or CSL-JSON text. */
  parse: (text: string) => ItemDraft[];
  wantsPdfLinks: () => boolean;
  /** arXiv asks clients to wait three seconds between requests. */
  arxivPause?: number;
  /** Before asking a server again that failed, in milliseconds. */
  retryPause?: number;
}

const orcidPattern = /\b(\d{4}-\d{4}-\d{4}-\d{3}[\dX])\b/i;

/** ORCID's last character checks the others (ISO 7064 11-2). */
export function orcidId(text: string): string | null {
  const id = orcidPattern.exec(text)?.[1].toUpperCase();
  if (!id) return null;
  const digits = id.replace(/-/g, "");
  let total = 0;
  for (const digit of digits.slice(0, 15)) total = (total + Number(digit)) * 2;
  const check = (12 - (total % 11)) % 11;
  return digits[15] === (check === 10 ? "X" : String(check)) ? id : null;
}

export class LibrarySources {
  private readonly listings = new Map<string, Found>();

  constructor(private readonly deps: SourcesDeps) {}

  /** The people a name can stand for. */
  authors(name: string): Promise<AuthorSearch> {
    return findAuthors(this.deps.http, name);
  }

  async list(
    text: string,
    kind: SourceKind,
    libraryId?: string,
  ): Promise<SourceListing> {
    const query = text.trim();
    if (!query) throw new Error("Say where to look first.");
    const found = await this.find(query, kind);
    const seen = new Set<string>();
    const listed = found.drafts.length;
    const papers = found.drafts.filter((draft) => {
      const key = (draft.doi || draft.arxiv || "").toLowerCase();
      if (!draft.title || (key && seen.has(key))) return false;
      if (key) seen.add(key);
      return true;
    });
    // A paper listed twice is not one that is missing.
    const total = found.total - (listed - papers.length);
    found.drafts = papers.slice(0, maxEntries);
    if (!found.drafts.length)
      throw new Error(`${found.service} lists no papers for ${found.name || query}.`);
    const id = newId();
    // Only what may still be on the screen is kept.
    this.listings.set(id, found);
    for (const old of [...this.listings.keys()].slice(0, -5)) this.listings.delete(old);
    const known = this.known(libraryId);
    return {
      id,
      name: found.name,
      service: found.service,
      total: Math.max(total, papers.length),
      entries: found.drafts.map((draft) => ({
        title: draft.title,
        authors: (draft.creators ?? [])
          .filter((creator) => creator.role === "author")
          .slice(0, 4)
          .map((creator) => creator.literal || creator.family)
          .join(", "),
        year: yearOf(draft.date ?? ""),
        venue: draft.containerTitle || draft.publisher || "",
        itemId: known.find(draft)?.id ?? null,
      })),
    };
  }

  async add(
    listingId: string,
    indexes: number[],
    collectionId: string | null,
    libraryId?: string,
  ): Promise<ImportResult> {
    const found = this.listings.get(listingId);
    if (!found) throw new Error("That list is out of date. Look it up again.");
    const chosen = [...new Set(indexes)].flatMap((index) => found.drafts[index] ?? []);
    if (!chosen.length) throw new Error("Choose at least one paper.");
    const known = this.known(this.deps.store.place(collectionId, libraryId).libraryId);
    const fresh = chosen.filter((draft) => !known.find(draft));
    const complete = found.putCodes
      ? await this.complete(fresh, found.orcid ?? "", found.putCodes)
      : new Map<ItemDraft, ItemDraft>();
    const result = await this.deps.store.addAll(
      chosen.map((draft) => this.withPdfLink(complete.get(draft) ?? draft)),
      collectionId,
      libraryId,
    );
    return { ...result, failed: 0 };
  }

  private known(libraryId = mainLibraryId) {
    return new DuplicateIndex(this.deps.store.itemsIn(libraryId));
  }

  private withPdfLink(draft: ItemDraft): ItemDraft {
    const link = this.deps.wantsPdfLinks() ? draft.pdfUrls?.[0] : undefined;
    if (!link || draft.attachments?.length) return draft;
    return {
      ...draft,
      attachments: [
        {
          id: newId(),
          kind: "link",
          title: "PDF",
          url: link.url,
          contentType: "application/pdf",
          source: link.source,
          addedAt: new Date().toISOString(),
        },
      ],
    };
  }

  private async find(query: string, kind: SourceKind): Promise<Found> {
    if (kind === "author") return this.author(query);
    // What was pasted says more than the choice next to it.
    if (orcidPattern.test(query)) {
      const id = orcidId(query);
      if (!id) throw new Error(`${query} is not a valid ORCID iD. Check its digits.`);
      return this.orcid(id);
    }
    const address = webUrl(
      /^[\w-]+(?:\.[\w-]+)+\//.test(query) ? `https://${query}` : query,
    );
    if (address) return this.address(new URL(address));
    if (kind === "arxiv-author")
      return this.arxiv(`au:"${query.replace(/"/g, " ")}"`, query, "submittedDate");
    if (kind === "arxiv-topic") {
      const isQuery = /\b(?:au|ti|abs|cat|co|jr|all):/.test(query);
      const words = query.match(/"[^"]+"|[^\s"]+/g) ?? [];
      return this.arxiv(
        isQuery ? query : words.map((word) => `all:${word}`).join(" AND "),
        query,
        isQuery ? "submittedDate" : "relevance",
      );
    }
    throw new Error(
      kind === "orcid"
        ? "An ORCID iD looks like 0000-0002-1825-0097."
        : "Paste a web address, such as a HAL author page, a public Zotero group or a .bib file.",
    );
  }

  private async address(url: URL): Promise<Found> {
    const host = url.hostname.replace(/^www\./, "");
    const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
    if (/(?:^|\.)arxiv\.org$/.test(host)) {
      const search = url.searchParams.get("query");
      if (parts[0] === "a" && parts[1]) return this.arxivAuthorPage(parts[1]);
      if (parts[0] === "list" && parts[1])
        return this.arxiv(`cat:${parts[1]}`, `arXiv ${parts[1]}`, "submittedDate");
      if (parts[0] === "search" && search)
        return url.searchParams.get("searchtype") === "author"
          ? this.find(search, "arxiv-author")
          : this.find(search, "arxiv-topic");
    }
    if (host === "cv.hal.science" || host === "cv.archives-ouvertes.fr") {
      if (parts[0]) return this.hal(parts[0]);
    }
    if (host === "zotero.org" && parts[0] === "groups" && /^\d+$/.test(parts[1] ?? ""))
      return this.zotero(parts);
    if (host === "dblp.org" && !/\.bib$/.test(url.pathname))
      throw new Error(
        "DBLP does not let apps read its pages. Export BibTeX there and use Import.",
      );
    const { body } = await this.deps.http.text(
      url.toString(),
      "application/x-bibtex, application/json;q=0.9, text/plain;q=0.8, */*;q=0.5",
    );
    const looksRight = /^\s*[[{]/.test(body) || /@\w+\s*\{/.test(body);
    if (!looksRight || /^\s*<(?:!doctype|html)/i.test(body))
      throw new Error("There is no BibTeX or CSL-JSON at that address.");
    const drafts = this.deps.parse(body);
    const file = (parts.at(-1) ?? "")
      .replace(/\.\w+$/, "")
      .replace(/[_-]+/g, " ")
      .trim();
    return { name: file || host, service: host, drafts, total: 0 };
  }

  // --- arXiv -----------------------------------------------------------------

  private async arxiv(
    query: string,
    name: string,
    sortBy: "submittedDate" | "relevance",
  ): Promise<Found> {
    const url = new URL("https://export.arxiv.org/api/query");
    url.searchParams.set("search_query", query);
    url.searchParams.set("max_results", String(arxivPage));
    url.searchParams.set("sortBy", sortBy);
    url.searchParams.set("sortOrder", "descending");
    const { body } = await this.deps.http.text(url.toString(), "application/atom+xml");
    const drafts = draftsFromAtom(body);
    const total = Number(/<opensearch:totalResults[^>]*>(\d+)</.exec(body)?.[1] ?? 0);
    return { name, service: "arXiv", drafts, total };
  }

  private async arxivAuthorPage(author: string): Promise<Found> {
    const { body } = await this.deps.http.text(
      `https://arxiv.org/a/${encodeURIComponent(author)}.atom`,
      "application/atom+xml",
    );
    const drafts = draftsFromAtom(body);
    const name = /<title[^>]*>([^<]*?)['’]s? articles on arXiv/i.exec(body)?.[1];
    return {
      name: oneLine(name, 100) || author.replace(/_\d+$/, "").replace(/_/g, " "),
      service: "arXiv",
      drafts,
      total: 0,
    };
  }

  // --- HAL and Zotero ----------------------------------------------------------

  private async hal(author: string): Promise<Found> {
    const url = new URL("https://api.archives-ouvertes.fr/search/");
    url.searchParams.set("q", `authIdHal_s:"${author.replace(/["\\]/g, "")}"`);
    url.searchParams.set("wt", "bibtex");
    url.searchParams.set("rows", String(maxEntries));
    url.searchParams.set("sort", "producedDate_tdate desc");
    const { body } = await this.deps.http.text(url.toString(), "*/*");
    // HAL's own keys ("hora:hal-01417930") would not match the person's style.
    const drafts = (body.trim() ? this.deps.parse(body) : []).map((draft) => ({
      ...draft,
      citationKey: "",
      source: "HAL",
    }));
    const name = author
      .split("-")
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(" ");
    return { name, service: "HAL", drafts, total: 0 };
  }

  private async zotero(parts: string[]): Promise<Found> {
    const group = parts[1];
    const at = parts.indexOf("collections");
    const collection = at > 0 && /^[A-Z0-9]{8}$/.test(parts[at + 1] ?? "");
    const base = `https://api.zotero.org/groups/${group}${collection ? `/collections/${parts[at + 1]}` : ""}/items/top`;
    const drafts: ItemDraft[] = [];
    try {
      const page = async (start: number) => {
        const ask = () =>
          this.deps.http.text(
            `${base}?format=bibtex&limit=100&start=${start}`,
            "application/x-bibtex",
          );
        // Large groups make Zotero stumble now and then.
        const { body } = await ask().catch(async (error: unknown) => {
          if (!(error instanceof HttpError) || (error.status ?? 0) < 500) throw error;
          await sleep(this.deps.retryPause ?? 1500);
          return ask();
        });
        return body.trim() ? this.deps.parse(body) : [];
      };
      // Notes and files are left out of BibTeX, so a page can be short; only an
      // empty one is the end. After the first, two pages at a time.
      drafts.push(...(await page(0)));
      for (let start = 100; drafts.length && start < maxEntries; start += 200) {
        const pages = await Promise.all([0, 100].map((at) => page(start + at)));
        drafts.push(...pages.flat());
        if (pages.some((entries) => !entries.length)) break;
      }
    } catch (error) {
      if (error instanceof HttpError && (error.status === 403 || error.status === 404))
        throw new Error("That Zotero group is not public, or does not exist.", {
          cause: error,
        });
      throw error;
    }
    const slug = parts[2] && parts[2] !== "collections" ? parts[2] : "";
    return {
      name: slug.replace(/[_-]+/g, " ").trim() || `Zotero group ${group}`,
      service: "Zotero",
      drafts,
      total: 0,
    };
  }

  // --- An author ---------------------------------------------------------------

  /** `query` is a name, or who was chosen: an OpenAlex id, an ORCID iD or both. */
  private async author(query: string): Promise<Found> {
    let id = openAlexAuthorId(query);
    let orcid = orcidId(query);
    if (!id && !orcid) {
      if (orcidPattern.test(query))
        throw new Error(`${query} is not a valid ORCID iD. Check its digits.`);
      const { matches } = await this.authors(query);
      if (!matches.length)
        throw new Error(
          `No papers were found for an author called ${query}. Check the spelling, or use their ORCID iD.`,
        );
      if (matches.length > 1)
        throw new Error(
          `${matches.length} people are called ${query}. Say which one, by the code in brackets: ${matches
            .slice(0, 10)
            .map(
              (person) =>
                `${[person.name, person.institution, person.topics[0], person.papers === null ? "" : `${person.papers} papers`].filter(Boolean).join(", ")} [${person.id || person.orcid}]`,
            )
            .join("; ")}.`,
        );
      id = matches[0].id || null;
      orcid = matches[0].orcid || null;
    }
    id ??= await openAlexAuthorOf(this.deps.http, orcid!);
    if (!id) return this.orcid(orcid!);
    const [works, record] = await Promise.allSettled([
      openAlexWorks(this.deps.http, id, maxEntries),
      orcid ? this.orcid(orcid) : Promise.reject(new Error("No ORCID iD.")),
    ]);
    const own = record.status === "fulfilled" ? record.value : null;
    if (works.status === "rejected") {
      if (own?.drafts.length) return own;
      throw works.reason;
    }
    const drafts = withoutCopies(works.value.drafts);
    const total = works.value.total - (works.value.drafts.length - drafts.length);
    // What the person put on their own record and OpenAlex does not have. The
    // same title is the same paper here: one author, two copies of it.
    const keys = (draft: ItemDraft) => {
      const title = normalizedTitle(draft.title);
      return [draft.doi, draft.arxiv, title.length >= 12 ? title : ""].flatMap((key) =>
        key ? [key.toLowerCase()] : [],
      );
    };
    const seen = new Set(drafts.flatMap(keys));
    const missing = (own?.drafts ?? []).filter(
      (draft) => !keys(draft).some((key) => seen.has(key)),
    );
    return {
      name: own?.name || works.value.name || id,
      service: missing.length ? "OpenAlex and ORCID" : "OpenAlex",
      drafts: [...drafts, ...missing].sort((a, b) =>
        (b.date ?? "").localeCompare(a.date ?? ""),
      ),
      total: total + missing.length,
      orcid: orcid ?? undefined,
      putCodes: own?.putCodes ?? new Map(),
    };
  }

  // --- ORCID -------------------------------------------------------------------

  private async orcid(id: string): Promise<Found> {
    const base = `https://pub.orcid.org/v3.0/${id}`;
    let works: { group?: unknown };
    try {
      works = await this.deps.http.json(`${base}/works`);
    } catch (error) {
      if (error instanceof HttpError && error.status === 404)
        throw new Error(`There is no public ORCID record ${id}.`, { cause: error });
      throw error;
    }
    const details = await this.deps.http
      .json<{
        name?: Record<string, { value?: string } | null>;
      }>(`${base}/personal-details`)
      .catch(() => ({ name: undefined }));
    const name =
      details.name?.["credit-name"]?.value ||
      [details.name?.["given-names"]?.value, details.name?.["family-name"]?.value]
        .filter(Boolean)
        .join(" ");
    const putCodes = new Map<ItemDraft, number>();
    const drafts: ItemDraft[] = [];
    for (const group of asList(works.group)) {
      const read = draftFromOrcid(asList(group["work-summary"]));
      if (!read) continue;
      drafts.push(read.draft);
      putCodes.set(read.draft, read.putCode);
    }
    drafts.sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
    return {
      name: oneLine(name, 100) || id,
      service: "ORCID",
      drafts,
      total: 0,
      orcid: id,
      putCodes,
    };
  }

  /**
   * ORCID lists titles, not full records, and OpenAlex is loose with venues and
   * the parts of names. The registries give the rest, many papers per request;
   * what they do not know keeps what the list said.
   */
  private async complete(
    drafts: ItemDraft[],
    id: string,
    putCodes: Map<ItemDraft, number>,
  ): Promise<Map<ItemDraft, ItemDraft>> {
    const complete = new Map<ItemDraft, ItemDraft>();
    const fromOrcid = drafts.filter((draft) => putCodes.has(draft));
    const onArxiv = fromOrcid.filter((draft) => draft.arxiv);
    const withDoi = drafts.filter((draft) =>
      // A listed conference beats arXiv's word that it is a preprint.
      putCodes.has(draft)
        ? draft.doi && !draft.arxiv
        : draft.doi && !/^10\.48550\//.test(draft.doi),
    );
    const arxiv = async () => {
      for (const [index, batch] of inBatches(onArxiv, 100).entries()) {
        if (index) await sleep(this.deps.arxivPause ?? 3000);
        const ids = batch.map((draft) => draft.arxiv).join(",");
        const answer = await this.deps.http
          .text(
            `https://export.arxiv.org/api/query?id_list=${encodeURIComponent(ids)}&max_results=${batch.length}`,
            "application/atom+xml",
          )
          .catch(() => null);
        const byId = new Map(
          draftsFromAtom(answer?.body ?? "").map((draft) => [draft.arxiv, draft]),
        );
        for (const draft of batch) {
          const full = byId.get(draft.arxiv);
          if (full) complete.set(draft, full);
        }
      }
    };
    const crossref = async () => {
      for (const batch of inBatches(
        withDoi.filter((draft) => !/[,\s]/.test(draft.doi!)),
        crossrefBatch,
      )) {
        const filter = batch.map((draft) => `doi:${draft.doi}`).join(",");
        const answer = await this.deps.http
          .json<{
            message?: { items?: unknown };
          }>(
            `https://api.crossref.org/works?rows=${batch.length}&filter=${encodeURIComponent(filter)}`,
          )
          .catch(() => null);
        const byDoi = new Map(
          asList(answer?.message?.items).map((record) => [
            cleanDoi(String(record.DOI ?? "")).toLowerCase(),
            record,
          ]),
        );
        for (const draft of batch) {
          const record = byDoi.get(draft.doi!.toLowerCase());
          const full = record ? draftFromCsl(record) : null;
          if (full?.title)
            complete.set(draft, {
              ...full,
              doi: full.doi || draft.doi,
              arxiv: full.arxiv || draft.arxiv,
              abstract: full.abstract || draft.abstract,
              containerTitle: full.containerTitle || draft.containerTitle,
              creators: full.creators?.length ? full.creators : draft.creators,
              // The free copy OpenAlex knows opens for anyone.
              pdfUrls: [...(draft.pdfUrls ?? []), ...(full.pdfUrls ?? [])],
              source: "Crossref",
            });
        }
      }
    };
    await Promise.all([arxiv(), crossref()]);

    // DOIs of other registries (DataCite, mEDRA…), a few at a time.
    const left = withDoi
      .filter((draft) => putCodes.has(draft) && !complete.has(draft))
      .slice(0, 200);
    await Promise.all(
      Array.from({ length: 3 }, async () => {
        for (let draft = left.shift(); draft; draft = left.shift()) {
          const full = await this.deps.fetchers.doi(draft.doi!).catch(() => null);
          if (full) complete.set(draft, full);
        }
      }),
    );

    // The rest: at least the authors, as the ORCID record has them.
    const unknown = fromOrcid.filter((draft) => !complete.has(draft));
    for (const batch of inBatches(unknown, 50)) {
      const codes = batch.map((draft) => putCodes.get(draft)).join(",");
      const answer = await this.deps.http
        .json<{ bulk?: unknown }>(`https://pub.orcid.org/v3.0/${id}/works/${codes}`)
        .catch(() => null);
      for (const entry of asList(answer?.bulk)) {
        const work = asRecord(entry.work);
        const draft = batch.find((one) => putCodes.get(one) === work["put-code"]);
        if (!draft) continue;
        const creators = asList(asRecord(work.contributors).contributor)
          .map((person) => parseName(valueOf(person["credit-name"])))
          .filter((creator) => creator.family || creator.literal);
        if (creators.length) complete.set(draft, { ...draft, creators });
      }
    }
    return complete;
  }
}

/**
 * OpenAlex can list one work several times, such as each version of a dataset.
 * A copy has the same title, authors, year and type; a preprint and its journal
 * version are two entries, as everywhere in the library.
 */
function withoutCopies(drafts: ItemDraft[]): ItemDraft[] {
  const kept = new Map<string, ItemDraft>();
  drafts.forEach((draft, index) => {
    const title = normalizedTitle(draft.title);
    const authors = (draft.creators ?? []).map((one) => one.family || one.literal);
    // "Editorial" by the same person twice is two texts.
    const sure = title.length >= 12 ? authors.length > 0 : title && authors.length > 2;
    const key = sure
      ? JSON.stringify([title, authors, yearOf(draft.date ?? ""), draft.type])
      : String(index);
    const first = kept.get(key);
    // The one that says where it was published is the better record.
    if (!first || (!first.containerTitle && draft.containerTitle)) kept.set(key, draft);
  });
  return [...kept.values()];
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function inBatches<T>(list: T[], size: number): T[][] {
  const batches: T[][] = [];
  for (let i = 0; i < list.length; i += size) batches.push(list.slice(i, i + size));
  return batches;
}

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" ? (value as Record<string, unknown>) : {};
const asList = (value: unknown): Array<Record<string, unknown>> =>
  Array.isArray(value) ? value.map(asRecord) : [];
const valueOf = (value: unknown) => oneLine(asRecord(value).value, 1000);

function draftsFromAtom(xml: string): ItemDraft[] {
  return (xml.match(/<entry\b[^>]*>[\s\S]*?<\/entry>/gi) ?? []).flatMap(
    (entry) => draftFromArxivAtom(entry) ?? [],
  );
}

const orcidTypes: Record<string, ItemType> = {
  "journal-article": "article-journal",
  "magazine-article": "article-journal",
  "review-article": "article-journal",
  "conference-paper": "paper-conference",
  "conference-abstract": "paper-conference",
  "conference-poster": "paper-conference",
  "conference-proceedings": "paper-conference",
  preprint: "preprint",
  "working-paper": "preprint",
  book: "book",
  "edited-book": "book",
  "book-chapter": "chapter",
  dissertation: "thesis",
  "dissertation-thesis": "thesis",
  report: "report",
  "data-set": "dataset",
};

/** One work: the versions of it that different services put on the record. */
function draftFromOrcid(
  summaries: Array<Record<string, unknown>>,
): { draft: ItemDraft; putCode: number } | null {
  const idOf = (summary: Record<string, unknown>, type: string) => {
    const ids = asList(asRecord(summary["external-ids"])["external-id"]).filter(
      (entry) =>
        String(entry["external-id-type"]).toLowerCase() === type &&
        // "part-of" is the ISSN or ISBN of the volume.
        entry["external-id-relationship"] !== "part-of",
    );
    const own = ids.find((entry) => entry["external-id-relationship"] === "self");
    return String((own ?? ids[0])?.["external-id-value"] ?? "");
  };
  const best =
    summaries.find((summary) => cleanDoi(idOf(summary, "doi"))) ?? summaries[0];
  const title = valueOf(asRecord(asRecord(best).title).title);
  if (!best || !title) return null;
  const date = asRecord(best["publication-date"]);
  const doi = cleanDoi(idOf(best, "doi"));
  const link = webUrl(valueOf(best.url));
  return {
    putCode: Number(best["put-code"]),
    draft: {
      type: orcidTypes[String(best.type)] ?? "other",
      title,
      creators: [],
      date: normalizeDate(
        [valueOf(date.year), valueOf(date.month), valueOf(date.day)]
          .filter(Boolean)
          .join("-"),
      ),
      containerTitle: valueOf(best["journal-title"]),
      doi,
      arxiv:
        cleanArxiv(/^10\.48550\/arxiv\.(.+)$/i.exec(doi)?.[1] ?? "") ||
        cleanArxiv(idOf(best, "arxiv")),
      isbn: cleanIsbn(idOf(best, "isbn")),
      pmid: /^\d{1,9}$/.exec(idOf(best, "pmid"))?.[0] ?? "",
      url: link ?? (doi ? `https://doi.org/${doi}` : ""),
      tags: [],
      source: "ORCID",
    },
  };
}
