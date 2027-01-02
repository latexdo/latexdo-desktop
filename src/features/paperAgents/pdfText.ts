// The text and properties of a PDF, page by page.

export interface PdfText {
  pages: string[];
  /** The web addresses that can be clicked. */
  links?: string[];
  /** What the file says about itself: author, title, creator. */
  info: Record<string, string>;
  /** Of the first page, in millimetres. */
  size: { width: number; height: number };
}

const maxPages = 200;

export async function readPdfText(data: Uint8Array): Promise<PdfText> {
  const [{ GlobalWorkerOptions, getDocument }, worker] = await Promise.all([
    import("pdfjs-dist"),
    import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
  ]);
  if (!GlobalWorkerOptions.workerSrc) GlobalWorkerOptions.workerSrc = worker.default;
  // The worker takes the buffer it is given, so it gets a copy.
  const document = await getDocument({ data: data.slice() }).promise;
  try {
    const pages: string[] = [];
    const links: string[] = [];
    let size = { width: 0, height: 0 };
    for (let number = 1; number <= document.numPages; number += 1) {
      if (number > maxPages) {
        pages.push("");
        continue;
      }
      const page = await document.getPage(number);
      if (number === 1) {
        const { width, height } = page.getViewport({ scale: 1 });
        const mm = (points: number) => Math.round((points / 72) * 25.4);
        size = { width: mm(width), height: mm(height) };
      }
      for (const { url } of await page.getAnnotations())
        if (typeof url === "string") links.push(url);
      const { items } = await page.getTextContent();
      pages.push(
        items
          .map((item) => ("str" in item ? item.str + (item.hasEOL ? "\n" : "") : ""))
          .join(""),
      );
    }
    const metadata = await document.getMetadata().catch(() => null);
    const info: Record<string, string> = {};
    for (const [name, value] of Object.entries(metadata?.info ?? {}))
      if (typeof value === "string" && value.trim()) info[name] = value.trim();
    return { pages, links, info, size };
  } finally {
    void document.destroy();
  }
}
