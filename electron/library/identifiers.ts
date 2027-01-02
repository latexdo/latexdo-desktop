/*
 * Finds the identifiers in whatever a person pastes: one DOI, a list of
 * ISBNs, an arXiv link, a reference copied from a PDF. The approach follows
 * Zotero's "Add Item by Identifier": recognise every DOI first, then ISBNs
 * (only with a valid check digit), then arXiv IDs, and treat a bare number as
 * a PubMed ID only when nothing else was found.
 */
import type { Identifier } from "./types.js";

// A DOI is "10." + registrant + "/" + suffix; the suffix may hold almost
// anything, so it ends at whitespace, quotes or angle brackets.
const doiPattern = /\b10\.\d{4,9}\/[^\s"'<>]+/g;

/** "https://doi.org/10.1000/XYZ." → "10.1000/xyz", or "" when it is not a DOI. */
export function cleanDoi(value: string): string {
  const match = /10\.\d{4,9}\/[^\s"'<>]+/.exec(decodeSafely(value.trim()));
  if (!match) return "";
  let doi = match[0];
  // Sentence punctuation is not part of a DOI; a closing bracket is only
  // when it has no opening one inside the DOI ("10.1002/(SICI)1097…" keeps it).
  const opening: Record<string, string> = { ")": "(", "]": "[", "}": "{" };
  for (;;) {
    let next = doi.replace(/[.,;:]+$/, "");
    const last = next.at(-1) ?? "";
    if (opening[last] && count(next, opening[last]) < count(next, last)) {
      next = next.slice(0, -1);
    }
    if (next === doi) break;
    doi = next;
  }
  return doi.toLowerCase();
}

function count(text: string, character: string): number {
  return text.split(character).length - 1;
}

function decodeSafely(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** ISBN-10 or ISBN-13 with a valid check digit, as digits only (X kept). */
export function cleanIsbn(value: string): string {
  const digits = value.replace(/[\s-]/g, "").toUpperCase();
  if (/^\d{9}[\dX]$/.test(digits)) {
    const sum = [...digits].reduce(
      (total, digit, index) =>
        total + (digit === "X" ? 10 : Number(digit)) * (10 - index),
      0,
    );
    return sum % 11 === 0 ? digits : "";
  }
  if (/^97[89]\d{10}$/.test(digits)) {
    const sum = [...digits].reduce(
      (total, digit, index) => total + Number(digit) * (index % 2 ? 3 : 1),
      0,
    );
    return sum % 10 === 0 ? digits : "";
  }
  return "";
}

/** ISBN-10 → ISBN-13, so both spellings of a book match. */
export function isbn13(isbn: string): string {
  if (isbn.length === 13) return isbn;
  const body = `978${isbn.slice(0, 9)}`;
  const sum = [...body].reduce(
    (total, digit, index) => total + Number(digit) * (index % 2 ? 3 : 1),
    0,
  );
  return `${body}${(10 - (sum % 10)) % 10}`;
}

// New-style arXiv IDs (2007 on): YYMM.NNNNN with an optional version;
// old-style: archive(.SUBJECT)/YYMMNNN.
const arxivNew = /(?:arxiv[:\s/]*|arxiv\.org\/(?:abs|pdf)\/)?(\d{4}\.\d{4,5})(v\d+)?/i;
const arxivOld =
  /(?:arxiv[:\s/]*|arxiv\.org\/(?:abs|pdf)\/)([a-z-]+(?:\.[A-Z]{2})?\/\d{7})(v\d+)?/i;

/** "arXiv:2106.01234v2", "https://arxiv.org/pdf/2106.01234" → "2106.01234". */
export function cleanArxiv(value: string): string {
  const text = value.trim();
  const old = arxivOld.exec(text);
  if (old) return old[1];
  const modern = arxivNew.exec(text);
  if (!modern) return "";
  const [year, month] = [Number(modern[1].slice(0, 2)), Number(modern[1].slice(2, 4))];
  return year >= 7 && month >= 1 && month <= 12 ? modern[1] : "";
}

/** Every identifier in the text, in order, without repeats. */
export function extractIdentifiers(text: string): Identifier[] {
  const found: Identifier[] = [];
  const seen = new Set<string>();
  const add = (type: Identifier["type"], value: string) => {
    const key = `${type}:${value}`;
    if (!value || seen.has(key)) return;
    seen.add(key);
    found.push({ type, value });
  };

  let rest = text;
  for (const match of text.matchAll(doiPattern)) {
    add("doi", cleanDoi(match[0]));
    // A DOI's suffix may look like an ISBN or arXiv ID; don't read it twice.
    rest = rest.replace(match[0], " ");
  }

  // arXiv links and "arXiv:" prefixes are unambiguous; bare YYMM.NNNNN only
  // when the person pasted nothing but that.
  for (const match of rest.matchAll(
    /(?:arxiv\.org\/(?:abs|pdf)\/|arxiv:\s*)([a-z-]+(?:\.[A-Z]{2})?\/\d{7}|\d{4}\.\d{4,5})(v\d+)?/gi,
  )) {
    add("arxiv", cleanArxiv(`arXiv:${match[1]}`));
    rest = rest.replace(match[0], " ");
  }

  for (const match of rest.matchAll(/\b(?:97[89][\s-]?)?(?:\d[\s-]?){9}[\dXx]\b/g)) {
    const isbn = cleanIsbn(match[0]);
    if (isbn) {
      add("isbn", isbn);
      rest = rest.replace(match[0], " ");
    }
  }

  const pubmed = /pubmed\.ncbi\.nlm\.nih\.gov\/(\d{1,9})|\bPMID:?\s*(\d{1,9})\b/gi;
  for (const match of rest.matchAll(pubmed)) add("pmid", match[1] ?? match[2]);

  if (!found.length) {
    const bare = text.trim();
    const arxiv = /^\d{4}\.\d{4,5}(v\d+)?$/.test(bare) ? cleanArxiv(bare) : "";
    if (arxiv) add("arxiv", arxiv);
    else if (/^\d{1,9}$/.test(bare)) add("pmid", bare);
  }
  return found;
}

/** The identifier a web address stands for, when the address is that simple. */
export function identifierFromUrl(value: string): Identifier | null {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^www\./, "");
  if (host === "doi.org" || host === "dx.doi.org") {
    const doi = cleanDoi(url.pathname.slice(1));
    return doi ? { type: "doi", value: doi } : null;
  }
  if (host === "arxiv.org" || host === "export.arxiv.org") {
    const arxiv = cleanArxiv(`arxiv.org${url.pathname.replace(/\.pdf$/, "")}`);
    return arxiv ? { type: "arxiv", value: arxiv } : null;
  }
  if (host === "pubmed.ncbi.nlm.nih.gov") {
    const pmid = /^\/(\d{1,9})\/?$/.exec(url.pathname)?.[1];
    return pmid ? { type: "pmid", value: pmid } : null;
  }
  return null;
}
