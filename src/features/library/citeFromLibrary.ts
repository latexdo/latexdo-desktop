/*
 * From the person's own library to the paper: which entry of the project's
 * .bib files is already this item, and what to write when none is.
 */
import { itemToBibtex } from "../../../electron/library/bibtex";
import { uniqueCitationKey } from "../../../electron/library/citekey";
import {
  cleanArxiv,
  cleanDoi,
  extractIdentifiers,
} from "../../../electron/library/identifiers";
import { normalizedTitle, yearOf } from "../../../electron/library/text";
import type { Item } from "../../../electron/library/types";
import type { CitationEntry } from "../../latex/latexIndex";
import { parseBibFile } from "../../latex/parseBib";

/** What is left of an accent command (\"U) after parsing must not matter. */
const letters = (title: string) => normalizedTitle(title).replaceAll(" ", "");

/** The project's entry for a library item, whatever key it has there. */
export function projectEntryForItem(
  item: Item,
  entries: readonly CitationEntry[],
): CitationEntry | undefined {
  const doi = item.doi.toLowerCase();
  const doiOf = (entry: CitationEntry) =>
    cleanDoi((entry.doi ?? "").replace(/\\/g, "")).toLowerCase();
  const byIdentifier = entries.find(
    (entry) =>
      (doi && doiOf(entry) === doi) ||
      (item.arxiv &&
        [entry.eprint, entry.url].some(
          (value) => value && cleanArxiv(value) === item.arxiv,
        )),
  );
  if (byIdentifier) return byIdentifier;
  const title = letters(item.title);
  if (title.length < 12) return undefined;
  return entries.find((entry) => {
    if (letters(entry.title ?? "") !== title) return false;
    // Same title, another DOI or year: another version of the work.
    const other = doiOf(entry);
    if (doi && other && other !== doi) return false;
    const years = [yearOf(item.date), entry.year ?? ""];
    return !years[0] || !years[1] || years[0] === years[1];
  });
}

/** Whether the paper is written for biblatex, whose fields differ. */
export function usesBiblatex(texFiles: readonly string[]): boolean {
  return texFiles.some((content) =>
    /^[^%\n]*(?:\\usepackage\s*(?:\[[^\]]*\]\s*)?\{[^}]*\bbiblatex\b|\\addbibresource\b)/m.test(
      content,
    ),
  );
}

/**
 * The keys to cite for these items, and the entries the project still needs.
 * An item the paper already has keeps the key it has there.
 */
export function planLibraryCitation(
  items: readonly Item[],
  bibFiles: ReadonlyArray<{ path: string; content: string }>,
  dialect: "bibtex" | "biblatex",
): { keys: string[]; bibtex: string } {
  const entries = bibFiles.flatMap((file) => parseBibFile(file.content, file.path));
  // BibTeX does not tell keys apart by case.
  // Read from the text, so an entry the parser had to skip still counts.
  const taken = new Set(
    bibFiles.flatMap((file) =>
      [...file.content.matchAll(/@\s*\w+\s*[{(]\s*([^\s,{}()]+)\s*,/g)].map((match) =>
        match[1].toLowerCase(),
      ),
    ),
  );
  const added: string[] = [];
  const keys = items.map((item) => {
    const existing = projectEntryForItem(item, entries);
    if (existing) return existing.key;
    const base = item.citationKey.toLowerCase();
    const key = item.citationKey + uniqueCitationKey(base, taken).slice(base.length);
    taken.add(key.toLowerCase());
    added.push(
      itemToBibtex(
        {
          ...item,
          citationKey: key,
          // Co-authors read this file: personal tags stay in the library, and
          // so do the fields that only clutter or print oddly.
          abstract: "",
          tags: [],
          language: "",
          pmid: item.doi ? "" : item.pmid,
        },
        dialect,
      ).trimEnd(),
    );
    return key;
  });
  return { keys: [...new Set(keys)], bibtex: added.join("\n\n") };
}

/**
 * Whether typed or pasted text can be looked up: a web address, DOI, arXiv ID
 * or ISBN. A bare number is a year or a search, never a PubMed ID here.
 */
export function isPastedReference(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (/^https?:\/\/[^\s/]+\.[^\s]+$/i.test(trimmed)) return true;
  return extractIdentifiers(trimmed).some(
    (identifier) => identifier.type !== "pmid" || /pmid|pubmed/i.test(trimmed),
  );
}
