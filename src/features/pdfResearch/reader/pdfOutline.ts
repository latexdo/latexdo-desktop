import type { PDFDocumentProxy } from "pdfjs-dist";

export interface OutlineEntry {
  title: string;
  pageNumber: number;
}

interface Piece {
  str: string;
  transform: number[];
}

const maxEntries = 40;
const maxPagesRead = 60;

const knownHeading =
  /^(?:(?:\d{1,2}|[IVX]{1,5})\.?\s+)?(?:abstract|introduction|background|related work|methods?|methodology|approach|experiments?|evaluation|results|discussion|limitations|conclusions?|acknowledge?ments?|references|bibliography|appendix)$/i;
const numberedHeading = /^(?:\d{1,2}|[IVX]{1,5}|[A-H])\.?\s+\p{Lu}[^.!?]{2,70}$/u;

/** The section headings printed on a page, for a PDF without bookmarks. */
export function headingsOnPage(pieces: Piece[]): string[] {
  const lines: { y: number; size: number; text: string }[] = [];
  const letters = new Map<number, number>();
  for (const { str, transform } of pieces) {
    // Sideways text is a stamp in the margin.
    if (!str.trim() || Math.abs(transform[1]) > 0.01) continue;
    const size = Math.round(Math.abs(transform[3]) * 2) / 2;
    letters.set(size, (letters.get(size) ?? 0) + str.length);
    const last = lines.at(-1);
    if (last && Math.abs(last.y - transform[5]) < 2) {
      last.text += ` ${str}`;
      last.size = Math.max(last.size, size);
    } else lines.push({ y: transform[5], size, text: str });
  }
  const body = [...letters].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
  return lines
    .map((line) => ({ ...line, text: line.text.replace(/\s+/g, " ").trim() }))
    .filter(
      ({ text, size }) =>
        knownHeading.test(text) || (size > body * 1.08 && numberedHeading.test(text)),
    )
    .map(({ text }) => text);
}

async function pageOf(document: PDFDocumentProxy, dest: unknown) {
  const target = typeof dest === "string" ? await document.getDestination(dest) : dest;
  const page: unknown = Array.isArray(target) ? target[0] : null;
  if (typeof page === "number") return page + 1;
  if (!page) return null;
  return (await document.getPageIndex(page as { num: number; gen: number })) + 1;
}

/** The bookmarks of the PDF, or else the headings found in its text. */
export async function outlineOf(document: PDFDocumentProxy): Promise<OutlineEntry[]> {
  const entries: OutlineEntry[] = [];
  for (const { title, dest } of (await document.getOutline().catch(() => null)) ?? []) {
    const pageNumber = await pageOf(document, dest).catch(() => null);
    if (title.trim() && pageNumber) entries.push({ title: title.trim(), pageNumber });
  }
  if (entries.length) return entries.slice(0, maxEntries);
  const seen = new Set<string>();
  const pages = Math.min(document.numPages, maxPagesRead);
  for (let pageNumber = 1; pageNumber <= pages; pageNumber += 1) {
    const page = await document.getPage(pageNumber);
    const { items } = await page.getTextContent();
    for (const title of headingsOnPage(
      items.flatMap((item) => ("str" in item ? [item as Piece] : [])),
    )) {
      // A running header repeats the section's name on every page.
      if (seen.has(title.toLowerCase())) continue;
      seen.add(title.toLowerCase());
      entries.push({ title, pageNumber });
    }
  }
  return entries.slice(0, maxEntries);
}

export async function openPdf(data: Uint8Array): Promise<PDFDocumentProxy> {
  const [{ GlobalWorkerOptions, getDocument }, worker] = await Promise.all([
    import("pdfjs-dist"),
    import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
  ]);
  if (!GlobalWorkerOptions.workerSrc) GlobalWorkerOptions.workerSrc = worker.default;
  return getDocument({ data: data.slice() }).promise;
}

export async function loadPdfOutline(data: Uint8Array): Promise<OutlineEntry[]> {
  const document = await openPdf(data);
  try {
    return await outlineOf(document);
  } finally {
    void document.destroy();
  }
}
