import { describe, expect, it, vi } from "vitest";
import { defaultSettings } from "../../features/settings/settings";
import { bibliographyFiles, runPaperChecks } from "../runPaperChecks";
import { loadPaperSource } from "../paperSource";
import * as structure from "../structureAssistant";
import { check, messages, paper, words } from "./paperFixture";

const figure = "\\begin{figure}\\caption{C}\\label{fig:a}\\end{figure}";

it("points at the included file a finding comes from", async () => {
  const tree: Record<string, string> = {
    "p/main.tex": paper({ body: "\\input{parts/fig}" }),
    "p/parts/fig.tex": `% drawn by hand\n${figure}`,
  };
  const source = await loadPaperSource(
    "p/main.tex",
    async (path) => tree[path] ?? null,
  );
  const found = runPaperChecks({
    source,
    settings: defaultSettings,
    fallbackFile: "p/main.tex",
  });
  expect(found.map((item) => [item.file, item.line, item.category])).toEqual([
    ["p/parts/fig.tex", 2, "Submission"],
  ]);
});

it("reads chapters that also compile alone", () => {
  const chapter = (body: string) =>
    `\\ifx\\whole\\undefined\\begin{document}\\fi\n${body}\n\\ifx\\whole\\undefined\\end{document}\\fi`;
  const thesis = `\\documentclass{book}\\begin{document}\n${chapter("\\chapter{One} Text.")}\n${chapter(`\\chapter{Two} ${figure}`)}\n\\end{document}`;
  expect(messages(thesis)).toEqual(['Figure "fig:a" is never referenced']);
});

it("keeps the other checks when one breaks", () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const broken = vi.spyOn(structure, "runStructureChecks").mockImplementation(() => {
    throw new Error("broken");
  });
  expect(messages(paper({ body: figure }))).toEqual([
    'Figure "fig:a" is never referenced',
  ]);
  expect(error).toHaveBeenCalledOnce();
  broken.mockRestore();
  error.mockRestore();
});

it("gives the same findings for any line ending", () => {
  const text = paper({ body: `\n${figure}` });
  expect(messages(text.replace(/\n/g, "\r\n"))).toEqual(messages(text));
});

describe("while the paper is being typed", () => {
  // Cutting the paper anywhere is what the checks see between two keystrokes.
  it("never fails, and settles once the text is whole", () => {
    const text = paper({
      body: `See $x_{i}$ and~\\cite[p.~3]{a}. ${figure} \\ref{fig:a}`,
    });
    for (let cut = 0; cut < text.length; cut += 37)
      for (const item of check(text.slice(0, cut))) {
        expect(item.line).toBeGreaterThan(0);
        expect(item.message).not.toMatch(/undefined|NaN/);
      }
    expect(check(text)).toEqual([]);
  });

  it("does not swallow the text after an unclosed brace", () => {
    const text = paper({
      body: `Green \\cite{a and more.\n\\section{Trial}\n${words(30)}\n${figure}`,
    });
    expect(messages(text)).toEqual(['Figure "fig:a" is never referenced']);
  });
});

it("stays fast on a very long paper", () => {
  const section = `\\section{Part}\n${words(300)} \\cite{a} $x_i$ \\ref{b} \\emph{c {d} e}\n`;
  const text = paper({ body: section.repeat(300) });
  const start = performance.now();
  check(text);
  expect(performance.now() - start).toBeLessThan(3000);
});

it("lists the .bib files next to the root file", () => {
  const source = { text: "\\bibliography{a,b/c}\\addbibresource{d.bib}", origins: [] };
  expect(bibliographyFiles(source, "p/main.tex")).toEqual([
    "p/a.bib",
    "p/b/c.bib",
    "p/d.bib",
  ]);
});
