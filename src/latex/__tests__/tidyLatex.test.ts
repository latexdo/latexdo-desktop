import { describe, expect, it } from "vitest";
import { tidyLatex } from "../tidyLatex";

const tidy = (lines: string[]) => {
  const once = tidyLatex(lines.join("\n"));
  // Tidying tidy output changes nothing.
  if (once !== null) expect(tidyLatex(once)).toBeNull();
  return once?.split("\n") ?? null;
};

describe("tidyLatex", () => {
  it("lays out a messy paper: headings, lists, figures and blank lines", () => {
    expect(
      tidy([
        "\\documentclass{article}",
        "\\begin{document}",
        "\\maketitle",
        "\\section{Introduction}",
        "\\label{sec:intro}",
        "We study things.   ",
        "",
        "",
        "",
        "Second paragraph.",
        "\\begin{itemize}",
        "",
        "\\item First point",
        "that continues here.",
        "",
        "\\item Second point",
        "\\begin{enumerate}",
        "\\item Nested",
        "\\end{enumerate}",
        "",
        "\\end{itemize}",
        "% Method section",
        "\\section{Method}",
        "\\begin{figure}[t]",
        "\\centering",
        "\\includegraphics{plot}",
        "\\caption{A plot.}",
        "\\end{figure}",
        "\\end{document}",
      ]),
    ).toEqual([
      "\\documentclass{article}",
      "\\begin{document}",
      "\\maketitle",
      "",
      "\\section{Introduction}",
      "\\label{sec:intro}",
      "",
      "We study things.",
      "",
      "Second paragraph.",
      "\\begin{itemize}",
      "    \\item First point",
      "        that continues here.",
      "    \\item Second point",
      "        \\begin{enumerate}",
      "            \\item Nested",
      "        \\end{enumerate}",
      "\\end{itemize}",
      "",
      "% Method section",
      "\\section{Method}",
      "",
      "\\begin{figure}[t]",
      "    \\centering",
      "    \\includegraphics{plot}",
      "    \\caption{A plot.}",
      "\\end{figure}",
      "\\end{document}",
    ]);
  });

  it("moves math, tables and pictures as a block without flattening alignment", () => {
    expect(
      tidy([
        "\\begin{figure}",
        "\\begin{align}",
        "  a &= b \\\\",
        "    &= c",
        "\\end{align}",
        "\\begin{tikzpicture}",
        "\\draw (0,0)",
        "    -- (1,1);",
        "\\end{tikzpicture}",
        "\\end{figure}",
      ]),
    ).toEqual([
      "\\begin{figure}",
      "    \\begin{align}",
      "        a &= b \\\\",
      "          &= c",
      "    \\end{align}",
      "    \\begin{tikzpicture}",
      "        \\draw (0,0)",
      "            -- (1,1);",
      "    \\end{tikzpicture}",
      "\\end{figure}",
    ]);
  });

  it("never touches verbatim-like environments", () => {
    const code = [
      "\\begin{itemize}",
      "    \\item Code:",
      "        \\begin{lstlisting}",
      "def f():   ",
      "",
      "",
      "      return 1",
      "        \\end{lstlisting}",
      "\\end{itemize}",
    ];
    expect(tidyLatex(code.join("\n"))).toBeNull();
  });

  it("ignores environment names inside comments and keeps \\itemsep apart from \\item", () => {
    expect(
      tidy([
        "\\begin{itemize}",
        "\\itemsep 0pt % \\begin{itemize}",
        "\\item One",
        "\\end{itemize}",
        "After.",
      ]),
    ).toEqual([
      "\\begin{itemize}",
      "    \\itemsep 0pt % \\begin{itemize}",
      "    \\item One",
      "\\end{itemize}",
      "After.",
    ]);
  });

  it("keeps the final newline and Windows line endings, and is idempotent", () => {
    const source = "\\section{A}\r\ntext\r\n";
    const once = tidyLatex(source)!;
    expect(once).toBe("\\section{A}\r\n\r\ntext\r\n");
    expect(tidyLatex(once)).toBeNull();
  });

  it("returns null for an already tidy source", () => {
    expect(tidyLatex("\\section{A}\n\nText.\n")).toBeNull();
  });
});

describe("tidyLatex block edge cases", () => {
  it("shifts tab-indented aligned bodies and keeps what the closing line opens", () => {
    expect(
      tidy([
        "\\begin{center}",
        "\\begin{align}",
        "\ta &= b \\\\",
        "  c &= d",
        "",
        "\\end{align}\\begin{itemize}",
        "\\item x",
        "\\end{itemize}",
        "\\end{center}",
      ]),
    ).toEqual([
      "\\begin{center}",
      "    \\begin{align}",
      "        a &= b \\\\",
      "        c &= d",
      "",
      "    \\end{align}\\begin{itemize}",
      "        \\item x",
      "    \\end{itemize}",
      "\\end{center}",
    ]);
  });

  it("closes outer environments from an aligned block's closing line", () => {
    expect(
      tidy([
        "\\begin{center}",
        "\\begin{equation}",
        "",
        "\\end{equation}\\end{center}",
        "after",
      ]),
    ).toEqual([
      "\\begin{center}",
      "    \\begin{equation}",
      "",
      "    \\end{equation}\\end{center}",
      "after",
    ]);
  });

  it("leaves code alone when it is not closed yet", () => {
    expect(tidyLatex("\\begin{verbatim}\n  never closed")).toBeNull();
  });

  it.each([
    "\\begin{pythoncode}\ndef f():\n    return 1\n\n\n  x\n\\end{pythoncode}",
    "\\begin{tcblisting}{}\nif x:\n    y\n\\end{tcblisting}",
    "\\lstnewenvironment{prog}{}{}\n\\begin{prog}\nif x:\n    y\n\\end{prog}",
    "\\newtcblisting[auto]{prog}[2][]{}\n\\begin{prog}\nif x:\n    y\n\\end{prog}",
    "\\newminted[prog]{python}{}\n\\begin{prog}\nif x:\n    y\n\\end{prog}",
    "Text \\begin{verbatim}\n  a\n    b\n\\end{verbatim}",
  ])("never changes code, whatever its environment is called: %j", (source) => {
    expect(tidyLatex(source)).toBeNull();
  });

  it("indents after a line that also opened code", () => {
    expect(
      tidyLatex(
        "\\begin{figure}\\begin{verbatim}\n a\n\\end{verbatim}\n\\caption{c}\n\\end{figure}",
      ),
    ).toContain("\n a\n");
  });

  it("leaves one-line blocks, nested same-family blocks and stray ends sensible", () => {
    expect(tidyLatex("\\begin{equation} x \\end{equation}\ny")).toBeNull();
    expect(
      tidy([
        "\\begin{equation}",
        "\\begin{split}",
        "a",
        "\\end{split}",
        "\\end{equation}",
      ]),
    ).toEqual([
      "\\begin{equation}",
      "    \\begin{split}",
      "    a",
      "    \\end{split}",
      "\\end{equation}",
    ]);
    expect(tidy(["\\begin{center}", "text \\end{center}", "\\end{foo}", "z"])).toEqual([
      "\\begin{center}",
      "    text \\end{center}",
      "\\end{foo}",
      "z",
    ]);
    expect(tidyLatex("\\section{A}\n\\end{center}")).toBeNull();
  });
});
