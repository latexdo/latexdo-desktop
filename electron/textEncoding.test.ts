import { describe, expect, it } from "vitest";
import { adaptPandocLatex, textEncoding } from "./textEncoding.js";

const preamble = (text: string) => textEncoding(text).preamble.join("\n");

describe("LaTeX setup for imported text", () => {
  it("adds nothing to a text in a western European language", () => {
    expect(textEncoding("L’été « œuvre » – Łódź, 5 €…")).toMatchObject({
      header: [],
      preamble: ["\\usepackage[T1]{fontenc}", "\\usepackage[utf8]{inputenc}"],
      bodyStart: [],
      bodyEnd: [],
      warnings: [],
    });
  });

  it("declares the symbols and spaces Word puts in ordinary sentences", () => {
    const latex = preamble("p ≤ 5, 100\u202f%, ☐ a\u200bb, one α");
    expect(latex).toContain("\\DeclareUnicodeCharacter{2264}{\\ensuremath{\\leq}}");
    expect(latex).toContain("\\DeclareUnicodeCharacter{202F}{\\nobreak\\,}");
    expect(latex).toContain("\\DeclareUnicodeCharacter{2610}{\\ensuremath{\\square}}");
    expect(latex).toContain("\\DeclareUnicodeCharacter{200B}{{}}");
    expect(latex).toContain("\\DeclareUnicodeCharacter{03B1}{\\ensuremath{\\alpha}}");
    expect(latex).toContain("\\usepackage{amssymb}");
  });

  it.each([
    ["Привет", "\\usepackage[T1,T2A]{fontenc}"],
    ["Tiếng Việt", "\\usepackage[T1,T5]{fontenc}"],
    ["Ελληνικά", "\\usepackage{textalpha}"],
    ["中文", "\\usepackage{CJKutf8}"],
  ])("sets up the letters of %s", (text, line) => {
    expect(preamble(text)).toContain(line);
    expect(textEncoding(text).warnings).toEqual([]);
  });

  it.each([
    ["中文论文", "gbsn"],
    ["這個時候", "bsmi"],
    ["日本語のテスト", "min"],
    ["한국어", "mj"],
  ])("chooses a font that has %s", (text, font) => {
    const { bodyStart, bodyEnd } = textEncoding(text);
    expect(bodyStart).toEqual([`\\begin{CJK*}{UTF8}{${font}}`]);
    expect(bodyEnd).toEqual(["\\clearpage", "\\end{CJK*}"]);
  });

  it("still builds, and says so, when pdfLaTeX has no letters for the text", () => {
    const { preamble: lines, warnings } = textEncoding("مرحبا 中文 🙂");
    expect(lines).toContain("\\ifPDFTeX");
    expect(lines).toContain("  \\usepackage{fontspec}");
    expect(lines.join("\n")).toContain("\\usepackage{xeCJK}");
    expect(textEncoding("مرحبا 中文 🙂").header).toEqual(["% !TEX program = lualatex"]);
    expect(lines.join("\n")).toContain("\\DeclareUnicodeCharacter{1F642}{\\textbf{?}}");
    expect(warnings[0]).toContain("LuaLaTeX");
    expect(textEncoding("🙂").warnings[0]).toContain("this character");
  });

  it("sets right-to-left text as the main language only when it is most of it", () => {
    const arabic = preamble("\\section{مقدمة}\\label{introduction}\nهذا نص عربي");
    expect(arabic).toContain("\\babelprovide[import, main]{arabic}");
    const hebrew = preamble("One word שלום in English");
    expect(hebrew).toContain("\\usepackage[english, bidi=basic]{babel}");
    expect(hebrew).toContain("\\babelprovide[import]{hebrew}");
  });

  it.each([
    ["한국어 🙂", "korean"],
    ["日本語の 🙂", "japanese"],
    ["這個時候 🙂", "chinese-hant"],
    ["中文论文 🙂", "chinese-hans"],
  ])("breaks the lines of %s", (text, language) => {
    expect(preamble(text)).toContain(`\\babelprovide[import, onchar=ids]{${language}}`);
  });
});

describe("files written by Pandoc", () => {
  const pandoc = (body: string, selection = true, title = "") =>
    [
      "\\documentclass{article}",
      "\\usepackage{iftex}",
      "\\ifPDFTeX",
      "  \\usepackage[T1]{fontenc}",
      "  \\usepackage[utf8]{inputenc}",
      "\\else",
      "  \\usepackage{unicode-math}",
      "\\fi",
      ...(selection
        ? ["\\ifPDFTeX\\else", "  % xetex/luatex font selection", "\\fi"]
        : []),
      "\\usepackage[]{microtype}",
      `\\title{${title}}`,
      "\\begin{document}",
      body,
      "\\end{document}",
      "",
    ].join("\n");

  it("stay as they are when pdfLaTeX prints them", () => {
    const latex = pandoc("L’été, 5 €");
    expect(adaptPandocLatex(latex)).toEqual({ latex, warnings: [] });
    const other = "\\documentclass{book}\n\\begin{document}\nПривет\n\\end{document}\n";
    expect(adaptPandocLatex(other).latex).toBe(other);
  });

  it("get the letters pdfLaTeX needs", () => {
    const { latex, warnings } = adaptPandocLatex(pandoc("a → b", true, "Привет"));
    expect(latex).toContain("\\usepackage[T1,T2A]{fontenc}");
    expect(latex).toContain("\\DeclareUnicodeCharacter{2192}");
    expect(latex).toContain("\\usepackage[expansion=false]{microtype}");
    expect(latex).not.toContain("!TEX");
    expect(warnings).toEqual([]);
    const chinese = adaptPandocLatex(pandoc("中文")).latex;
    expect(chinese).toContain("\\begin{document}\n\\begin{CJK*}{UTF8}{gbsn}");
    expect(chinese).toContain("\\end{CJK*}\n\\end{document}");
  });

  it.each([true, false])("ask for LuaLaTeX for the rest (%s)", (selection) => {
    const { latex, warnings } = adaptPandocLatex(pandoc("مرحبا 🙂", selection));
    expect(latex.startsWith("% !TEX program = lualatex\n")).toBe(true);
    expect(latex.indexOf("add_fallback")).toBeGreaterThan(
      latex.indexOf("unicode-math"),
    );
    expect(latex.indexOf("add_fallback")).toBeLessThan(
      latex.indexOf("\\begin{document}"),
    );
    expect(latex.match(/\\fi$/gm)!.length).toBeGreaterThan(2);
    expect(warnings).toHaveLength(1);
  });
});
