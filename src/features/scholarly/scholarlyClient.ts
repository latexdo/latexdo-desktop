import type {
  ScholarlyFetchOptions,
  ScholarlyPaper,
  ScholarlyProvider,
  ScholarlySearchOptions,
} from "./scholarlyTypes";

export const defaultScholarlyTimeoutMs = 9000;
export const defaultScholarlyRetryDelayMs = 300;
export const defaultProviderCooldownMs = 10 * 60 * 1000;
/** Names kept per paper; a few collaborations have thousands. */
const maxAuthors = 100;

export class ScholarlyHttpError extends Error {
  retryable: boolean;
  status?: number;
  retryAfterMs?: number;

  constructor(
    message: string,
    retryable: boolean,
    status?: number,
    retryAfterMs?: number,
  ) {
    super(message);
    this.name = "ScholarlyHttpError";
    this.retryable = retryable;
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

interface ScholarlyDesktopApi {
  fetchScholarlyJson?: (url: string) => Promise<unknown>;
}

const providerCooldownUntil = new Map<ScholarlyProvider, number>();

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isDesktopFetchEnvelope(
  value: unknown,
): value is
  | { ok: true; json: unknown }
  | { ok: false; status?: number; retryAfterMs?: number; error?: string } {
  return isRecord(value) && typeof value.ok === "boolean";
}

function readString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function readNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function firstString(value: unknown): string | undefined {
  if (typeof value === "string") return readString(value);
  if (!Array.isArray(value)) return undefined;
  for (const item of value) {
    const text = readString(item);
    if (text) return text;
  }
  return undefined;
}

const htmlEntities: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

export function cleanText(value: string): string {
  return (
    value
      .replace(/<[^>]+>/g, " ")
      // Crossref returns titles and venues HTML-escaped ("Fuzzy Systems &amp; …").
      .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (entity, name: string) => {
        if (name[0] === "#") {
          const code =
            name[1].toLowerCase() === "x"
              ? Number.parseInt(name.slice(2), 16)
              : Number.parseInt(name.slice(1), 10);
          return Number.isFinite(code) ? String.fromCodePoint(code) : entity;
        }
        return htmlEntities[name.toLowerCase()] ?? entity;
      })
      .replace(/[{}]/g, "")
      .replace(/\s+/g, " ")
      .trim()
  );
}

export function normalizeDoi(value: string | undefined): string {
  return (
    (value ?? "")
      .trim()
      .toLowerCase()
      // A .bib file may write "_" as "\_" and wrap the DOI in braces.
      .replace(/[\\{}]/g, "")
      .replace(/^(?:https?:\/\/)?(?:(?:dx|www)\.)?doi\.org\//, "")
      .replace(/^doi:/, "")
      .trim()
      .replace(/[.,;]+$/, "")
  );
}

export function doiToUrl(doi: string | undefined): string | undefined {
  const normalized = normalizeDoi(doi);
  return normalized ? `https://doi.org/${normalized}` : undefined;
}

export function normalizeTitle(value: string | undefined): string {
  return (value ?? "")
    .toLowerCase()
    .replace(/\\[a-zA-Z]+/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(the|a|an)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}

export function abortError(): DOMException {
  return new DOMException("Scholarly metadata request aborted", "AbortError");
}

export function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === "AbortError") ||
    (error instanceof Error && error.name === "AbortError")
  );
}

export function providerOnCooldown(provider: ScholarlyProvider): boolean {
  return (providerCooldownUntil.get(provider) ?? 0) > Date.now();
}

export function rememberProviderFailure(
  provider: ScholarlyProvider,
  error: unknown,
): void {
  if (!(error instanceof ScholarlyHttpError)) return;
  if (error.status === 429) {
    providerCooldownUntil.set(
      provider,
      Date.now() + (error.retryAfterMs ?? defaultProviderCooldownMs),
    );
  }
}

export function providerErrorLabel(
  provider: ScholarlyProvider,
  error: unknown,
): string {
  if (error instanceof Error) return `${provider}: ${error.message}`;
  return `${provider}: request failed`;
}

export function desktopScholarlyFetcher(): typeof fetch | undefined {
  const api =
    typeof window === "undefined"
      ? undefined
      : (window.latexdo as ScholarlyDesktopApi | undefined);
  if (typeof api?.fetchScholarlyJson !== "function") return undefined;

  return async (input, init) => {
    const signal = init?.signal;
    if (signal?.aborted) throw abortError();
    const request = api.fetchScholarlyJson?.(requestUrl(input));
    if (!request) throw new Error("Scholarly metadata API is unavailable.");

    const json = signal
      ? await new Promise<unknown>((resolve, reject) => {
          const onAbort = () => reject(abortError());
          signal.addEventListener("abort", onAbort, { once: true });
          request.then(resolve, reject).finally(() => {
            signal.removeEventListener("abort", onAbort);
          });
        })
      : await request;

    if (isDesktopFetchEnvelope(json)) {
      if (json.ok) {
        return new Response(JSON.stringify(json.json), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ error: json.error ?? "Request failed" }), {
        status: json.status ?? 502,
        headers: {
          "Content-Type": "application/json",
          ...(json.retryAfterMs
            ? { "x-latexdo-retry-after-ms": String(json.retryAfterMs) }
            : {}),
        },
      });
    }

    return new Response(JSON.stringify(json), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };
}

export function scholarlyFetcher(custom?: typeof fetch): typeof fetch | undefined {
  if (custom) return custom;
  return (
    desktopScholarlyFetcher() ??
    (typeof fetch === "function" ? fetch.bind(globalThis) : undefined)
  );
}

/*
 * Crossref answers one request at a time: one search, or five lookups of a
 * known DOI, per second. More are refused, and a refusal is not an answer.
 */
let crossrefTurn: Promise<void> = Promise.resolve();

async function crossrefSlot(
  url: URL,
  signal: AbortSignal | undefined,
): Promise<() => void> {
  const previous = crossrefTurn;
  let finish = () => {};
  crossrefTurn = new Promise((resolve) => {
    finish = resolve;
  });
  await previous;
  if (signal?.aborted) {
    finish();
    throw abortError();
  }
  const pause = url.pathname === "/works" ? 1000 : 200;
  const started = Date.now();
  return () => setTimeout(finish, Math.max(0, started + pause - Date.now()));
}

function wait(ms: number, signal: AbortSignal | undefined): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  if (signal?.aborted) {
    return Promise.reject(abortError());
  }
  return new Promise((resolve, reject) => {
    function cleanup() {
      signal?.removeEventListener("abort", onAbort);
    }
    const timer = setTimeout(() => {
      cleanup();
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      cleanup();
      reject(abortError());
    }
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export async function fetchJson(
  url: string,
  options: ScholarlyFetchOptions = {},
): Promise<unknown> {
  const fetcher = options.fetcher ?? scholarlyFetcher();
  if (!fetcher) throw new Error("Scholarly metadata fetch is unavailable.");

  const timeoutMs = options.timeoutMs ?? defaultScholarlyTimeoutMs;
  const retryDelayMs = options.retryDelayMs ?? defaultScholarlyRetryDelayMs;
  const address = new URL(url);
  const queued = !options.fetcher && address.hostname === "api.crossref.org";
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    // The time limit starts once it is this request's turn.
    const release = queued ? await crossrefSlot(address, options.signal) : undefined;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    const onAbort = () => controller.abort();
    options.signal?.addEventListener("abort", onAbort, { once: true });

    try {
      const response = await fetcher(url, {
        signal: controller.signal,
        headers: { Accept: "application/json" },
      });
      if (!response.ok) {
        const retryAfterMs = Number(response.headers.get("x-latexdo-retry-after-ms"));
        throw new ScholarlyHttpError(
          `HTTP ${response.status} from ${address.hostname}`,
          response.status >= 500 || (queued && response.status === 429),
          response.status,
          Number.isFinite(retryAfterMs) && retryAfterMs > 0 ? retryAfterMs : undefined,
        );
      }
      return await response.json();
    } catch (error) {
      if (options.signal?.aborted) throw error;
      // Our own time limit, not the person's wish to stop.
      if (isAbortError(error) && controller.signal.aborted) {
        throw new ScholarlyHttpError(`${address.hostname} took too long`, false);
      }
      if (isAbortError(error)) throw error;
      lastError = error;
      const retryable =
        error instanceof ScholarlyHttpError ? error.retryable : attempt === 0;
      if (!retryable || attempt === 1) break;
      await wait(retryDelayMs, options.signal);
    } finally {
      release?.();
      clearTimeout(timeout);
      options.signal?.removeEventListener("abort", onAbort);
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("Scholarly metadata request failed");
}

function searchWords(value: string): string {
  return value
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim()
    .slice(0, 300);
}

function isNotFound(error: unknown): boolean {
  return error instanceof ScholarlyHttpError && error.status === 404;
}

// ── OpenAlex ──────────────────────────────────────────────────────────────

function openAlexAuthors(work: Record<string, unknown>): string[] {
  const authorships = Array.isArray(work.authorships) ? work.authorships : [];
  return authorships
    .map((authorship) => {
      if (!isRecord(authorship) || !isRecord(authorship.author)) return undefined;
      return readString(authorship.author.display_name);
    })
    .filter((author): author is string => Boolean(author));
}

function openAlexVenue(work: Record<string, unknown>): string | undefined {
  const primaryLocation = isRecord(work.primary_location)
    ? work.primary_location
    : undefined;
  const source =
    primaryLocation && isRecord(primaryLocation.source)
      ? primaryLocation.source
      : undefined;
  const bestOa = isRecord(work.best_oa_location) ? work.best_oa_location : undefined;
  const bestOaSource = bestOa && isRecord(bestOa.source) ? bestOa.source : undefined;
  const hostVenue = isRecord(work.host_venue) ? work.host_venue : undefined;
  return (
    readString(source?.display_name) ??
    readString(bestOaSource?.display_name) ??
    readString(hostVenue?.display_name)
  );
}

/** OpenAlex gives an abstract as each word with the places it stands at. */
function openAlexAbstract(index: unknown): string {
  if (!isRecord(index)) return "";
  const words: string[] = [];
  for (const [word, places] of Object.entries(index)) {
    if (!Array.isArray(places)) continue;
    for (const place of places)
      if (typeof place === "number" && place >= 0 && place < 5000) words[place] = word;
  }
  return cleanText(words.filter(Boolean).join(" "));
}

export function paperFromOpenAlex(work: unknown): ScholarlyPaper | null {
  if (!isRecord(work)) return null;
  if (work.is_paratext === true) return null;
  const title = cleanText(
    readString(work.display_name) ?? readString(work.title) ?? "",
  );
  if (!title) return null;

  const primaryLocation = isRecord(work.primary_location)
    ? work.primary_location
    : undefined;
  const bestOa = isRecord(work.best_oa_location) ? work.best_oa_location : undefined;
  const doi = normalizeDoi(readString(work.doi));
  const doiUrl = doiToUrl(doi);
  const landingUrl =
    doiUrl ??
    readString(primaryLocation?.landing_page_url) ??
    readString(bestOa?.landing_page_url) ??
    readString(work.id);
  const authors = openAlexAuthors(work);
  const pdfUrl = readString(primaryLocation?.pdf_url) ?? readString(bestOa?.pdf_url);
  const abstract = openAlexAbstract(work.abstract_inverted_index);

  return {
    provider: "OpenAlex",
    sourceId: readString(work.id),
    title,
    authors: authors.slice(0, maxAuthors),
    // OpenAlex itself stops at 100 names.
    ...(authors.length >= maxAuthors ? { moreAuthors: true } : {}),
    ...(work.is_retracted === true ? { retracted: true } : {}),
    year: readNumber(work.publication_year) ?? null,
    venue: openAlexVenue(work),
    doi: doi || undefined,
    url: landingUrl,
    pdfUrl,
    ...(abstract ? { abstract } : {}),
    citationCount: readNumber(work.cited_by_count),
    providerScore: readNumber(work.relevance_score),
  };
}

async function openAlexWorks(
  params: Record<string, string>,
  options: ScholarlySearchOptions,
): Promise<ScholarlyPaper[]> {
  const url = new URL("https://api.openalex.org/works");
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  const json = await fetchJson(url.toString(), options);
  if (!isRecord(json) || !Array.isArray(json.results)) return [];
  return json.results
    .map(paperFromOpenAlex)
    .filter((paper): paper is ScholarlyPaper => Boolean(paper))
    .filter((paper) => options.includeRetracted || !paper.retracted);
}

export function searchOpenAlex(
  query: string,
  options: ScholarlySearchOptions = {},
): Promise<ScholarlyPaper[]> {
  return openAlexWorks(
    {
      search: query,
      "per-page": String(options.perProviderLimit ?? 5),
    },
    options,
  );
}

/** Searches titles only; the names and the year do not blur the result. */
export function searchOpenAlexByTitle(
  title: string,
  options: ScholarlySearchOptions = {},
): Promise<ScholarlyPaper[]> {
  return openAlexWorks(
    {
      // Commas, colons and bars are part of the filter's own language.
      filter: `title.search:${searchWords(title)}`,
      "per-page": String(options.perProviderLimit ?? 5),
    },
    options,
  );
}

export function lookupOpenAlexByDoi(
  doi: string,
  options: ScholarlySearchOptions = {},
): Promise<ScholarlyPaper[]> {
  return openAlexWorks(
    {
      filter: `doi:${normalizeDoi(doi)}`,
      "per-page": "5",
    },
    options,
  );
}

// ── Crossref ──────────────────────────────────────────────────────────────

function crossrefAuthors(item: Record<string, unknown>): string[] {
  const authors =
    Array.isArray(item.author) && item.author.length
      ? item.author
      : Array.isArray(item.editor)
        ? item.editor
        : [];
  return authors
    .map((author) => {
      if (!isRecord(author)) return undefined;
      const given = readString(author.given);
      const family = readString(author.family);
      return (
        [given ?? "", family ?? ""].join(" ").replace(/\s+/g, " ").trim() ||
        // A group, such as "The ATLAS Collaboration".
        readString(author.name)
      );
    })
    .filter((author): author is string => Boolean(author));
}

function crossrefRetracted(item: Record<string, unknown>, title: string): boolean {
  if (/^(?:retracted|withdrawn)\b/i.test(title)) return true;
  const updates = Array.isArray(item["updated-by"]) ? item["updated-by"] : [];
  return updates.some(
    (update) =>
      isRecord(update) &&
      /^(?:retraction|withdrawal|removal)$/.test(readString(update.type) ?? ""),
  );
}

function crossrefYear(item: Record<string, unknown>): number | null {
  const issued = isRecord(item.issued) ? item.issued : undefined;
  const dateParts = Array.isArray(issued?.["date-parts"])
    ? issued?.["date-parts"]
    : undefined;
  const firstPart = Array.isArray(dateParts?.[0]) ? dateParts[0] : undefined;
  const year = readNumber(firstPart?.[0]);
  return year ?? null;
}

export function paperFromCrossref(item: unknown): ScholarlyPaper | null {
  if (!isRecord(item)) return null;
  const mainTitle = cleanText(firstString(item.title) ?? "");
  if (!mainTitle) return null;
  // Crossref keeps "BERT: Pre-training…" whole, but some publishers split it.
  const subtitle = cleanText(firstString(item.subtitle) ?? "");
  const title =
    subtitle && !normalizeTitle(mainTitle).includes(normalizeTitle(subtitle))
      ? `${mainTitle}: ${subtitle}`
      : mainTitle;
  const authors = crossrefAuthors(item);
  const doi = normalizeDoi(readString(item.DOI));
  const type = readString(item.type);
  const venue = cleanText(firstString(item["container-title"]) ?? "");
  const abstract = cleanText(
    (readString(item.abstract) ?? "").replace(/<[^>]*>/g, " "),
  );
  return {
    provider: "Crossref",
    sourceId: doi || readString(item.URL),
    title,
    authors: authors.slice(0, maxAuthors),
    ...(authors.length > maxAuthors ? { moreAuthors: true } : {}),
    ...(crossrefRetracted(item, mainTitle) ? { retracted: true } : {}),
    year: crossrefYear(item),
    venue: venue || undefined,
    doi: doi || undefined,
    url: doiToUrl(doi) ?? readString(item.URL),
    ...(abstract ? { abstract } : {}),
    citationCount: readNumber(item["is-referenced-by-count"]),
    providerScore: readNumber(item.score),
    sourceType: type,
  };
}

async function crossrefWorks(
  params: Record<string, string>,
  options: ScholarlySearchOptions,
): Promise<ScholarlyPaper[]> {
  const url = new URL("https://api.crossref.org/works");
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  const json = await fetchJson(url.toString(), options);
  if (
    !isRecord(json) ||
    !isRecord(json.message) ||
    !Array.isArray(json.message.items)
  ) {
    return [];
  }
  return json.message.items
    .map(paperFromCrossref)
    .filter((paper): paper is ScholarlyPaper => Boolean(paper))
    .filter((paper) => options.includeRetracted || !paper.retracted);
}

export function searchCrossref(
  query: string,
  options: ScholarlySearchOptions = {},
): Promise<ScholarlyPaper[]> {
  return crossrefWorks(
    {
      "query.bibliographic": query,
      rows: String(options.perProviderLimit ?? 5),
    },
    options,
  );
}

/** Finds a paper by its title and its first authors' family names. */
export function searchCrossrefByTitle(
  title: string,
  authors: string[],
  options: ScholarlySearchOptions = {},
): Promise<ScholarlyPaper[]> {
  return crossrefWorks(
    {
      "query.title": searchWords(title),
      ...(authors.length ? { "query.author": searchWords(authors.join(" ")) } : {}),
      rows: String(options.perProviderLimit ?? 5),
    },
    options,
  );
}

/** The paper behind a DOI, or none when Crossref does not know it. */
export async function lookupCrossrefByDoi(
  doi: string,
  options: ScholarlySearchOptions = {},
): Promise<ScholarlyPaper[]> {
  try {
    const json = await fetchJson(
      `https://api.crossref.org/works/${encodeURIComponent(normalizeDoi(doi))}`,
      options,
    );
    const paper = isRecord(json) ? paperFromCrossref(json.message) : null;
    return paper ? [paper] : [];
  } catch (error) {
    if (isNotFound(error)) return [];
    throw error;
  }
}

// ── DataCite: arXiv, Zenodo and other repositories ────────────────────────

const dataCiteFields = "titles,creators,publicationYear,doi,url,publisher";

export function paperFromDataCite(record: unknown): ScholarlyPaper | null {
  const item = isRecord(record) ? record.attributes : undefined;
  if (!isRecord(item)) return null;
  const titles = Array.isArray(item.titles) ? item.titles : [];
  const title = cleanText(
    (isRecord(titles[0]) ? readString(titles[0].title) : undefined) ?? "",
  );
  if (!title) return null;
  const authors = (Array.isArray(item.creators) ? item.creators : []).flatMap(
    (creator) => {
      if (!isRecord(creator)) return [];
      const family = readString(creator.familyName);
      const name = family
        ? `${readString(creator.givenName) ?? ""} ${family}`.trim()
        : readString(creator.name);
      return name ? [name] : [];
    },
  );
  const doi = normalizeDoi(readString(item.doi));
  const publisher = isRecord(item.publisher) ? item.publisher.name : item.publisher;
  return {
    provider: "DataCite",
    sourceId: doi || undefined,
    title,
    authors: authors.slice(0, maxAuthors),
    ...(authors.length > maxAuthors ? { moreAuthors: true } : {}),
    year: readNumber(item.publicationYear) ?? null,
    venue: readString(publisher),
    doi: doi || undefined,
    url: doiToUrl(doi) ?? readString(item.url),
  };
}

export async function lookupDataCiteByDoi(
  doi: string,
  options: ScholarlySearchOptions = {},
): Promise<ScholarlyPaper[]> {
  try {
    const json = await fetchJson(
      `https://api.datacite.org/dois/${encodeURIComponent(normalizeDoi(doi))}`,
      options,
    );
    const paper = isRecord(json) ? paperFromDataCite(json.data) : null;
    return paper ? [paper] : [];
  } catch (error) {
    if (isNotFound(error)) return [];
    throw error;
  }
}

export async function searchDataCiteByTitle(
  title: string,
  authors: string[],
  options: ScholarlySearchOptions = {},
): Promise<ScholarlyPaper[]> {
  const url = new URL("https://api.datacite.org/dois");
  const names = authors.map((name) => `"${searchWords(name)}"`).join(" OR ");
  url.searchParams.set(
    "query",
    `titles.title:"${searchWords(title)}"${names ? ` AND creators.name:(${names})` : ""}`,
  );
  url.searchParams.set("page[size]", String(options.perProviderLimit ?? 5));
  url.searchParams.set("fields[dois]", dataCiteFields);
  const json = await fetchJson(url.toString(), options);
  if (!isRecord(json) || !Array.isArray(json.data)) return [];
  return json.data
    .map(paperFromDataCite)
    .filter((paper): paper is ScholarlyPaper => Boolean(paper));
}

// ── doi.org ───────────────────────────────────────────────────────────────

/** Whether anybody registered this DOI, with any agency. */
export async function doiExists(
  doi: string,
  options: ScholarlyFetchOptions = {},
): Promise<boolean> {
  try {
    const json = await fetchJson(
      `https://doi.org/api/handles/${encodeURIComponent(normalizeDoi(doi))}`,
      options,
    );
    return isRecord(json) && json.responseCode === 1;
  } catch (error) {
    if (isNotFound(error)) return false;
    throw error;
  }
}
