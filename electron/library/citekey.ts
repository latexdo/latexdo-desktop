// Citation keys for \cite{…}: readable, stable once given, unique in the library.
import { asciiFold, yearOf } from "./text.js";
import type { Item, LibrarySettings } from "./types.js";

const stopWords = new Set([
  "a",
  "an",
  "the",
  "on",
  "of",
  "in",
  "for",
  "and",
  "to",
  "with",
  "from",
  "by",
  "at",
  "is",
  "are",
  "towards",
  "toward",
  "via",
  "using",
  "how",
  "what",
  "why",
  "when",
  "le",
  "la",
  "les",
  "der",
  "die",
  "das",
  "un",
  "une",
  "des",
  "du",
  "de",
]);

function keyPart(value: string): string {
  return asciiFold(value).replace(/[^A-Za-z0-9]/g, "");
}

export function baseCitationKey(
  item: Pick<Item, "creators" | "title" | "date">,
  pattern: LibrarySettings["citationKeyPattern"] = "authorYear",
): string {
  const creator =
    item.creators.find((entry) => entry.role === "author") ?? item.creators[0];
  const name = creator
    ? keyPart(creator.family || creator.literal || "").toLowerCase()
    : "";
  const word =
    asciiFold(item.title)
      .split(/[^A-Za-z0-9]+/)
      .find((token) => token.length > 2 && !stopWords.has(token.toLowerCase())) ?? "";
  const year = yearOf(item.date);
  const title = word ? word[0].toUpperCase() + word.slice(1).toLowerCase() : "";
  const author = name || (title ? title.toLowerCase() : "anon");
  const parts =
    pattern === "authorYearTitle"
      ? [author, year, name ? title : ""]
      : pattern === "authorTitleYear"
        ? [author, name ? title : "", year]
        : [author, year];
  return parts.join("").slice(0, 60) || "ref";
}

/** The base key, or with a, b, c… (then aa, ab…) when it is taken. */
export function uniqueCitationKey(base: string, taken: Set<string>): string {
  if (!taken.has(base)) return base;
  for (let index = 0; ; index += 1) {
    let suffix = "";
    let rest = index;
    do {
      suffix = String.fromCharCode(97 + (rest % 26)) + suffix;
      rest = Math.floor(rest / 26) - 1;
    } while (rest >= 0);
    if (!taken.has(base + suffix)) return base + suffix;
  }
}

/** A key typed by hand: what BibTeX and biber accept. */
export function validCitationKey(value: string): boolean {
  return /^[A-Za-z0-9_:.\-+/]{1,120}$/.test(value);
}
