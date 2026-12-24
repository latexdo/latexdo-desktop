import { describe, expect, it } from "vitest";
import { textEncoding } from "./textEncoding.js";

const preamble = (text: string) => textEncoding(text).preamble.join("\n");

describe("LaTeX setup for imported text", () => {
  it("adds nothing to a text in a western European language", () => {
    expect(textEncoding("L’été « œuvre » – Łódź, 5 €…")).toEqual({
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
    expect(lines).toContain("  \\usepackage{xeCJK}");
    expect(lines.join("\n")).toContain("\\DeclareUnicodeCharacter{1F642}{\\textbf{?}}");
    expect(warnings[0]).toContain("XeLaTeX");
    expect(textEncoding("🙂").warnings[0]).toContain("this character");
  });
});
