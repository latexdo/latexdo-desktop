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
  /** First lines of the file: the engine it needs, when pdfLaTeX cannot print it. */
  header: string[];
  /** Lines for the preamble, in place of `fontenc` and `inputenc`. */
  preamble: string[];
  /** The two halves of `preamble`, for a file that already tells the engines apart. */
  pdfLines: string[];
  unicodeLines: string[];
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
  const pdfLines = [
    `\\usepackage[${encodings.join(",")}]{fontenc}`,
    "\\usepackage[utf8]{inputenc}",
    ...packages,
    ...declarations,
  ];
  const warnings: string[] = [];
  let preamble = pdfLines;
  let unicodeLines: string[] = [];
  if (missing.length) {
    unicodeLines = luaPreamble(content, usesCjk);
    preamble = [
      "\\usepackage{iftex}",
      "\\ifPDFTeX",
      ...pdfLines.map((line) => `  ${line}`),
      "\\else",
      "  \\usepackage{fontspec}",
      ...unicodeLines.map((line) => `  ${line}`),
      "\\fi",
    ];
    const shown = missing.slice(0, 8).join(" ");
    warnings.push(
      `pdfLaTeX cannot print ${missing.length === 1 ? "this character" : "these characters"}: ${shown}${missing.length > 8 ? " and more" : ""}. The first line of the file asks for LuaLaTeX instead, and LatexDo compiles it that way. With pdfLaTeX they show as "?".`,
    );
  }
  const header = missing.length ? ["% !TEX program = lualatex"] : [];
  const parts = { header, preamble, pdfLines, unicodeLines, warnings };
  if (!usesCjk) {
    return { ...parts, bodyStart: [], bodyEnd: [] };
  }
  const font = has(/\p{Script=Hangul}/u)
    ? "mj"
    : has(/[\p{Script=Hiragana}\p{Script=Katakana}]/u)
      ? "min"
      : traditional.test(content)
        ? "bsmi"
        : "gbsn";
  return {
    ...parts,
    bodyStart: [`\\begin{CJK*}{UTF8}{${font}}`],
    bodyEnd: ["\\clearpage", "\\end{CJK*}"],
  };
}

/** Everyday characters written differently in simplified Chinese. */
const traditional = /[們這個來時說國對會學經發後點開關與為過還種實現應體]/;

const arialUnicode = "/System/Library/Fonts/Supplemental/Arial Unicode.ttf";

/** Fonts to look for, best first: file names in the TeX tree, then system files. */
const fallbackFonts: { files: string[]; options?: string }[] = [
  {
    files: [
      "Amiri-Regular.ttf",
      "amiri-regular.ttf",
      "/System/Library/Fonts/GeezaPro.ttc",
      "C:/Windows/Fonts/times.ttf",
      "/usr/share/fonts/truetype/noto/NotoNaskhArabic-Regular.ttf",
    ],
    options: "script=arab;",
  },
  {
    files: [
      "NotoColorEmoji.ttf",
      "/System/Library/Fonts/Apple Color Emoji.ttc",
      "C:/Windows/Fonts/seguiemj.ttf",
      "/usr/share/fonts/truetype/noto/NotoColorEmoji.ttf",
    ],
  },
  { files: ["FreeSerif.otf", "C:/Windows/Fonts/Nirmala.ttf"] },
  {
    files: [
      "DejaVuSans.ttf",
      arialUnicode,
      "C:/Windows/Fonts/seguisym.ttf",
      "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    ],
  },
];

/** Has every East Asian language, on most Linux systems. */
const notoCjk = "/usr/share/fonts/opentype/noto/NotoSerifCJK-Regular.ttc";

/** The East Asian language of a text, with fonts for it. */
function eastAsian(content: string): { language: string; fonts: string[] } {
  if (/\p{Script=Hangul}/u.test(content)) {
    return {
      language: "korean",
      fonts: [
        "UnBatang.ttf",
        "/System/Library/Fonts/AppleSDGothicNeo.ttc",
        "C:/Windows/Fonts/malgun.ttf",
        notoCjk,
      ],
    };
  }
  if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(content)) {
    return {
      language: "japanese",
      fonts: [
        "HaranoAjiMincho-Regular.otf",
        arialUnicode,
        "C:/Windows/Fonts/msgothic.ttc",
        notoCjk,
      ],
    };
  }
  return traditional.test(content)
    ? {
        language: "chinese-hant",
        fonts: [
          "HaranoAjiMincho-Regular.otf",
          arialUnicode,
          "C:/Windows/Fonts/msjh.ttc",
          notoCjk,
        ],
      }
    : {
        language: "chinese-hans",
        fonts: [
          "FandolSong-Regular.otf",
          arialUnicode,
          "C:/Windows/Fonts/msyh.ttc",
          notoCjk,
        ],
      };
}

/**
 * Setup for LuaLaTeX: letters the main font lacks come from the first of these fonts
 * that is installed, and Arabic and Hebrew run from right to left. Fonts are named by
 * file, because looking one up by name makes LuaLaTeX index every font first, which
 * takes minutes.
 */
function luaPreamble(content: string, usesCjk: boolean): string[] {
  const east = usesCjk ? eastAsian(content) : null;
  const lines = [
    "\\ifLuaTeX",
    "  \\directlua{",
    "    local fonts = {}",
    "    local function add(options, files)",
    "      for _, file in ipairs(files) do",
    '        if kpse.find_file(file, "truetype fonts") or kpse.find_file(file, "opentype fonts") or lfs.isfile(file) then',
    '          table.insert(fonts, "[" .. file .. "]:mode=harf;" .. options)',
    "          return",
    "        end",
    "      end",
    "    end",
    ...[...(east ? [{ files: east.fonts }] : []), ...fallbackFonts].map(
      ({ files, options = "" }: { files: string[]; options?: string }) =>
        `    add("${options}", {${files.map((file) => `"${file}"`).join(", ")}})`,
    ),
    '    luaotfload.add_fallback("importedtext", fonts)',
    "  }",
    "  \\setmainfont{lmroman10-regular.otf}[BoldFont=lmroman10-bold.otf, ItalicFont=lmroman10-italic.otf, BoldItalicFont=lmroman10-bolditalic.otf, RawFeature={fallback=importedtext}]",
    "  \\setmonofont{lmmono10-regular.otf}[ItalicFont=lmmono10-italic.otf, RawFeature={fallback=importedtext}]",
  ];
  const count = (pattern: RegExp): number => content.match(pattern)?.length ?? 0;
  const arabic = count(/\p{Script=Arabic}/gu);
  const hebrew = count(/\p{Script=Hebrew}/gu);
  const languages: string[] = [];
  let main = false;
  if (arabic || hebrew) {
    // Commands and labels are Latin letters whatever the language of the text.
    const words = content.replace(
      /\\(?:label|begin|end|hypertarget|ref|includegraphics)\{[^}]*\}|\\[A-Za-z]+/g,
      "",
    );
    main = arabic + hebrew > (words.match(/\p{Script=Latin}/gu)?.length ?? 0);
    languages.push(
      `  \\babelprovide[import${main ? ", main" : ""}]{${arabic >= hebrew ? "arabic" : "hebrew"}}`,
    );
  }
  // Without this, Chinese and Japanese lines run off the page: they have no spaces.
  if (east) languages.push(`  \\babelprovide[import, onchar=ids]{${east.language}}`);
  if (languages.length) {
    lines.push(
      `  \\usepackage[${main ? "" : "english, "}bidi=basic]{babel}`,
      ...languages,
    );
  }
  if (!usesCjk) return [...lines, "\\fi"];
  // The environment around the text belongs to pdfLaTeX's CJK package.
  return [
    ...lines,
    "  \\newenvironment{CJK*}[2]{}{}",
    "\\else",
    "  \\usepackage{xeCJK}",
    "\\fi",
  ];
}

/**
 * Gives a file written by Pandoc the same setup. Pandoc expects XeLaTeX or LuaLaTeX
 * for anything but Western European text, and pdfLaTeX stops at the first "→".
 */
export function adaptPandocLatex(latex: string): { latex: string; warnings: string[] } {
  const begin = "\\begin{document}";
  const bodyAt = Math.max(0, latex.indexOf(begin));
  // Of the preamble only lines such as the title are text.
  const texts = latex
    .slice(0, bodyAt)
    .split("\n")
    .filter((line) => /[^\t-~]/.test(line));
  const encoding = textEncoding([...texts, latex.slice(bodyAt)].join("\n"));
  const standard =
    /^ *\\usepackage\[T1\]\{fontenc\}\n *\\usepackage\[utf8\]\{inputenc\}\n/m;
  const isNeeded =
    encoding.pdfLines.length > 2 || !encoding.pdfLines[0]?.includes("[T1]");
  if (!isNeeded || !standard.test(latex) || !latex.includes(begin)) {
    return { latex, warnings: [] };
  }
  const indent = (lines: string[]): string =>
    lines.map((line) => `  ${line}\n`).join("");
  let result = latex.replace(standard, () => indent(encoding.pdfLines));
  if (encoding.unicodeLines.length) {
    // The second branch is where Pandoc leaves room for the choice of fonts.
    const selection = /(\\ifPDFTeX\\else\n(?: *%[^\n]*\n)?)/;
    result = selection.test(result)
      ? result.replace(selection, (match) => match + indent(encoding.unicodeLines))
      : result.replace(begin, () =>
          ["\\ifPDFTeX\\else", ...encoding.unicodeLines, "\\fi", begin].join("\n"),
        );
  }
  // Letters outside T1 can come from bitmap fonts, which microtype cannot stretch.
  result = result.replace(
    "\\usepackage[]{microtype}",
    () => "\\usepackage[expansion=false]{microtype}",
  );
  result = result.replace(begin, () => [begin, ...encoding.bodyStart].join("\n"));
  if (encoding.bodyEnd.length) {
    const end = result.lastIndexOf("\\end{document}");
    if (end >= 0)
      result = `${result.slice(0, end)}${encoding.bodyEnd.join("\n")}\n${result.slice(end)}`;
  }
  return {
    latex: [...encoding.header, result].join("\n"),
    warnings: encoding.warnings,
  };
}
