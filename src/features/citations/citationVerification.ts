/*
 * Does this reference exist, and is it described correctly? AI tools invent
 * references that look right: a made-up title on a real DOI, or a real title
 * with other authors. So a DOI alone proves nothing here: the title and the
 * authors on its record must be the entry's too.
 *
 * Crossref is asked first, then DataCite (arXiv, Zenodo), then OpenAlex, whose
 * free searches are few. Only the title, first authors and DOI are sent.
 */
import type { CitationEntry } from "../../latex/latexIndex";
import { citationHoverMarkdown } from "../../latex/citationHover";
import {
  doiExists,
  isAbortError,
  lookupCrossrefByDoi,
  lookupDataCiteByDoi,
  lookupOpenAlexByDoi,
  normalizeDoi,
  providerErrorLabel,
  providerOnCooldown,
  rememberProviderFailure,
  searchCrossrefByTitle,
  searchDataCiteByTitle,
  searchOpenAlexByTitle,
} from "../scholarly/scholarlyClient";
import {
  familyNames,
  matchAuthors,
  titleSimilarity,
} from "../scholarly/scholarlyMatching";
import type {
  ScholarlyPaper,
  ScholarlyProvider,
  ScholarlySearchOptions,
} from "../scholarly/scholarlyTypes";

export type CitationVerificationStatus =
  /** The record agrees with the entry. */
  | "verified"
  /** Most likely this paper, but something could not be confirmed. */
  | "probable"
  /** The entry contradicts the record: see `issue`. */
  | "mismatch"
  /** The paper exists and was withdrawn. */
  | "retracted"
  /** Nobody asked knows this paper. */
  | "unverified"
  /** Nobody could be asked. */
  | "error";

export type CitationIssue =
  /** The DOI is another paper's. */
  | "wrong-doi"
  /** Nobody registered this DOI. */
  | "unknown-doi"
  /** The paper exists, by other people. */
  | "authors";

export interface VerifiedPaper {
  provider: ScholarlyProvider;
  title: string;
  authors: string[];
  year: number | null;
  venue?: string;
  url?: string;
  doi?: string;
  citationCount?: number;
  score: number;
}

export interface CitationVerificationChecks {
  doi: "matched" | "conflict" | "missing" | "absent" | "unavailable";
  title: number;
  author: number;
  year: "matched" | "close" | "unmatched" | "unknown";
}

export interface CitationVerification {
  status: CitationVerificationStatus;
  issue?: CitationIssue;
  /** What a person should know or check, in one or two sentences. */
  note?: string;
  entry: CitationEntry;
  matches: VerifiedPaper[];
  checks: CitationVerificationChecks;
  providers: ScholarlyProvider[];
  error?: string;
  verifiedAt: number;
}

/** From here on, two titles name the same paper. */
const sameTitle = 0.75;
/** Below this the wording differs enough to say so. */
const exactTitle = 0.9;
/** Shares of the entry's authors that must be on the record. */
const enoughAuthors = 0.8;
const tooFewAuthors = 0.5;
const verificationConcurrency = 3;
const verificationTtlMs = 7 * 24 * 60 * 60 * 1000;
const verificationErrorTtlMs = 10 * 60 * 1000;

const verificationCache = new Map<string, CitationVerification>();
const verificationInFlight = new Map<string, Promise<CitationVerification>>();

function entryYear(entry: CitationEntry): number | null {
  const match = entry.year?.match(/\b(1[5-9]|20)\d{2}\b/);
  return match ? Number(match[0]) : null;
}

function fieldAuthor(entry: CitationEntry): string | undefined {
  return entry.author ?? entry.editor;
}

/** Everything the answer depends on, so a corrected entry is checked again. */
function verificationCacheKey(entry: CitationEntry): string {
  return JSON.stringify([
    entry.key,
    entry.title,
    fieldAuthor(entry),
    entry.year,
    entryDoi(entry),
  ]);
}

const arxivId = String.raw`(\d{4}\.\d{4,5}|[a-z][a-z-]*(?:\.[a-z]{2})?\/\d{7})(?:v\d+)?`;

/** The entry's DOI, or the one arXiv gives to its preprint. */
export function entryDoi(entry: CitationEntry): string {
  const own = normalizeDoi(entry.doi);
  if (own) return own.replace(/^(10\.48550\/arxiv\..+?)v\d+$/, "$1");
  const link = /doi\.org\/(10\.\d{4,9}\/[^\s{}]+)/i.exec(entry.url ?? "");
  if (link) return normalizeDoi(link[1]);
  const eprint = new RegExp(`^(?:arxiv:)?${arxivId}$`, "i").exec(
    (entry.eprint ?? "").trim(),
  );
  const isArxiv = !entry.archivePrefix || /arxiv/i.test(entry.archivePrefix);
  const mention = new RegExp(
    `arxiv(?:\\.org/(?:abs|pdf)/|[:\\s]+)${arxivId}`,
    "i",
  ).exec([entry.url, entry.journal, entry.note, entry.howpublished].join(" "));
  const id = (isArxiv ? eprint?.[1] : undefined) ?? mention?.[1];
  return id ? `10.48550/arxiv.${id.toLowerCase()}` : "";
}

interface Judgement {
  paper: ScholarlyPaper;
  title: number;
  authors: ReturnType<typeof matchAuthors>;
  year: CitationVerificationChecks["year"];
  score: number;
}

function judge(entry: CitationEntry, paper: ScholarlyPaper): Judgement {
  const title = titleSimilarity(entry.title, paper.title);
  const authors = matchAuthors(fieldAuthor(entry), paper);
  const expected = entryYear(entry);
  const distance =
    paper.year === null || expected === null ? null : Math.abs(paper.year - expected);
  const year =
    distance === null
      ? "unknown"
      : distance === 0
        ? "matched"
        : distance === 1
          ? "close"
          : "unmatched";
  const yearScore = { matched: 1, close: 0.75, unknown: 0.5, unmatched: 0 }[year];
  return {
    paper,
    title,
    authors,
    year,
    score: title * 0.6 + (authors.known ? authors.share : 0.4) * 0.3 + yearScore * 0.1,
  };
}

/** Copies of known papers get registered again, years later. */
function isCertain({ title, authors, year }: Judgement): boolean {
  return (
    title >= exactTitle &&
    authors.known &&
    authors.share >= enoughAuthors &&
    year !== "unmatched"
  );
}

const quote = (title: string) =>
  `“${title.length > 120 ? `${title.slice(0, 117)}…` : title}”`;

const listNames = (names: string[]) =>
  names.length > 3
    ? `${names.slice(0, 3).join("; ")} and ${names.length - 3} more`
    : names.join("; ");

/** What the record says about an entry whose title it shares. */
function verdict(
  entry: CitationEntry,
  { paper, title, authors, year }: Judgement,
): Pick<CitationVerification, "status" | "issue" | "note"> {
  if (paper.retracted) {
    return {
      status: "retracted",
      note: "This paper was retracted. Cite it only to discuss the retraction.",
    };
  }
  if (authors.known && authors.share <= tooFewAuthors) {
    return {
      status: "mismatch",
      issue: "authors",
      note: `${paper.provider} lists other authors for this title. Not on its record: ${listNames(authors.missing)}.`,
    };
  }
  const doubts: string[] = [];
  if (title < exactTitle) doubts.push(`The title on record is ${quote(paper.title)}.`);
  if (!authors.known) {
    doubts.push(
      fieldAuthor(entry)
        ? "Its authors could not be compared with the record."
        : "The entry names no authors to compare.",
    );
  } else if (authors.share < enoughAuthors) {
    doubts.push(`Not among the authors on record: ${listNames(authors.missing)}.`);
  }
  if (year === "unmatched") doubts.push(`The year on record is ${paper.year}.`);
  return doubts.length
    ? { status: "probable", note: doubts.join(" ") }
    : { status: "verified" };
}

export async function verifyCitation(
  entry: CitationEntry,
  options: ScholarlySearchOptions = {},
): Promise<CitationVerification> {
  const doi = entryDoi(entry);
  const lookupOptions = { ...options, includeRetracted: true };
  const providers = new Set<ScholarlyProvider>();
  const errors = new Map<ScholarlyProvider | "doi.org", string>();

  /** One question to one database; null when it gave no answer. */
  const ask = async (
    provider: ScholarlyProvider,
    question: () => Promise<ScholarlyPaper[]>,
  ): Promise<ScholarlyPaper[] | null> => {
    if (!options.fetcher && providerOnCooldown(provider)) {
      errors.set(provider, `${provider}: too many requests, try again later`);
      return null;
    }
    try {
      const papers = await question();
      providers.add(provider);
      return papers;
    } catch (error) {
      if (options.signal?.aborted || isAbortError(error)) throw error;
      rememberProviderFailure(provider, error);
      errors.set(provider, providerErrorLabel(provider, error));
      return null;
    }
  };

  const result = (
    outcome: Pick<CitationVerification, "status" | "issue" | "note" | "error">,
    doiState: CitationVerificationChecks["doi"],
    judged: Judgement[] = [],
  ): CitationVerification => ({
    ...outcome,
    entry,
    matches: judged.slice(0, 3).map(({ paper, score }) => ({
      provider: paper.provider,
      title: paper.title,
      authors: paper.authors,
      year: paper.year,
      venue: paper.venue,
      url: paper.url,
      doi: paper.doi,
      citationCount: paper.citationCount,
      score: Number(score.toFixed(3)),
    })),
    checks: {
      doi: doiState,
      title: judged[0]?.title ?? 0,
      author: judged[0]?.authors.share ?? 0,
      year: judged[0]?.year ?? "unknown",
    },
    providers: [...providers],
    verifiedAt: Date.now(),
  });

  // An arXiv number has a DOI of its own, which the entry may not mention.
  const doiName = doi.startsWith("10.48550/") && !entry.doi ? "arXiv number" : "DOI";

  // 1. What does the DOI itself point to?
  let doiState: CitationVerificationChecks["doi"] = doi ? "unavailable" : "absent";
  let other: Judgement | null = null;
  if (doi) {
    const crossref = () =>
      ask("Crossref", () => lookupCrossrefByDoi(doi, lookupOptions));
    const dataCite = () =>
      ask("DataCite", () => lookupDataCiteByDoi(doi, lookupOptions));
    const order = doi.startsWith("10.48550/")
      ? [dataCite, crossref]
      : [crossref, dataCite];
    let record: ScholarlyPaper | undefined;
    for (const lookup of order) record ??= (await lookup())?.[0];
    if (!record && errors.size) {
      record = (
        await ask("OpenAlex", () => lookupOpenAlexByDoi(doi, lookupOptions))
      )?.find((paper) => normalizeDoi(paper.doi) === doi);
    }
    if (record) {
      const judged = judge(entry, record);
      if (!entry.title) {
        return result(
          {
            status: record.retracted ? "retracted" : "probable",
            note: `The entry has no title. Its ${doiName} is that of ${quote(record.title)}.`,
          },
          "matched",
          [judged],
        );
      }
      if (judged.title >= sameTitle) {
        return result(verdict(entry, judged), "matched", [judged]);
      }
      if (judged.title >= 0.4 && judged.authors.share >= enoughAuthors) {
        // Preprints and translations change their titles.
        return result(
          {
            status: record.retracted ? "retracted" : "probable",
            note: `The title on record is ${quote(record.title)}.`,
          },
          "matched",
          [judged],
        );
      }
      other = judged;
      doiState = "conflict";
    } else {
      try {
        if (!(await doiExists(doi, options))) doiState = "missing";
      } catch (error) {
        if (options.signal?.aborted || isAbortError(error)) throw error;
        errors.set("doi.org", "doi.org could not be reached");
      }
    }
  }

  if (!entry.title?.trim()) {
    return result(
      doiState === "missing"
        ? {
            status: "mismatch",
            issue: "unknown-doi",
            note: `This ${doiName} does not exist.`,
          }
        : { status: "unverified", note: "The entry has no title to look up." },
      doiState,
    );
  }

  // 2. Is there a paper with this title?
  const title = entry.title;
  const names = familyNames(fieldAuthor(entry)).slice(0, 2);
  const candidates: Judgement[] = [];
  const searches: Array<[ScholarlyProvider, () => Promise<ScholarlyPaper[]>]> = [
    ["Crossref", () => searchCrossrefByTitle(title, names, lookupOptions)],
    ["DataCite", () => searchDataCiteByTitle(title, names, lookupOptions)],
    ["OpenAlex", () => searchOpenAlexByTitle(title, lookupOptions)],
  ];
  for (const [provider, search] of searches) {
    for (const paper of (await ask(provider, search)) ?? []) {
      candidates.push(judge(entry, paper));
    }
    if (candidates.some(isCertain)) break;
  }
  const found = candidates
    .filter((candidate) => candidate.title >= sameTitle)
    .sort((a, b) => b.score - a.score);
  const best = found[0];
  const foundDoi = best && isCertain(best) ? best.paper.doi : undefined;
  const rightDoi = foundDoi ? ` The paper's own DOI is ${foundDoi}.` : "";

  if (other) {
    return result(
      {
        status: "mismatch",
        issue: "wrong-doi",
        note: `This ${doiName} belongs to another paper: ${quote(other.paper.title)}.${rightDoi || (best ? "" : " No paper with the entry's title was found.")}`,
      },
      "conflict",
      foundDoi ? [best, other] : [other],
    );
  }
  if (doiState === "missing") {
    return result(
      {
        status: "mismatch",
        issue: "unknown-doi",
        note: `This ${doiName} does not exist.${rightDoi || (best ? "" : " No paper with this title was found either: it may be invented.")}`,
      },
      "missing",
      found,
    );
  }
  // "Introduction" or "Deep learning" is the title of many works.
  const isCommonTitle = title.trim().split(/\s+/).length <= 4;
  if (best && isCommonTitle && best.authors.known && best.authors.share === 0) {
    return result(
      {
        status: "unverified",
        note: "Works with this title were found, but none by these authors.",
      },
      doiState,
      found,
    );
  }
  if (best) {
    const outcome = verdict(entry, best);
    if (doi && outcome.status === "verified") {
      return result(
        {
          status: "probable",
          note: `The paper exists, but what its ${doiName} points to could not be checked.`,
        },
        doiState,
        found,
      );
    }
    return result(outcome, doiState, found);
  }
  // "Not found" must mean that somebody was asked.
  const unanswered = errors.get("Crossref") ?? errors.get("DataCite");
  if (unanswered) return result({ status: "error", error: unanswered }, doiState);
  return result(
    {
      status: "unverified",
      note: "No paper with this title was found. Websites, software and older books are often not listed; otherwise make sure it exists.",
    },
    doiState,
  );
}

/** A few words for a badge. */
export function citationVerificationLabel({
  status,
  issue,
}: Pick<CitationVerification, "status" | "issue">): string {
  switch (status) {
    case "verified":
      return "Verified";
    case "probable":
      return "Likely";
    case "retracted":
      return "Retracted";
    case "unverified":
      return "Not found";
    case "error":
      return "Not checked";
    case "mismatch":
      return issue === "authors"
        ? "Wrong authors"
        : issue === "unknown-doi"
          ? "DOI does not exist"
          : "Wrong DOI";
  }
}

function cachedWithinTtl(verification: CitationVerification, now: number): boolean {
  const ttl =
    verification.status === "error" ? verificationErrorTtlMs : verificationTtlMs;
  return now - verification.verifiedAt < ttl;
}

export function peekCachedVerification(
  entry: CitationEntry,
): CitationVerification | undefined {
  const key = verificationCacheKey(entry);
  const cached = verificationCache.get(key);
  if (!cached) return undefined;
  if (!cachedWithinTtl(cached, Date.now())) {
    verificationCache.delete(key);
    return undefined;
  }
  return cached;
}

export function verifyCitationCached(
  entry: CitationEntry,
  options: ScholarlySearchOptions = {},
): Promise<CitationVerification> {
  const key = verificationCacheKey(entry);
  const existing = verificationInFlight.get(key);
  if (existing) return existing;

  const cached = verificationCache.get(key);
  if (cached && cachedWithinTtl(cached, Date.now())) {
    return Promise.resolve(cached);
  }

  const promise = verifyCitation(entry, options)
    .then((verification) => {
      verificationCache.set(key, verification);
      return verification;
    })
    .catch((error) => {
      if (isAbortError(error) || options.signal?.aborted) throw error;
      const verification: CitationVerification = {
        status: "error",
        entry,
        matches: [],
        checks: {
          doi: entryDoi(entry) ? "unavailable" : "absent",
          title: 0,
          author: 0,
          year: "unknown",
        },
        providers: [],
        error: error instanceof Error ? error.message : String(error),
        verifiedAt: Date.now(),
      };
      verificationCache.set(key, verification);
      return verification;
    })
    .finally(() => {
      verificationInFlight.delete(key);
    });
  verificationInFlight.set(key, promise);
  return promise;
}

export async function verifyCitations(
  entries: CitationEntry[],
  options: ScholarlySearchOptions = {},
): Promise<Map<string, CitationVerification>> {
  const results = new Map<string, CitationVerification>();
  let nextIndex = 0;
  const workers = Array.from(
    { length: Math.min(verificationConcurrency, Math.max(entries.length, 1)) },
    async () => {
      while (nextIndex < entries.length) {
        const entry = entries[nextIndex];
        nextIndex += 1;
        const verification = await verifyCitationCached(entry, options);
        results.set(entry.key, verification);
      }
    },
  );
  await Promise.all(workers);
  return results;
}

export function citationVerificationMarkdown(
  entry: CitationEntry,
  verification?: CitationVerification,
): string {
  const body = citationHoverMarkdown(entry);
  if (!verification) {
    return ["Checking…", body].filter(Boolean).join("\n\n");
  }

  const topMatch = verification.matches[0];
  // Plain text signs: they take the color of the words beside them.
  const icon = {
    verified: "✓",
    probable: "✓",
    mismatch: "\u26A0\uFE0E",
    retracted: "✕",
    unverified: "?",
    error: "\u26A0\uFE0E",
  }[verification.status];
  // The note and the match hold text from the .bib file and the web.
  const plain = (text: string) => text.replace(/[\\*_`[\]<>]/g, "");
  const statusLine = [
    icon,
    verification.status === "verified"
      ? undefined
      : `**${citationVerificationLabel(verification)}.**`,
    plain(verification.note ?? verification.error ?? ""),
  ]
    .filter(Boolean)
    .join(" ");

  const checksLine = [
    verification.checks.title > 0
      ? `title ${Math.round(verification.checks.title * 100)}%`
      : undefined,
    verification.checks.author > 0
      ? `author ${Math.round(verification.checks.author * 100)}%`
      : undefined,
    verification.checks.year !== "unknown"
      ? `year ${verification.checks.year}`
      : undefined,
    verification.checks.doi !== "absent" ? `doi ${verification.checks.doi}` : undefined,
  ]
    .filter(Boolean)
    .join(" · ");

  const matchTitle = plain(topMatch?.title ?? "");
  const matchLink =
    topMatch && topMatch.url ? `[${matchTitle}](${topMatch.url})` : matchTitle;
  const matchBlock =
    topMatch && matchLink
      ? [
          `**Match:** ${matchLink}`,
          [
            topMatch.authors.slice(0, 3).join(", ")
              ? topMatch.authors.slice(0, 3).join(", ")
              : undefined,
            topMatch.venue,
            topMatch.year ? String(topMatch.year) : undefined,
          ]
            .filter(Boolean)
            .join(" · "),
        ]
      : undefined;

  const footer =
    verification.providers.length > 0
      ? `_via ${verification.providers.join(" and ")}_`
      : undefined;

  return [statusLine, checksLine, body, matchBlock, footer]
    .filter(Boolean)
    .join("\n\n");
}

export const __test = {
  verificationConcurrency,
  verificationTtlMs,
  verificationErrorTtlMs,
  verificationCache,
  verificationInFlight,
};
