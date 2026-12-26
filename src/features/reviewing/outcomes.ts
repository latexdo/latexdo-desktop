/*
 * Whether the papers someone reviewed were accepted: their titles are compared,
 * on this computer, with the list the conference publishes.
 */
import {
  changeReviewedPapers,
  getReviewedPapers,
  type ReviewedPaper,
} from "./reviewedPapers";

const smallWords = new Set(
  "a an and are as at by can do does for from how in into is it its of on or that the their to towards toward using via we what when with".split(
    " ",
  ),
);

/** The words that tell one title from another. */
export function titleWords(title: string): Set<string> {
  return new Set(
    (
      title
        .normalize("NFKD")
        .replace(/\p{M}/gu, "")
        .toLowerCase()
        .match(/[\p{L}\p{N}]+/gu) ?? []
    ).filter((word) => !smallWords.has(word)),
  );
}

/** 1 for the same words, 0 for none in common. */
export function likeness(left: Set<string>, right: Set<string>): number {
  if (!left.size || !right.size) return 0;
  let shared = 0;
  for (const word of left) if (right.has(word)) shared += 1;
  return (2 * shared) / (left.size + right.size);
}

/** "FuzzIt: Finding …": the name of a tool, which survives a new title. */
const toolName = (title: string): string =>
  /^([\p{L}\p{N}+-]{3,30})\s*:/u.exec(title)?.[1].toLowerCase() ?? "";

/** The accepted title that is this paper, although titles change on the way. */
export function findAccepted(
  title: string,
  accepted: readonly string[],
): string | null {
  const own = titleWords(title);
  let best: { title: string; score: number } | null = null;
  for (const candidate of accepted) {
    let score = likeness(own, titleWords(candidate));
    const name = toolName(title);
    if (name && name === toolName(candidate)) score += 0.25;
    if (!best || score > best.score) best = { title: candidate, score };
  }
  return best && best.score >= 0.78 ? best.title : null;
}

export interface VenueNews {
  venue: string;
  year: number;
  /** Papers on the list of the conference. */
  program: number;
  reviewed: number;
  accepted: number;
  url: string;
}

const checksKey = "latexdo.venueChecks.v1";
const day = 24 * 60 * 60 * 1000;
/** A list grows for some days after it appears. */
const settled = 14 * day;

interface VenueCheck {
  at: number;
  /** When the list was first there. */
  since?: number;
  program?: number;
  url?: string;
}

export function loadVenueChecks(): Record<string, VenueCheck> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(checksKey) ?? "{}");
    return saved && typeof saved === "object"
      ? (saved as Record<string, VenueCheck>)
      : {};
  } catch {
    return {};
  }
}

export const editionOf = (paper: Pick<ReviewedPaper, "venue" | "year">) =>
  `${paper.venue} ${paper.year}`;

/** The conferences to ask about now: at most once a day each. */
export function editionsToCheck(
  papers: readonly ReviewedPaper[],
  venueIds: readonly string[],
  checks: Record<string, VenueCheck>,
  now: number,
): { venue: string; year: number }[] {
  const found = new Map<string, { venue: string; year: number }>();
  for (const paper of papers) {
    if (!paper.year || !venueIds.includes(paper.venue)) continue;
    const check = checks[editionOf(paper)];
    if (check && now - check.at < day && now >= check.at) continue;
    const open =
      paper.outcome === "waiting" ||
      (paper.outcome === "absent" &&
        paper.outcomeFrom === "list" &&
        now - (check?.since ?? now) < settled);
    if (open) found.set(editionOf(paper), { venue: paper.venue, year: paper.year });
  }
  return [...found.values()];
}

/** Takes in a list. Null when it says nothing new about any paper. */
export function takeAccepted(
  venue: string,
  year: number,
  accepted: { titles: string[]; url: string },
  now: number,
): VenueNews | null {
  let changed = false;
  changeReviewedPapers((paper) => {
    if (paper.venue !== venue || paper.year !== year || paper.outcomeFrom === "you")
      return paper;
    const match = findAccepted(paper.title, accepted.titles);
    const outcome = match ? "accepted" : "absent";
    if (paper.outcome === outcome) return paper;
    changed = true;
    return {
      ...paper,
      outcome,
      outcomeFrom: "list",
      outcomeAt: now,
      acceptedAs: match ?? undefined,
    };
  });
  if (!changed) return null;
  const own = getReviewedPapers().filter(
    (paper) => paper.venue === venue && paper.year === year,
  );
  return {
    venue,
    year,
    program: accepted.titles.length,
    reviewed: own.length,
    accepted: own.filter((paper) => paper.outcome === "accepted").length,
    url: accepted.url,
  };
}

let checking: Promise<VenueNews[]> | null = null;

/** Asks each conference in turn; the ones that cannot be reached wait a day. */
export function checkOutcomes(
  options: { force?: boolean; now?: number } = {},
): Promise<VenueNews[]> {
  checking ??= (async () => {
    const venueIds = (await window.latexdo.listVenues()).map(({ id }) => id);
    const news: VenueNews[] = [];
    const now = options.now ?? Date.now();
    const editions = editionsToCheck(
      getReviewedPapers(),
      venueIds,
      options.force ? {} : loadVenueChecks(),
      now,
    );
    for (const { venue, year } of editions) {
      const accepted = await window.latexdo
        .fetchAcceptedPapers(venue, year)
        .catch(() => undefined);
      const checks = loadVenueChecks();
      const before = checks[`${venue} ${year}`];
      checks[`${venue} ${year}`] = {
        ...before,
        at: now,
        ...(accepted
          ? {
              since: before?.since ?? now,
              program: accepted.titles.length,
              url: accepted.url,
            }
          : {}),
      };
      localStorage.setItem(checksKey, JSON.stringify(checks));
      const item = accepted ? takeAccepted(venue, year, accepted, now) : null;
      if (item) news.push(item);
    }
    return news;
  })().finally(() => {
    checking = null;
  });
  return checking;
}

export interface VenueTotals {
  venue: string;
  year: number | null;
  reviewed: number;
  accepted: number;
  absent: number;
  waiting: number;
  program?: number;
  url?: string;
}

/** One line per conference, the latest first. */
export function venueTotals(
  papers: readonly ReviewedPaper[],
  checks: Record<string, VenueCheck>,
): VenueTotals[] {
  const byEdition = new Map<string, VenueTotals>();
  for (const paper of papers) {
    const key = editionOf(paper);
    const line = byEdition.get(key) ?? {
      venue: paper.venue,
      year: paper.year,
      reviewed: 0,
      accepted: 0,
      absent: 0,
      waiting: 0,
      program: checks[key]?.program,
      url: checks[key]?.url,
    };
    line.reviewed += 1;
    line[paper.outcome] += 1;
    byEdition.set(key, line);
  }
  return [...byEdition.values()].sort(
    (a, b) =>
      (b.year ?? 0) - (a.year ?? 0) ||
      b.reviewed - a.reviewed ||
      a.venue.localeCompare(b.venue),
  );
}
