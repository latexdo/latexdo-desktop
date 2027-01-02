/*
 * What tells that a page was read, and where a paper really ends. The person
 * reads; the library works out by itself what is still to read, being read
 * or read.
 */

/** The least time a page has to be on the screen, and the most it needs. */
export const secondsPerPage = 3;
const longestPage = 12;
/** Skimming still takes about a second for this many words. */
const wordsPerSecond = 50;
/** Nobody touched the mouse or keyboard for this long: they went away. */
export const idleAfterMs = 2 * 60_000;

/** How long a page must be on the screen to count: a full page takes longer. */
export function secondsToRead(page: HTMLElement | undefined): number {
  const words = (page?.textContent ?? "").split(/\s+/).filter(Boolean).length;
  return Math.min(
    longestPage,
    Math.max(secondsPerPage, Math.round(words / wordsPerSecond)),
  );
}

const referencesHeading =
  /^(?:\d+\.?|[ivx]+\.)?(?:references|bibliography|literaturecited|workscited|références|bibliographie|literatur|literaturverzeichnis|referencias|bibliografía)$/i;

/** Pages looked at before, with how much text they had by then. */
const looked = new WeakMap<HTMLElement, { size: number; found: boolean }>();

function hasReferencesHeading(page: HTMLElement): boolean {
  const spans = page.querySelectorAll("span");
  const known = looked.get(page);
  if (known?.size === spans.length) return known.found;
  const found = searchHeading([...spans]);
  looked.set(page, { size: spans.length, found });
  return found;
}

function searchHeading(spans: HTMLSpanElement[]): boolean {
  const parts = spans.map((span) => (span.textContent ?? "").replace(/\s+/g, ""));
  // Small capitals are often set as two pieces: "R" and "EFERENCES".
  return parts.some(
    (part, index) =>
      part.length < 40 &&
      (referencesHeading.test(part) ||
        referencesHeading.test(part + (parts[index + 1] ?? ""))),
  );
}

/**
 * The last page of the paper itself: where the references start. Null when no
 * such heading was found. The first third is skipped, where a table of
 * contents may name them.
 */
export function lastBodyPage(pages: HTMLElement[]): number | null {
  for (let index = pages.length - 1; index >= Math.floor(pages.length / 3); index -= 1)
    if (index > 0 && hasReferencesHeading(pages[index])) return index + 1;
  return null;
}
