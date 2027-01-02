/*
 * "Done in LatexDo", in the margin of the first page of a PDF, as a link to
 * the website. It is put on the finished PDF: the LaTeX, the template and what
 * TeX set are the same with and without it.
 */
import { randomUUID } from "node:crypto";
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { deflateSync } from "node:zlib";
import { drawStamp, stampSize } from "./art.js";
import { findSpot, measureFirstPage, type Spot } from "./freeSpace.js";
import { PdfFile, readArray, writeDict } from "./pdfFile.js";

export const stampUrl = "https://latexdo.org";
const stampName = "latexdo-stamp";

export type StampOutcome = "stamped" | "no-room" | "not-possible";

export function addStamp(pdf: Buffer, { x, y, size }: Spot): Buffer {
  const file = new PdfFile(pdf);
  const { id, dict } = file.firstPage();
  const annotations = dict.has("Annots")
    ? readArray(file.resolve(dict.get("Annots")) || "[]")
    : [];
  if (annotations.some((one) => file.resolve(one).includes(`(${stampName})`)))
    return pdf;
  const contents = dict.get("Contents");
  const resolved = file.resolve(contents);
  const streams = resolved.startsWith("[")
    ? readArray(resolved)
    : contents
      ? [contents]
      : [];
  const stream = (body: string) => {
    const packed = deflateSync(body).toString("latin1");
    return `<</Length ${packed.length} /Filter /FlateDecode>>\nstream\n${packed}\nendstream`;
  };
  const at = (value: number) => String(Number(value.toFixed(2)));
  return file.extended((next) => {
    const before = next();
    const after = next();
    const link = next();
    const page = new Map(dict);
    // What the page leaves behind (its scale, its colours) stays its own.
    page.set("Contents", `[${before} 0 R ${streams.join(" ")} ${after} 0 R]`);
    page.set("Annots", `[${[...annotations, `${link} 0 R`].join(" ")}]`);
    const right = x + stampSize.width * size;
    const top = y + stampSize.height * size;
    return new Map([
      [before, stream("q")],
      [after, stream(`Q\n${drawStamp(x, y, size)}`)],
      [
        link,
        `<</Type /Annot /Subtype /Link /Rect [${[x, y, right, top].map(at).join(" ")}] /Border [0 0 0] /F 4 /P ${id} 0 R /NM (${stampName}) /Contents (Done in LatexDo) /A <</S /URI /URI (${stampUrl})>>>>`,
      ],
      [id, writeDict(page)],
    ]);
  });
}

/** Never at the cost of the PDF: when anything is unclear, it stays as it is. */
export async function stampPdfFile(pdfPath: string): Promise<StampOutcome> {
  const draft = `${pdfPath}.${randomUUID()}.stamp`;
  try {
    const pdf = await readFile(pdfPath);
    const use = await measureFirstPage(pdf);
    if (!use) return "not-possible";
    const spot = findSpot(use);
    if (!spot) return "no-room";
    const stamped = addStamp(pdf, spot);
    // Read again before it takes the place of the other: it has to open.
    if (!(await measureFirstPage(stamped))) return "not-possible";
    await writeFile(draft, stamped);
    await rename(draft, pdfPath);
    return "stamped";
  } catch {
    await rm(draft, { force: true }).catch(() => undefined);
    return "not-possible";
  }
}
