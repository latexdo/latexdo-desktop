// Helpers of word completion: where a word is prose, and how a suggestion is
// spelled. The ranking lives in proseModel. No AI.

/** A dictionary word and how common it is (0 is most common). */
export interface DictionaryWord {
  word: string;
  /** Lower-cased, for prefix search. */
  key: string;
  tier: number;
}

/** Shortest typed prefix that shows suggestions. */
export const MIN_PREFIX_LENGTH = 2;

// Commands whose argument holds keys, names or paths, not prose.
const nonProseCommand =
  "\\\\(?:cite[a-zA-Z]*|[a-zA-Z]*ref|label|begin|end|usepackage|RequirePackage|documentclass|input|include|includegraphics|includeonly|bibliography|bibliographystyle|addbibresource|url|href|newcommand|renewcommand|providecommand|newenvironment|renewenvironment|DeclareMathOperator|hypersetup|graphicspath|lstinputlisting|pagestyle|thispagestyle|setlength|setcounter|addtocounter|color|textcolor|definecolor)\\*?(?:\\[[^\\]]*\\])*\\{";
/** The cursor is inside such an argument. */
const openNonProseArgument = new RegExp(`${nonProseCommand}[^}]*$`);
/** Such an argument, opened and closed. */
export const nonProseArgument = new RegExp(`${nonProseCommand}[^}]*\\}?`, "g");

/**
 * True when the word ending at `column` (1-based, as in Monaco) is prose:
 * not a command name, not a key or path argument, not inline math and not
 * after a comment marker.
 */
export function isProseWordContext(lineText: string, column: number): boolean {
  const before = lineText.slice(0, column - 1);
  const wordStart = before.search(/[\p{L}\p{M}]*$/u);
  if (wordStart > 0 && before[wordStart - 1] === "\\") return false;
  const head = before.slice(0, wordStart);
  if (openNonProseArgument.test(head)) return false;
  // An odd number of unescaped $ means the cursor is in inline math.
  const dollars = head.replace(/\\\$/g, "").match(/\$/g)?.length ?? 0;
  if (dollars % 2 === 1) return false;
  if (/\\\(((?!\\\)).)*$/.test(head) || /\\\[((?!\\\]).)*$/.test(head)) return false;
  return true;
}

/** Shapes a suggestion like what was typed: "Th" → "The", "TH" → "THE". */
export function matchTypedCase(word: string, typed: string): string {
  // Words with their own capitals (LaTeX, PhD) keep their spelling.
  if (/\p{Lu}/u.test(word.slice(1))) return word;
  if (
    typed.length > 1 &&
    typed === typed.toUpperCase() &&
    typed !== typed.toLowerCase()
  )
    return word.toUpperCase();
  if (
    typed[0] &&
    typed[0] === typed[0].toUpperCase() &&
    typed[0] !== typed[0].toLowerCase()
  )
    return word[0].toUpperCase() + word.slice(1);
  return word;
}

/** Sorts dictionary words for prefix search. */
export function sortDictionary(words: DictionaryWord[]): DictionaryWord[] {
  return words.sort((a, b) =>
    a.key < b.key ? -1 : a.key > b.key ? 1 : a.tier - b.tier,
  );
}
