// @vitest-environment node
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { samplePdf } from "../__tests__/samplePdf.js";
import { importPdfIntoProject } from "./index.js";

/** A one-page paper: text at a position and size, then raw drawing commands. */
function paper(lines: [text: string, y: number, size?: number][], drawing = "") {
  const text = lines
    .map(
      ([value, y, size = 10]) =>
        `BT /F1 ${size} Tf 60 ${y} Td (${value.replace(/[\\()]/g, "\\$&")}) Tj ET`,
    )
    .join("\n");
  const stream = `${text}\n${drawing}`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count 1 /Kids [4 0 R] >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents 5 0 R >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ];
  let file = "%PDF-1.4\n";
  const offsets = objects.map((body, index) => {
    const at = file.length;
    file += `${index + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const table = file.length;
  file += `xref\n0 6\n0000000000 65535 f \n${offsets
    .map((at) => `${String(at).padStart(10, "0")} 00000 n \n`)
    .join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`;
  return Buffer.from(file, "latin1");
}

let folder: string;
let project: string;
beforeEach(async () => {
  folder = await mkdtemp(path.join(os.tmpdir(), "latexdo-pdf-import-"));
  project = path.join(folder, "project");
  await mkdir(project);
});
afterEach(() => rm(folder, { recursive: true, force: true }));

async function run(data: Uint8Array, name = "Paper.pdf") {
  const source = path.join(folder, name);
  await writeFile(source, data);
  return importPdfIntoProject(project, source);
}
const read = (name: string) => readFile(path.join(project, name), "utf8");

const article = () =>
  paper(
    [
      ["Recovering Science From Paper", 720, 18],
      ["1 Introduction", 670, 14],
      ["We recover documents from print, as others did before us [1].", 640],
      ["The results are shown in Figure 1 and were surprising to us all.", 628],
      ["Nobody has reported this effect before, as far as we know [9].", 616],
      ["Figure 1: The effect as described in [1].", 400],
      ["References", 330, 14],
      ["[1] J. Smith. A study of printed papers. Journal of Print, 12:1-9, 2020.", 300],
    ],
    // A plot: a frame and a line in it.
    "1 w 80 420 300 150 re S 0.2 0.4 0.8 rg 100 440 60 90 re f 200 440 60 40 re f",
  );

describe("importing a PDF into a project", () => {
  it("writes the source, the bibliography and the artwork, and links them", async () => {
    const result = await run(article());
    expect(result).toMatchObject({
      relativePath: "paper.tex",
      bibRelativePath: "paper.bib",
      assetDirectory: "assets/paper",
      mediaFiles: ["assets/paper/paper-source.pdf"],
      pageCount: 1,
      stats: { figures: 1, references: 1 },
    });
    const tex = await read("paper.tex");
    expect(tex).toContain("\\section{Introduction}");
    expect(tex).toContain("We recover documents from print");
    expect(tex).toMatch(/\\cite\w*\{/);
    expect(tex).toMatch(/\\ref\{fig:1\}/);
    expect(tex).toContain("assets/paper/paper-source.pdf");
    expect(await read("paper.bib")).toContain("study of printed papers");
    expect(await readFile(path.join(project, result.mediaFiles[0]))).toEqual(article());
  });

  it("tells what to check, including a citation it could not match", async () => {
    const { warnings } = await run(article());
    const all = warnings.join("\n");
    expect(all).toContain("Compare it against the PDF before you submit");
    expect(all).toContain("Figures are cropped out of a copy");
    expect(all).toContain("1 citation marker did not match");
    expect(await read("paper.tex")).toContain("[9]");
  });

  it("never overwrites files from an earlier import", async () => {
    await run(article());
    await writeFile(path.join(project, "paper.tex"), "my edits");
    const second = await run(article());
    expect(second.relativePath).toBe("paper-2.tex");
    expect(await read("paper.tex")).toBe("my edits");
    expect(second.mediaFiles).toEqual(["assets/paper-2/paper-2-source.pdf"]);
  });

  it("makes a safe file name from any PDF name", async () => {
    const text = "This page has enough words on it to be imported as a document.";
    expect((await run(samplePdf([text]), "Thèse (final) n°2.pdf")).relativePath).toBe(
      "these-final-n-2.tex",
    );
    expect((await run(samplePdf([text]), "論文.pdf")).relativePath).toBe(
      "imported-document.tex",
    );
  });

  it.each([
    ["a scan without text", samplePdf([""]), "scan.pdf", "Run it through OCR first"],
    ["another kind of file", Buffer.from("text"), "notes.txt", "Select a .pdf file"],
    ["a broken PDF", Buffer.from("not a pdf at all"), "broken.pdf", "Invalid PDF"],
  ])("refuses %s and leaves the project as it was", async (_, data, name, reason) => {
    await expect(run(data, name)).rejects.toThrow(reason);
    expect(await readdir(project)).toEqual([]);
  });

  it("refuses a folder that is named like a PDF", async () => {
    const source = path.join(folder, "folder.pdf");
    await mkdir(source);
    await expect(importPdfIntoProject(project, source)).rejects.toThrow(
      "Select a PDF file",
    );
  });
});
