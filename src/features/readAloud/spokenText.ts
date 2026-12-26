// The words a person would say for a sentence of a paper: no citation marks or
// web addresses, abbreviations in full, and simple math in words.

export interface SpokenTextOptions {
  skipCitations: boolean;
  expandAbbreviations: boolean;
  /** The highest number in the reference list; "[256, 480]" is then a range. */
  lastReference?: number;
}

const abbreviations: Array<[RegExp, string]> = [
  [/\be\.\s?g\.(?:,)?/gi, "for example,"],
  [/\bi\.\s?e\.(?:,)?/gi, "that is,"],
  [/\bet al\./g, "et al"],
  [/\bcf\./gi, "compare"],
  [/\bvs\.?(?=\s)/gi, "versus"],
  [/\bw\.\s?r\.\s?t\.?/gi, "with respect to"],
  [/\bi\.\s?i\.\s?d\./gi, "i i d"],
  [/\ba\.\s?k\.\s?a\./gi, "also known as"],
  [/\bs\.\s?t\.(?=\s)/g, "such that"],
  [/\bresp\./gi, "respectively"],
  [/\bapprox\./gi, "approximately"],
  [/\betc\.(?=\s+\p{Ll}|[,;)])/giu, "etcetera"],
  [/\bFigs\.(?=\s*\d)/g, "Figures"],
  [/\bFig\.(?=\s*\d)/g, "Figure"],
  [/\bEq(?:n|ns|s)\.\s*(?=\(?\d+\)?\s*(?:and|,|–|-)\s*\(?\d)/g, "Equations "],
  [/\bEq(?:n|ns|s)?\.\s*(?=\(?\d)/g, "Equation "],
  [/\bSecs?\.(?=\s*\d)/g, "Section"],
  [/\bSect\.(?=\s*\d)/g, "Section"],
  [/§\s*(?=[\dA-Z])/g, "Section "],
  [/\bTab\.(?=\s*\d)/g, "Table"],
  [/\bRefs?\.(?=\s*\[?\d)/g, "Reference"],
  [/\bThm\.(?=\s*\d)/g, "Theorem"],
  [/\bDef\.(?=\s*\d)/g, "Definition"],
  [/\bAlg\.(?=\s*\d)/g, "Algorithm"],
  [/\bApp\.(?=\s*\p{Lu})/gu, "Appendix"],
  [/\bpp\.(?=\s*\d)/g, "pages"],
  [/\bNo\.(?=\s*\d)/g, "number"],
];

const greek: Record<string, string> = {
  α: "alpha",
  β: "beta",
  γ: "gamma",
  δ: "delta",
  ε: "epsilon",
  ϵ: "epsilon",
  ζ: "zeta",
  η: "eta",
  θ: "theta",
  ϑ: "theta",
  κ: "kappa",
  λ: "lambda",
  μ: "mu",
  ν: "nu",
  ξ: "xi",
  π: "pi",
  ρ: "rho",
  σ: "sigma",
  ς: "sigma",
  τ: "tau",
  φ: "phi",
  ϕ: "phi",
  χ: "chi",
  ψ: "psi",
  ω: "omega",
  Γ: "Gamma",
  Δ: "Delta",
  Θ: "Theta",
  Λ: "Lambda",
  Ξ: "Xi",
  Π: "Pi",
  Σ: "Sigma",
  Φ: "Phi",
  Ψ: "Psi",
  Ω: "Omega",
};

const symbols: Array<[RegExp, string | ((sign: string) => string)]> = [
  [/[≈≃≅]/g, " approximately "],
  [/≤|⩽/g, " less than or equal to "],
  [/≥|⩾/g, " greater than or equal to "],
  [/≪/g, " much less than "],
  [/≫/g, " much greater than "],
  [/≠/g, " not equal to "],
  [/±/g, " plus or minus "],
  [/:=|≜|≡/g, " is defined as "],
  [/(\d)\s*×\s*(?=\d)/g, "$1 by "],
  [/(\d)\s*×/g, "$1 times"],
  [/×/g, " times "],
  [/→|⇒/g, " to "],
  [/∈/g, " in "],
  [/∉/g, " not in "],
  [/⊆|⊂/g, " a subset of "],
  [/∪/g, " union "],
  [/∩/g, " intersected with "],
  [/∞/g, " infinity "],
  [/∝/g, " proportional to "],
  [/∀/g, " for all "],
  [/∃/g, " there exists "],
  [/∇/g, " the gradient of "],
  [/∂/g, " partial "],
  [/[·⋅](?=\s*[\p{L}\d(])/gu, " times "],
  [/∼|~(?=\s*\d)/g, " about "],
  [/√/g, " the square root of "],
  [/∑/g, " the sum "],
  [/∏/g, " the product "],
  [/∫/g, " the integral "],
  [/∅/g, " empty set "],
  [
    /<<|>>/g,
    (sign: string) => (sign === "<<" ? " much less than " : " much greater than "),
  ],
  [/[|‖]/g, " "],
  [/°\s*C\b/g, " degrees Celsius"],
  [/°/g, " degrees "],
  [/&/g, " and "],
  [/\s=\s|(?<=[\p{L}\d)])=(?=[\p{L}\d(-])/gu, " equals "],
  [/(?<=[\p{L}\d)])\s*\+\s*(?=[\p{L}\d(])/gu, " plus "],
  [/\s<\s?(?=[\p{L}\d])|(?<=\p{L})<(?=\d)/gu, " less than "],
  [/\s>\s?(?=[\p{L}\d√(])|(?<=\p{L})>(?=\d)/gu, " greater than "],
  [/(?<=[\p{L}\d)])\s*−\s*(?=[\p{L}\d(])/gu, " minus "],
  [/−\s*(?=[\p{L}\d(])/gu, " minus "],
  [/(?<=\d)\s?[–—]\s?(?=\d)/g, " to "],
  [/(?<=\p{L})–(?=\p{L})/gu, "-"],
  [/\s*[–—]\s*/g, ", "],
  [/[•·▪◦●■►✓✗∗⋆†‡¶]/gu, " "],
];

const nameParticle =
  "(?:et al\\.?|and|&|de|da|di|del|della|der|den|des|du|la|le|van|von|ten|ter|al|el|bin)";
const authorYear = new RegExp(
  `^(?:(?:see|see also|also|e\\.\\s?g\\.,?|cf\\.|compare|as in|following|for example,?|i\\.\\s?e\\.,?)\\s+)?` +
    `\\p{Lu}[\\p{L}\\d'’.+-]*(?:,?\\s+(?:\\p{Lu}[\\p{L}\\d'’.+-]*|${nameParticle}))*,?\\s*` +
    `(?:(?:19|20)\\d{2}[a-z]?|in press|forthcoming)(?:\\s*,\\s*(?:(?:19|20)\\d{2})?[a-z]?)*` +
    `(?:,\\s*(?:§|Sec|Section|Ch|Chapter|pp?|Table|Figure|Theorem)\\.?\\s*[\\d.–-]+)?$`,
  "u",
);
/** "[BMR+20]", "[Vas17, DCLT18]": the style that builds marks from names. */
const letterKey = String.raw`[A-Z][A-Za-z]{0,7}(?:\^?\{?\+\}?\s?)?\d{2}[a-z]?`;
const letterMark = new RegExp(
  String.raw`\[\s*${letterKey}(?:\s*[,;]\s*${letterKey})*\s*\]`,
  "g",
);
const numberMark =
  /\[\s*\d+(?:\s*[,;–—-]\s*\d+)*(?:,\s*(?:§|Sec\.|p\.|pp\.|Ch\.|Thm\.)[^\]]{1,20})?\s*\]/g;

const beforeVerb =
  /^\s*(?:is|are|was|were|has|have|had|can|also|first|recently|(?:show|use|propose|observe|find|achieve|report|introduce|demonstrate|suggest|present|describe|argue|provide|apply|study|consider|train|extend)(?:s|d|ed)?|found|showed|shown|studies|applies|applied)\b/i;
const beforeBreak =
  /^\s*(?:[.,;:)]|$|(?:and|or|but|who|which|that|where|when|to|with|for|in|on|by|as|at|we|using|while)\b)|^\s*(?:is|are|was|were|has|have|uses?|used|shows?|proposes?)\b/i;
const afterPreposition =
  /\b(?:in|of|by|from|to|as|with|see|than|like|following|on|for|under|compare|cf\.|e\.\s?g\.,?|i\.\s?e\.,?)\s+$/i;
const afterOpening =
  /(?:^|(?<!\b(?:al|e\.\s?g|i\.\s?e|cf|vs|resp|Fig|Eq|Sec)\.?)[.!?:]\s+|\b(?:and|or|both|instance|example|recently|while|since|because|that|as|than|in),?\s+)$/i;

/** Stands for a removed citation until the sentence around it is known. */
const gone = "\uE000";

function dropCitations(text: string, lastReference = 0): string {
  let spoken = text
    .replace(numberMark, (mark) => {
      const numbers = (mark.match(/\d+/g) ?? []).map(Number);
      const isRange =
        numbers.includes(0) ||
        (lastReference > 0 && Math.max(...numbers) > lastReference);
      return isRange ? mark : gone;
    })
    .replace(letterMark, gone)
    .replace(
      /([([])([^()[\]]*(?:\([^()]*\)[^()[\]]*)*)[)\]]/g,
      (whole, open, inside) => {
        const parts = String(inside).split(/\s*;\s*/);
        const kept = parts.filter((part) => !authorYear.test(part.trim()));
        if (kept.length === parts.length) return whole;
        const rest = kept.join("; ").trim();
        if (!rest) return gone;
        return open === "(" ? `(${rest})` : `[${rest}]`;
      },
    );
  // "[2] and [3]", "[2], [3]" are one mention.
  spoken = spoken.replace(
    new RegExp(`${gone}(?:\\s*(?:,|;|and|or|&|,\\s*and)?\\s*${gone})+`, "g"),
    gone,
  );
  // "In [44], a few layers…": the mark is a word of the sentence, so the
  // sentence needs one in its place.
  const mention = (before: string) =>
    /\bsuch as\s+$/i.test(before)
      ? "those in earlier work"
      : /(?:^|(?<!e\.\s?g|i\.\s?e|cf)[.!?:]\s+)$/i.test(before)
        ? "Earlier work"
        : "earlier work";
  spoken = spoken.replace(new RegExp(gone, "g"), (_mark, at: number, whole: string) => {
    const before = whole.slice(0, at);
    const after = whole.slice(at + 1);
    const stands =
      (afterPreposition.test(before) && beforeBreak.test(after)) ||
      (afterOpening.test(before) && beforeVerb.test(after)) ||
      (/\b(?:and|or)\s+$/i.test(before) && /^\s*(?:[.,;:]|$)/.test(after));
    return stands ? mention(before) : gone;
  });
  return spoken
    .replace(/\((?:\s*(?:see(?: also)?|e\.\s?g\.,?|cf\.)\s+earlier work\s*)\)/gi, gone)
    .replace(new RegExp(`\\s*${gone}`, "g"), "");
}

const power = (raised: string) => {
  const value = raised.trim();
  if (/^2$/.test(value)) return " squared";
  if (/^3$/.test(value)) return " cubed";
  if (/^(?:T|⊤|⊺)$/u.test(value)) return " transpose";
  if (/^[∗*⋆]$/u.test(value)) return " star";
  if (/^['′]$/u.test(value)) return " prime";
  if (/^\p{Ll}$/u.test(value) || /^[\d−+-]/u.test(value) || /[−+/]/u.test(value))
    return ` to the ${value.replace(/^[−-]\s*/u, "minus ")}`;
  return ` ${value}`;
};

/** x_i, 10^{−9}, O(n^2 d), (x_1, …, x_n) in words. */
function sayMath(text: string): string {
  return (
    text
      // TeX puts an accent before its letter.
      .replace(/(\p{L})\u0302/gu, "$1 hat")
      .replace(/(?<=\p{L} (?:hat|tilde|bar))(?=[\p{L}\d])/gu, " ")
      // 410 with +160 over −180
      .replace(/\s?\^\{\+\s?([\d.]+)\}\s?_\{[−-]\s?([\d.]+)\}/g, " plus $1, minus $2,")
      .replace(/\^(?:\{([^}]*)\}|(\S))/g, (_m, braced?: string, single?: string) =>
        power(braced ?? single ?? ""),
      )
      .replace(/×\s*(?=10\s+to the)/g, " times ")
      .replace(
        /_\{([^}]*)\}/g,
        (_m, inside: string) => ` ${inside.replace(/,\s*/g, " ")} `,
      )
      .replace(/_/g, " ")
      .replace(/(\p{L}) +-(?=\p{L})/gu, "$1-")
      .replace(/(\p{L}) +\/ *(?=\p{L}|\d)/gu, "$1 over ")
      .replace(/(?<![\p{L}\d/])(\p{L})\/(\p{L}|\d+)(?![\p{L}\d/])/gu, "$1 over $2")
      // f(x), O(n): a single letter before a bracket is a function.
      .replace(/(?<![\p{L}\d])(\p{L})\(([^()]{1,40})\)/gu, "$1 of $2 ")
      // x 1, …, x n
      .replace(
        /([\p{L}\d][\p{L}\d ]{0,8}?)\s*,\s*(?:\.\s?\.\s?\.|…|⋯|· · ·)\s*,\s*(?=[\p{L}\d])/gu,
        "$1 through ",
      )
      .replace(/(\p{L}|\d)([α-ωΑ-Ωϵϕϑ])/gu, "$1 $2")
      .replace(/[α-ωΑ-Ωϵϕϑ]/gu, (letter, at: number, whole: string) => {
        const name = greek[letter];
        // Greek words stay as they are.
        if (
          !name ||
          /[α-ω]/u.test(whole[at + 1] ?? "") ||
          /[α-ω]/u.test(whole[at - 1] ?? "")
        )
          return letter;
        return /[\p{L}\d]/u.test(whole[at + 1] ?? "") ? `${name} ` : name;
      })
  );
}

const addressLead = /\b(?:at|from|see|on|in|via|visit|to|here)[:\s]*$/i;

function dropAddresses(text: string): string {
  return text
    .replace(/\{[^{}]*\}@[\w-]+(?:\.[\w-]+)+/g, "")
    .replace(/\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "")
    .replace(/<>/g, "")
    .replace(
      /(?:\bhttps?:\s?\/\/\s?|\bwww\.)[^\s)\]>]+|\b(?:github|gitlab|huggingface|zenodo|doi)\.(?:com|co|org)\/[^\s)\]>]+/gi,
      (address, at: number, whole: string) => {
        const stop = /[.,;:]+$/.exec(address)?.[0] ?? "";
        return addressLead.test(whole.slice(0, at))
          ? `the link given in the paper${stop}`
          : stop;
      },
    );
}

const romanValue = (numeral: string) => {
  const values: Record<string, number> = { I: 1, V: 5, X: 10, L: 50 };
  return [...numeral].reduce((sum, letter, i) => {
    const value = values[letter] ?? 0;
    return sum + (value < (values[numeral[i + 1]] ?? 0) ? -value : value);
  }, 0);
};

function sayHeading(text: string): string {
  let heading = text
    .replace(/^\s*(\d+(?:\.\d+)*)\.?\s+(?=\p{L})/u, "Section $1. ")
    .replace(
      /^\s*([IVX]+)\.\s+(?=\p{Lu})/u,
      (_m, numeral: string) => `Section ${romanValue(numeral)}. `,
    );
  // Some voices spell out words in capitals.
  const letters = heading.replace(/^Section [\d.]+ /, "");
  if (!/\p{Ll}/u.test(letters) && /\p{Lu}{4,}/u.test(letters))
    heading = heading.replace(
      // A short word alone in capitals is a name: "BERT", "GLUE".
      /\p{Lu}{6,}/u.test(letters)
        ? /\p{Lu}{4,}|(?<=\s)(?:OF|THE|AND|FOR|WITH|IN|ON|TO|BY|A)(?=\s)/gu
        : /(?!)/g,
      (word) =>
        word.length > 3 ? word[0] + word.slice(1).toLowerCase() : word.toLowerCase(),
    );
  return heading;
}

export function toSpokenText(
  text: string,
  options: SpokenTextOptions,
  kind: "heading" | "text" = "text",
): string {
  // Raised digits that are single characters keep their meaning.
  let spoken = text
    .replace(/²/g, "^2")
    .replace(/³/g, "^3")
    // Some publishers' fonts give + and = out as these letters.
    .replace(/þ\s?(?=\d)/g, "+")
    .replace(/(?<=\s)¼(?=\s)/g, "=")
    .replace(/^(\s*abstract)\s*[—–:-]\s*/i, "$1. ")
    // TeX puts an accent before its letter; NFKC would hide which side it is on.
    .replace(/ˆ\s?(\p{L})/gu, "$1 hat ")
    .replace(/˜\s?(\p{L})/gu, "$1 tilde ")
    .replace(/¯\s?(\p{L})/gu, "$1 bar ")
    .replace(/ (hat|tilde|bar) (?=[_^])/g, " $1")
    .normalize("NFKC")
    .replace(/\u00AD|[\u200B-\u200D\uFEFF\uE000-\uF8FF]|\p{Cc}/gu, "");
  spoken = dropAddresses(spoken);
  if (options.skipCitations) spoken = dropCitations(spoken, options.lastReference);
  if (kind === "heading") spoken = sayHeading(spoken);
  if (options.expandAbbreviations)
    for (const [pattern, replacement] of abbreviations)
      spoken = spoken.replace(pattern, replacement);
  spoken = sayMath(spoken);
  for (const [pattern, replacement] of symbols)
    spoken =
      typeof replacement === "string"
        ? spoken.replace(pattern, replacement)
        : spoken.replace(pattern, replacement);
  spoken = spoken
    .replace(/[{}]/g, "")
    .replace(/\(\s*[,;]?\s*\)|\[\s*\]|<\s*>|\{\s*\}/g, "")
    .replace(/\s+([.,;:!?)\]])/g, "$1")
    .replace(/([([])\s+/g, "$1")
    .replace(/,(?:\s*,)+/g, ",")
    .replace(/(?<=\p{L}[,;])(?=[(\p{L}])/gu, " ")
    .replace(/,\s*(?=[.;:!?)])/g, "")
    .replace(/([:;])\s*[,.]/g, "$1")
    .replace(/(?<!\.)\.\s?\.(?!\s?\.)/g, ".")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s,;:.)]+/, "")
    .trim();
  if (!/[\p{L}\d]/u.test(spoken)) return "";
  // Headings end with a stop so every voice pauses after them.
  if (kind === "heading" && !/[.!?:]$/.test(spoken)) spoken += ".";
  return spoken;
}
