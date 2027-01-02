import { latexToText } from "../../../electron/library/bibtex";

const letters: Record<string, string> = {
  ß: "ss",
  æ: "ae",
  œ: "oe",
  ø: "o",
  ł: "l",
  đ: "d",
  ð: "d",
  þ: "th",
  ı: "i",
};

/** LaTeX or plain text as bare words: no markup, accents or punctuation. */
function words(value: string | undefined): string[] {
  return latexToText((value ?? "").replace(/<[^>]+>/g, " "))
    .replace(/\\[A-Za-z]+/g, " ")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .replace(/[ßæœøłđðþı]/g, (letter) => letters[letter])
    .replace(/['’`]/g, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/** How alike two sets of words are, from 0 to 1. */
function overlap(a: string[], b: string[]): number {
  // "Random forest" and "Random forests" are one title.
  const stem = (word: string) => (word.length > 3 ? word.replace(/s$/, "") : word);
  const left = new Set(a.map(stem));
  const right = new Set(b.map(stem));
  if (!left.size || !right.size) return 0;
  const shared = [...left].filter((word) => right.has(word)).length;
  return (2 * shared) / (left.size + right.size);
}

/** The same title but for its subtitle. */
const withoutSubtitle = 0.8;

export function titleSimilarity(
  entryTitle: string | undefined,
  paperTitle: string | undefined,
): number {
  const plain = (title: string | undefined) =>
    (title ?? "").replace(/^\s*(?:retracted|withdrawn)(?: article)?\s*:\s*/i, "");
  const a = plain(entryTitle);
  const b = plain(paperTitle);
  const wordsA = words(a);
  const wordsB = words(b);
  if (!wordsA.length || !wordsB.length) return 0;
  // Joined, so "pre-training" and "pretraining" agree.
  const joinedA = wordsA.join("");
  const joinedB = wordsB.join("");
  if (joinedA === joinedB) return 1;
  const main = (title: string) => words(title.split(/[:?]|\s[-–—]+\s/)[0]).join("");
  const similar = overlap(wordsA, wordsB);
  return main(a) === joinedB || main(b) === joinedA
    ? Math.max(similar, withoutSubtitle)
    : similar;
}

export interface AuthorMatch {
  /** Share of the entry's authors who are on the record; 0 when unknown. */
  share: number;
  /** The entry's authors the record does not name. */
  missing: string[];
  /** Both sides name somebody. */
  known: boolean;
}

/** Splits a BibTeX name list, leaving "{Research and Development}" whole. */
function splitNames(field: string | undefined): string[] {
  const names: string[] = [];
  let depth = 0;
  let current = "";
  for (const part of (field ?? "").split(/(\s+and\s+|[{}])/i)) {
    if (part === "{") depth += 1;
    if (part === "}") depth = Math.max(0, depth - 1);
    if (depth === 0 && /^\s+and\s+$/i.test(part)) {
      names.push(current);
      current = "";
    } else {
      current += part;
    }
  }
  return [...names, current]
    .map((name) => name.trim())
    .filter((name) => name && !/^\{?\s*(?:others|et al\.?)\s*\}?$/i.test(name));
}

const particles = new Set(
  "de del della der den di da dos du la le van von ten ter el al bin ibn jr sr ii iii".split(
    " ",
  ),
);

/** The family name's own words: "van der Maaten, Laurens" gives "maaten". */
function familyWords(name: string): string[] {
  const group = /^\{[^{}]*\}$/.test(name);
  const all = words(name.includes(",") ? name.split(",")[0] : name);
  const own = all.filter((word) => !particles.has(word));
  const useful = own.length ? own : all;
  return group || name.includes(",") ? useful : useful.slice(-1);
}

/** Family names for a search, first authors first. */
export function familyNames(field: string | undefined): string[] {
  return splitNames(field)
    .map((name) => familyWords(name).join(" "))
    .filter(Boolean);
}

function isGroup(name: string): boolean {
  return (
    /^\{[^{}]*\s[^{}]*\}$/.test(name) ||
    /\b(?:collaboration|consortium|committee|group|team|project|network)\b/i.test(name)
  );
}

// "Müller" is also written "Mueller".
const umlauts = (word: string) => word.replace(/([aou])e/g, "$1");

export function matchAuthors(
  entryAuthors: string | undefined,
  paper: { authors: string[]; moreAuthors?: boolean },
): AuthorMatch {
  const names = splitNames(entryAuthors);
  const people = paper.authors.map((author) => {
    const all = words(author).map(umlauts);
    return { all: new Set(all), joined: all.join("") };
  });
  if (!names.length || !people.length) return { share: 0, missing: [], known: false };
  const missing = names.filter((name) => {
    const family = familyWords(name).map(umlauts);
    return !people.some(
      (person) =>
        family.every((word) => person.all.has(word)) ||
        // "Ben-David" against "Bendavid".
        (family.join("").length > 5 && person.joined.includes(family.join(""))),
    );
  });
  // A record often lists a collaboration's people instead of its name, and one
  // cut short can only be missing its first authors.
  const compared = (paper.moreAuthors ? names.slice(0, 1) : names).filter(
    (name) => !(missing.includes(name) && isGroup(name)),
  );
  if (!compared.length) return { share: 0, missing: [], known: false };
  const absent = missing.filter((name) => compared.includes(name));
  return {
    share: 1 - absent.length / compared.length,
    missing: absent.map((name) => latexToText(name)),
    known: true,
  };
}
