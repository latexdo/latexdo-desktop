// What the assistant may not get wrong: every proposal of the night shift
// passes these tests, and none of them asks the assistant.

import { readCitations } from "../../checks/paperView";
import { bibBlocks } from "../citations/mergeBibliographies";

/** "10{,}000" and "10,000" are 10000. */
const plainNumbers = (text: string) =>
  text.replace(/(\d)(?:\{,\}|,|\\,|~)(?=\d{3}(?!\d))/g, "$1");

export function numbersIn(text: string): string[] {
  return [
    ...new Set(
      (plainNumbers(text).match(/\d+(?:\.\d+)?/g) ?? []).map((number) =>
        String(Number(number)),
      ),
    ),
  ];
}

/** The numbers of `text` that `source` does not have, also as 0.94 for 94%. */
export function unknownNumbers(text: string, source: string): string[] {
  const known = new Set(numbersIn(source));
  const same = (value: number) => known.has(String(Number(value.toPrecision(12))));
  return numbersIn(text).filter((number) => {
    const value = Number(number);
    return !same(value) && !same(value / 100) && !same(value * 100);
  });
}

/** The sentence with each citation as [key], as the assistant is told to read it. */
export function withKeys(latex: string): string {
  let text = "";
  let at = 0;
  for (const { start, end, keys } of readCitations(latex)) {
    text += `${latex.slice(at, start).replace(/~\s*$/, "")} [${keys.join(", ")}] `;
    at = end;
  }
  return `${text}${latex.slice(at)}`
    .replace(/\s+/g, " ")
    .replace(/\] ([.,;:!?)])/g, "]$1")
    .trim();
}

const citationCommands = (latex: string) =>
  readCitations(latex).map(({ start, end }) =>
    latex.slice(start, end).replace(/\s+/g, ""),
  );
const commands = (latex: string) => latex.match(/\\(?:[A-Za-z@]+\*?|.)/g) ?? [];
const properNames = (text: string) =>
  // A capital inside a word, or at the start of a word that opens no sentence.
  [...text.matchAll(/[\p{L}\d][\p{L}\d-]*/gu)]
    .filter(({ 0: word, index }) => {
      if (/^.+\p{Lu}/u.test(word)) return true;
      return (
        /^\p{Lu}/u.test(word) &&
        !/(?:^|[.!?:]\s*)$/.test(text.slice(0, index).trimEnd())
      );
    })
    .map(([word]) => word.toLowerCase());

function isBalanced(latex: string): boolean {
  let depth = 0;
  for (const match of latex.matchAll(/\\.|[{}]/gs)) {
    if (match[0] === "{") depth += 1;
    if (match[0] === "}" && (depth -= 1) < 0) return false;
  }
  return (
    depth === 0 && (latex.replace(/\\./gs, "").match(/\$/g)?.length ?? 0) % 2 === 0
  );
}

/** Plain words between dollar signs, which TeX sets as a row of variables. */
const wordsInMath = (latex: string) =>
  (latex.replace(/\\\$/g, " ").match(/\$[^$]*\$/g) ?? []).flatMap(
    (math) => math.match(/(?<![\\\p{L}])\p{L}{4,}/gu) ?? [],
  );

/** The words that carry a sentence, without its citations. */
const mainWords = (latex: string) =>
  new Set(
    withKeys(latex)
      .replace(/\[[^\]]*\]/g, " ")
      .toLowerCase()
      .match(/\p{L}{4,}/gu) ?? [],
  );

/**
 * Why a rewritten sentence cannot be offered, or null when it can. It may only
 * change words: the same commands and citations, and no number or name that
 * neither the author nor the quoted passage gave.
 */
export function rewriteProblem(
  original: string,
  rewritten: string,
  evidence: string,
): string | null {
  if (!rewritten || rewritten === original) return "it changes nothing";
  if (rewritten.length > original.length * 1.7 + 60) return "it is much longer";
  if (rewritten.length < original.length * 0.35) return "it leaves too much out";
  if (/\n\s*\n/.test(rewritten)) return "it starts a new paragraph";
  if (/(?<!\\)(?:\\\\)*%/.test(rewritten)) return "it has a comment";
  if (citationCommands(original).join("|") !== citationCommands(rewritten).join("|"))
    return "it changes the citations";
  if (commands(original).sort().join("") !== commands(rewritten).sort().join(""))
    return "it changes the LaTeX commands";
  const own = [...mainWords(original)];
  const kept = mainWords(rewritten);
  if (own.filter((word) => kept.has(word)).length < own.length / 4)
    return "it is another sentence";
  if (!isBalanced(rewritten)) return "its braces do not match";
  const math = wordsInMath(original);
  if (wordsInMath(rewritten).some((word) => !math.includes(word)))
    return "it puts words in math";
  const given = `${original}\n${evidence}`;
  const strange = unknownNumbers(withKeys(rewritten), given);
  if (strange.length) return `it brings in ${strange[0]}`;
  const words = new Set(
    (given.match(/[\p{L}\d][\p{L}\d-]*/gu) ?? []).map((word) => word.toLowerCase()),
  );
  const name = properNames(withKeys(rewritten)).find((word) => !words.has(word));
  return name ? `it brings in “${name}”` : null;
}

/**
 * `content` with the only occurrence of `before` replaced; null when the text
 * is gone or stands there twice. Files from Windows end their lines otherwise.
 */
export function replaceOnce(
  content: string,
  before: string,
  after: string,
): { content: string; start: number; end: number; text: string } | null {
  const windows = (text: string) => text.replace(/\r?\n/g, "\r\n");
  for (const [find, text] of [
    [before, after],
    [windows(before), windows(after)],
  ] as const) {
    if (!find) return null;
    const start = content.indexOf(find);
    if (start < 0) continue;
    if (content.indexOf(find, start + 1) >= 0) return null;
    const end = start + find.length;
    return {
      content: content.slice(0, start) + text + content.slice(end),
      start,
      end,
      text,
    };
  }
  return null;
}

/** The entry with another DOI; null when that is not one certain change. */
export function withDoi(
  bibliography: string,
  key: string,
  doi: string,
): { before: string; after: string } | null {
  if (!/^10\.\d{4,9}\/[^\s{}"\\%#]+$/.test(doi)) return null;
  const blocks = bibBlocks(bibliography).filter((block) => block.key === key);
  if (blocks.length !== 1) return null;
  const before = blocks[0]!.text;
  const fields = [...before.matchAll(/([,\s]doi\s*=\s*)(\{[^{}]*\}|"[^"{}]*")/gi)];
  if (fields.length !== 1) return null;
  const [field, name, value] = fields[0]!;
  const at = fields[0]!.index;
  const close = value![0] === "{" ? "}" : '"';
  const after = `${before.slice(0, at)}${name}${value![0]}${doi}${close}${before.slice(at + field.length)}`;
  return replaceOnce(bibliography, before, after) ? { before, after } : null;
}

/** The line of `text` where a quote starts; 0 when it is not there. */
export function lineOfQuote(text: string, quote: string): number {
  const isLetter = /[\p{L}\p{N}]/u;
  let letters = "";
  const places: number[] = [];
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]!;
    if (!isLetter.test(char)) continue;
    for (const letter of char.toLowerCase()) {
      letters += letter;
      places.push(index);
    }
  }
  const wanted = [...quote.split(/\[?(?:\.{3}|…)\]?/)[0]!.toLowerCase()]
    .filter((char) => isLetter.test(char))
    .join("");
  const at = wanted.length < 8 ? -1 : letters.indexOf(wanted);
  return at < 0 ? 0 : text.slice(0, places[at]).split("\n").length;
}
