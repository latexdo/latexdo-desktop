/**
 * LaTeX setup for the characters an imported document really uses.
 *
 * Imported files are compiled with pdfLaTeX unless the user picks another engine, and
 * its standard setup stops with an error on the first letter outside the Latin
 * alphabet and on symbols such as "≤". Everything it needs is added here, only when
 * the text calls for it.
 */

import { mathSymbolFor } from "./pdfImport/symbols.js";

export interface TextEncoding {
  /** Lines for the preamble, in place of `fontenc` and `inputenc`. */
  preamble: string[];
  /** Lines right after `\begin{document}` and right before `\end{document}`. */
  bodyStart: string[];
  bodyEnd: string[];
  warnings: string[];
}

const spaces = new Map<number, string>([
  [0x2002, "\\enspace{}"],
  [0x2003, "\\quad{}"],
  [0x2004, "\\ "],
  [0x2005, "\\ "],
  [0x2006, "\\,"],
  [0x2007, "~"],
  [0x2008, "\\,"],
  [0x2009, "\\,"],
  [0x200a, "\\,"],
  [0x2010, "-"],
  [0x2011, "\\mbox{-}"],
  [0x2028, "\\ "],
  [0x2029, "\\ "],
  [0x202f, "\\nobreak\\,"],
  [0x205f, "\\,"],
  [0x2212, "\\ensuremath{-}"],
  [0x3000, "\\quad{}"],
]);

/** Marks from Word checklists and bullets, with their amssymb names. */
const marks = new Map<string, string>([
  ["☐", "\\square"],
  ["□", "\\square"],
  ["☑", "\\boxtimes"],
  ["☒", "\\boxtimes"],
  ["✓", "\\checkmark"],
  ["✔", "\\checkmark"],
  ["✗", "\\times"],
  ["✘", "\\times"],
  ["■", "\\blacksquare"],
  ["▪", "\\blacksquare"],
  ["●", "\\bullet"],
  ["○", "\\circ"],
  ["◆", "\\blacklozenge"],
  ["★", "\\bigstar"],
  ["▶", "\\blacktriangleright"],
  ["►", "\\blacktriangleright"],
]);

/** Characters that only steer other software: direction marks, joiners, variants. */
const invisible =
  /[\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]|[\ufe00-\ufe0f]/;

/** What the T1 and TS1 encodings print without any help. */
const standard =
  /[\t-\u017f\u0192\u0218-\u021b\u0237\u02c6\u02c7\u02d8-\u02dd\u2013\u2014\u2018-\u201a\u201c-\u201e\u2020-\u2022\u2026\u2030\u2031\u2039\u203a\u203b\u2044\u20ac\u2116\u2122\u2126]|[\u0300-\u036f]/;

const cjk =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303f\uff00-\uffef]/u;
const vietnamese = /[\u01a0\u01a1\u01af\u01b0\u1ea0-\u1ef9]/;

export function textEncoding(content: string): TextEncoding {
  const characters = [...new Set(content)].filter(
    (character) => !standard.test(character),
  );
  const has = (pattern: RegExp): boolean =>
    characters.some((character) => pattern.test(character));

  const encodings = ["T1"];
  const packages: string[] = [];
  const cyrillic = has(/\p{Script=Cyrillic}/u);
  if (has(vietnamese)) encodings.push("T5");
  // The last encoding is the one in use, and each of these also holds A to Z.
  if (cyrillic) encodings.push("T2A");
  // A single letter is a symbol, a run of them is a word in Greek.
  const greekWords = /\p{Script=Greek}{3}/u.test(content);
  if (greekWords) packages.push("\\usepackage{textalpha}");
  const usesCjk = has(cjk);
  if (usesCjk) packages.push("\\usepackage{CJKutf8}");

  const declarations: string[] = [];
  const missing: string[] = [];
  let usesMath = false;
  for (const character of characters) {
    const code = character.codePointAt(0) ?? 0;
    let replacement = spaces.get(code) ?? (invisible.test(character) ? "{}" : null);
    if (replacement === null) {
      if (
        (greekWords && /\p{Script=Greek}/u.test(character)) ||
        cjk.test(character) ||
        vietnamese.test(character) ||
        /[\u0400-\u045f\u0490-\u04ff]/.test(character)
      ) {
        continue;
      }
      const symbol = mathSymbolFor(character);
      const mark =
        marks.get(character) ??
        (!symbol?.requires || symbol.requires.startsWith("ams")
          ? symbol?.latex
          : undefined);
      if (mark) {
        replacement = `\\ensuremath{${mark}}`;
        usesMath = true;
      } else {
        missing.push(character);
        replacement = "\\textbf{?}";
      }
    }
    declarations.push(
      `\\DeclareUnicodeCharacter{${code.toString(16).toUpperCase().padStart(4, "0")}}{${replacement}}`,
    );
  }

  if (usesMath) packages.push("\\usepackage{amssymb}");
  const encoding = [
    `\\usepackage[${encodings.join(",")}]{fontenc}`,
    "\\usepackage[utf8]{inputenc}",
    ...packages,
    ...declarations,
  ];
  const warnings: string[] = [];
  let preamble = encoding;
  if (missing.length) {
    // Another engine can print these once the user names a font that has them.
    preamble = [
      "\\usepackage{iftex}",
      "\\ifPDFTeX",
      ...encoding.map((line) => `  ${line}`),
      "\\else",
      "  \\usepackage{fontspec}",
      ...packages.map((line) => `  ${line.replace("CJKutf8", "xeCJK")}`),
      "\\fi",
    ];
    const shown = missing.slice(0, 8).join(" ");
    warnings.push(
      `pdfLaTeX cannot print ${missing.length === 1 ? "this character" : "these characters"}: ${shown}${missing.length > 8 ? " and more" : ""}. They are kept in the source but show as "?" in the PDF. To print them, compile with XeLaTeX or LuaLaTeX and choose a font that has them with \\setmainfont.`,
    );
  }
  if (!usesCjk) {
    return { preamble, bodyStart: [], bodyEnd: [], warnings };
  }
  const font = has(/\p{Script=Hangul}/u)
    ? "mj"
    : has(/[\p{Script=Hiragana}\p{Script=Katakana}]/u)
      ? "min"
      : traditional.test(content)
        ? "bsmi"
        : "gbsn";
  return {
    preamble,
    bodyStart: [`\\begin{CJK*}{UTF8}{${font}}`],
    bodyEnd: ["\\clearpage", "\\end{CJK*}"],
    warnings,
  };
}

/** Everyday characters written differently in simplified Chinese. */
const traditional = /[們這個來時說國對會學經發後點開關與為過還種實現應體]/;
