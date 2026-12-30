/*
 * Where the assistant may search. Everything is on until the person turns it
 * off; the choice stays on this computer.
 */
import { useSyncExternalStore } from "react";

export interface ResearchPlace {
  name: string;
  /** What it is good for, in a word or two. */
  about: string;
  kind: "papers" | "other";
}

export const researchPlaces: readonly ResearchPlace[] = [
  { name: "OpenAlex", about: "All fields", kind: "papers" },
  { name: "Crossref", about: "Publishers", kind: "papers" },
  { name: "arXiv", about: "Preprints", kind: "papers" },
  { name: "Europe PMC", about: "Life sciences", kind: "papers" },
  { name: "HAL", about: "French archive", kind: "papers" },
  { name: "DOAJ", about: "Open journals", kind: "papers" },
  { name: "OpenAIRE", about: "European research", kind: "papers" },
  { name: "INSPIRE", about: "Physics", kind: "papers" },
  { name: "Wikipedia", about: "Background", kind: "other" },
  { name: "GitHub", about: "Code", kind: "other" },
  { name: "Hugging Face", about: "Models, data", kind: "other" },
  { name: "Zenodo", about: "Data", kind: "other" },
];

const storageKey = "latexdo.research-places-off.v1";
const known = new Set(researchPlaces.map(({ name }) => name));
const paperPlaces = researchPlaces.filter(({ kind }) => kind === "papers");
const listeners = new Set<() => void>();
let off: ReadonlySet<string> | null = null;

function read(): ReadonlySet<string> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
    const names = Array.isArray(saved) ? saved.filter((name) => known.has(name)) : [];
    // Without any place for papers there is no research.
    if (paperPlaces.some(({ name }) => !names.includes(name))) return new Set(names);
  } catch {
    // Unreadable: search everywhere, as before any choice.
  }
  return new Set();
}

/** The names of the places that are not to be searched. */
export const placesOff = (): ReadonlySet<string> => (off ??= read());

/** The last place for papers stays on. */
export const isLastPaperPlace = (name: string): boolean =>
  !placesOff().has(name) &&
  paperPlaces.some((place) => place.name === name) &&
  paperPlaces.filter((place) => !placesOff().has(place.name)).length === 1;

export function setPlaces(names: readonly string[], on: boolean): void {
  const next = new Set(placesOff());
  for (const name of names)
    if (on) next.delete(name);
    else if (known.has(name)) next.add(name);
  if (paperPlaces.every(({ name }) => next.has(name))) return;
  off = next;
  try {
    localStorage.setItem(storageKey, JSON.stringify([...next]));
  } catch {
    // It still holds until LatexDo is closed.
  }
  for (const listener of listeners) listener();
}

export const usePlacesOff = () =>
  useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, placesOff);

/** Reads the saved choice again; for tests. */
export function forgetPlaces(): void {
  off = null;
  for (const listener of listeners) listener();
}

/**
 * Other databases list the papers of these places, too: someone who does not
 * want arXiv does not want them from there either.
 */
const homes: Record<string, RegExp> = {
  arXiv: /arxiv/i,
  HAL: /\bhal\.science|\bhal\.archives|^HAL\b/i,
  Zenodo: /zenodo/i,
};

const livesIn = (value: string | undefined, skip: ReadonlySet<string>) =>
  Boolean(value) && [...skip].some((name) => homes[name]?.test(value!));

/** Leaves out the papers, and the copies, that live in a place not wanted. */
export function withoutPlaces<
  Paper extends { venue?: string; doi?: string; url?: string; pdfUrl?: string },
>(papers: readonly Paper[], skip: ReadonlySet<string> | undefined): Paper[] {
  if (!skip?.size) return [...papers];
  return papers.flatMap((paper) => {
    // With a DOI of a publisher it is a published paper, wherever a copy lies.
    const home = [paper.venue, paper.doi, ...(paper.doi ? [] : [paper.url])];
    if (home.some((value) => livesIn(value, skip))) return [];
    return [
      {
        ...paper,
        ...(livesIn(paper.pdfUrl, skip) ? { pdfUrl: undefined } : {}),
        ...(livesIn(paper.url, skip) ? { url: undefined } : {}),
      },
    ];
  });
}
