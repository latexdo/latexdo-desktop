// @vitest-environment node
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { deflateSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inspectPdf, type PdfReport } from "./pdfInspection";

// PDFs built by the real pdflatex. Skipped where TeX is not installed.
const pdflatex = ["/Library/TeX/texbin/pdflatex", "/usr/bin/pdflatex"].find(existsSync);

/** A grey picture of the given size. */
function png(size: number): Buffer {
  const table = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (data: Buffer) =>
    (data.reduce((c, byte) => table[(c ^ byte) & 255]! ^ (c >>> 8), 0xffffffff) ^
      0xffffffff) >>>
    0;
  const chunk = (name: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(name), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8;
  // Each line starts with a zero: "not filtered".
  const row = Buffer.concat([Buffer.alloc(1), Buffer.alloc(size, 128)]);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(Buffer.concat(Array(size).fill(row)))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

let root: string;
async function inspect(name: string, source: string): Promise<PdfReport> {
  await writeFile(path.join(root, `${name}.tex`), source);
  for (let run = 0; run < 2; run += 1)
    execFileSync(pdflatex!, ["-interaction=nonstopmode", `${name}.tex`], { cwd: root });
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const document = await pdfjs.getDocument({
    data: new Uint8Array(await readFile(path.join(root, `${name}.pdf`))),
    useSystemFonts: true,
  }).promise;
  try {
    return await inspectPdf(document as never, pdfjs.OPS);
  } finally {
    await document.destroy();
  }
}

describe.skipIf(!pdflatex)("a close look at a real PDF", () => {
  beforeAll(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), "latexdo-pdf-check-"));
    await writeFile(path.join(root, "coarse.png"), png(100));
    await writeFile(path.join(root, "fine.png"), png(900));
  });
  afterAll(() => rm(root, { recursive: true, force: true }));

  it("finds nothing in a careful paper", async () => {
    const report = await inspect(
      "good",
      String.raw`\documentclass{article}
\usepackage{graphicx,lmodern}
\usepackage[pdftitle={A careful paper},pdflang={en}]{hyperref}
\begin{document}
\section{One}\label{one}
Is it so? Really?! See Section~\ref{one} and $x_{i_{j}}^{2}$.
\includegraphics[width=3in]{fine.png}
\href{https://example.org}{A link}.
\end{document}`,
    );
    expect(report).toEqual({
      "pdf-pages": [],
      "pdf-layout": [],
      "pdf-figures": [],
      "pdf-fonts": [],
      "pdf-info": [],
    });
  }, 60_000);

  it("finds what is wrong, and on which page", async () => {
    const report = await inspect(
      "bad",
      String.raw`\documentclass{article}
\usepackage{graphicx}
\begin{document}
As in Figure~\ref{nowhere} and in \cite{nobody}.

\noindent\mbox{These words go on and on and on, much further than the paper is wide, and nobody will ever read how this long sentence ends in print.}
\newpage
\includegraphics[width=3in]{coarse.png}

\scalebox{0.3}{Tiny words}

\hspace*{4in}\includegraphics[width=3in]{fine.png}
\newpage
\mbox{}
\newpage
\pdfpagewidth=5in
Another size.
\end{document}`.replace("\\mbox{}\n", "\\thispagestyle{empty}\\mbox{}\n"),
    );
    const said = (id: keyof PdfReport) =>
      report[id].map(({ message, page }) => `${page ?? "-"} ${message}`);
    expect(said("pdf-pages")).toEqual([
      "1 A number or citation is missing",
      "1 A number or citation is missing",
      "3 A page is empty",
    ]);
    expect(said("pdf-layout")).toEqual([
      "1 Text runs off the page",
      "2 A picture runs off the page",
      "4 A page has another size than the first one",
    ]);
    expect(said("pdf-figures")).toEqual([
      "2 A picture will look blurred in print",
      "2 Text is too small to read",
    ]);
    expect(report["pdf-figures"][0]!.detail).toMatch(/^It has 33 dots/);
    expect(said("pdf-info")).toEqual([
      "- The PDF does not say its title",
      "- The PDF does not say its language",
    ]);
    // Where it is, from the top left corner: the first line of the page.
    expect(report["pdf-pages"][0]!.at!.y).toBeGreaterThan(100);
    expect(report["pdf-pages"][0]!.at!.y).toBeLessThan(200);
  }, 60_000);

  it("notices Type 3 fonts", async () => {
    const report = await inspect(
      "bitmap",
      String.raw`\documentclass{article}
\pdfmapfile{}
\begin{document}
Drawn with dots.
\end{document}`,
    );
    expect(report["pdf-fonts"].map(({ message }) => message)).toContain(
      "A font is a Type 3 font",
    );
  }, 60_000);
});
