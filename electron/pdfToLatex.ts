/*
 * A PDF as a LaTeX project of its own: with the source its authors gave to
 * arXiv when the PDF is from there, rebuilt from its pages otherwise. The PDF
 * itself is kept beside it, to compare with.
 */
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { arxivIdOf, fetchArxivSource, writeSource } from "./arxivSource.js";
import { importPdfIntoProject } from "./pdfImport/index.js";
import type { PdfImportResult } from "./types.js";

export interface PdfToLatexRequest {
  fileName: string;
  data: Uint8Array;
  /** The text of the first page, stamps in the margin included. */
  firstPage: string;
}

export interface PdfToLatexResult {
  relativePath: string;
  from: "arxiv" | "pdf";
  stats: PdfImportResult["stats"] | null;
  pageCount: number | null;
}

/** Fills `folder`, which must not exist yet. Leaves nothing behind on failure. */
export async function pdfToLatex(
  folder: string,
  request: PdfToLatexRequest,
  userAgent: string,
): Promise<PdfToLatexResult> {
  await mkdir(folder);
  try {
    const id = arxivIdOf(request.fileName, request.firstPage);
    // Without a connection the pages are still there to rebuild it from.
    const source = id ? await fetchArxivSource(id, userAgent).catch(() => null) : null;
    if (source) {
      await writeSource(folder, source.files);
      // Beside it, to compare with; not over a file of the authors.
      await writeFile(path.join(folder, "original.pdf"), request.data, {
        flag: "wx",
      }).catch(() => undefined);
      return { relativePath: source.main, from: "arxiv", stats: null, pageCount: null };
    }
    const original = path.join(folder, "original.pdf");
    await writeFile(original, request.data);
    const rebuilt = await importPdfIntoProject(folder, original, "main");
    return {
      relativePath: rebuilt.relativePath,
      from: "pdf",
      stats: rebuilt.stats,
      pageCount: rebuilt.pageCount,
    };
  } catch (error) {
    await rm(folder, { recursive: true, force: true });
    throw error;
  }
}
