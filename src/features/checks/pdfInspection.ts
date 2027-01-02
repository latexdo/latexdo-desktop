// A close look at the finished PDF, page by page: what a reader, a printer or a
// journal's upload form will meet. Nothing here can be seen in the LaTeX files.
import type { PDFDocumentProxy } from "pdfjs-dist";

export type PdfCheckId =
  | "pdf-pages"
  | "pdf-layout"
  | "pdf-figures"
  | "pdf-fonts"
  | "pdf-info";

export interface PdfFinding {
  message: string;
  detail?: string;
  suggestion?: string;
  page?: number;
  /** In points from the top left corner of the page, to find its source line. */
  at?: { x: number; y: number };
}

export type PdfReport = Record<PdfCheckId, PdfFinding[]>;

type Matrix = [number, number, number, number, number, number];
interface Piece {
  str: string;
  transform: number[];
  width: number;
  hasEOL?: boolean;
}

/** Smaller than the smallest letters of a normal formula (5 pt). */
const smallestText = 4.7;
const lowestDpi = 150;
/** pdf.js leaves out letters beyond the paper: cut text ends right at its edge. */
const edge = 6;
const pointsPerInch = 72;

const times = (a: Matrix, b: Matrix): Matrix => [
  a[0] * b[0] + a[2] * b[1],
  a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4],
  a[1] * b[4] + a[3] * b[5] + a[5],
];

const quoted = (text: string) => {
  const line = text.replace(/\s+/g, " ").trim();
  return `“${line.length > 90 ? `${line.slice(0, 87).trimEnd()}…` : line}”`;
};

/** Letters without a meaning: the font does not say which ones they are. */
// eslint-disable-next-line no-control-regex -- these are what is looked for
const nameless = /[\u0000-\u0008\u000e-\u001f\ufffd\ue000-\uf8ff]/g;
// "[?]", "[?, 4]" and natbib's "(?)" stand where a citation was not found.
const unresolved =
  /(?<!\?)\?\?(?!\?)|\[\s*(?:[^[\]]{0,30},\s*)?\?\s*(?:,[^[\]]{0,30})?\]|\(\?\)/g;

export async function inspectPdf(
  document: PDFDocumentProxy,
  ops: Record<string, number>,
  isStopped: () => boolean = () => false,
): Promise<PdfReport> {
  const report: PdfReport = {
    "pdf-pages": [],
    "pdf-layout": [],
    "pdf-figures": [],
    "pdf-fonts": [],
    "pdf-info": [],
  };
  const fonts = new Set<string>();
  const drawing = [ops.fill, ops.stroke, ops.eoFill, ops.shadingFill, ops.fillStroke];
  let firstSize: [number, number] | null = null;
  let unreadable = 0;

  for (let number = 1; number <= document.numPages && !isStopped(); number += 1) {
    const page = await document.getPage(number);
    const [left, bottom, right, top] = page.view as Matrix;
    const width = right - left;
    const height = top - bottom;
    const at = (x: number, y: number) => ({
      x: Math.min(Math.max(x - left, 1), width - 1),
      y: Math.min(Math.max(top - y, 1), height - 1),
    });
    const [content, list] = await Promise.all([
      page.getTextContent(),
      page.getOperatorList(),
    ]);
    const pieces = content.items.filter((item) => "str" in item) as Piece[];

    // --- What is written on it ---
    let text = "";
    const starts = pieces.map((piece) => {
      const start = text.length;
      text += piece.str + (piece.hasEOL ? "\n" : "");
      return start;
    });
    for (const match of text.matchAll(unresolved)) {
      const index = starts.filter((start) => start <= match.index).length - 1;
      const piece = pieces[index];
      report["pdf-pages"].push({
        message: "A number or citation is missing",
        detail: quoted(
          text.slice(Math.max(0, match.index - 40), match.index + match[0].length + 30),
        ),
        suggestion: "Check the \\ref or \\cite there: its label or key does not exist.",
        page: number,
        at: piece && at(piece.transform[4]!, piece.transform[5]!),
      });
    }
    const letters = text.replace(/\s/g, "").length;
    if (letters >= 200 && (text.match(nameless)?.length ?? 0) > letters * 0.2)
      unreadable ||= number;

    // --- What is drawn on it ---
    let matrix: Matrix = [1, 0, 0, 1, 0, 0];
    const saved: Matrix[] = [];
    const usedFonts = new Set<string>();
    const pictures = new Set<string>();
    let drawn = false;
    for (const [index, op] of list.fnArray.entries()) {
      const args = list.argsArray[index] as unknown[] | null;
      if (op === ops.save) saved.push(matrix);
      else if (op === ops.restore) matrix = saved.pop() ?? matrix;
      else if (op === ops.transform) matrix = times(matrix, args as unknown as Matrix);
      else if (op === ops.paintFormXObjectBegin) {
        saved.push(matrix);
        if (args?.[0]) matrix = times(matrix, Array.from(args[0] as Matrix) as Matrix);
      } else if (op === ops.paintFormXObjectEnd) matrix = saved.pop() ?? matrix;
      else if (op === ops.setFont) usedFonts.add(String(args?.[0]));
      else if (op === ops.constructPath || drawing.includes(op)) drawn = true;
      else if (op === ops.paintImageXObject || op === ops.paintInlineImageXObject) {
        drawn = true;
        const inline = op === ops.paintInlineImageXObject;
        const image = (args?.[0] ?? {}) as { width?: number; height?: number };
        const pixels = inline
          ? [image.width ?? 0, image.height ?? 0]
          : [Number(args?.[1]), Number(args?.[2])];
        const wide = Math.hypot(matrix[0], matrix[1]);
        const high = Math.hypot(matrix[2], matrix[3]);
        const xs = [0, matrix[0], matrix[2], matrix[0] + matrix[2]].map(
          (x) => x + matrix[4],
        );
        const ys = [0, matrix[1], matrix[3], matrix[1] + matrix[3]].map(
          (y) => y + matrix[5],
        );
        const middle = at(
          (Math.min(...xs) + Math.max(...xs)) / 2,
          (Math.min(...ys) + Math.max(...ys)) / 2,
        );
        const name = inline ? `${number}-${index}` : String(args?.[0]);
        // A background is meant to reach the edges.
        if (
          wide * high < width * height * 0.6 &&
          (Math.min(...xs) < left - 2 ||
            Math.max(...xs) > right + 2 ||
            Math.min(...ys) < bottom - 2 ||
            Math.max(...ys) > top + 2)
        )
          report["pdf-layout"].push({
            message: "A picture runs off the page",
            suggestion: "Make it narrower, for example width=\\linewidth.",
            page: number,
            at: middle,
          });
        const dpi = Math.round(
          Math.min(pixels[0]! / wide, pixels[1]! / high) * pointsPerInch,
        );
        if (
          Math.min(wide, high) >= pointsPerInch * 0.75 &&
          dpi > 0 &&
          dpi < lowestDpi &&
          !pictures.has(name)
        ) {
          pictures.add(name);
          report["pdf-figures"].push({
            message: "A picture will look blurred in print",
            detail: `It has ${dpi} dots per inch at this size. Many journals ask for 300.`,
            suggestion:
              "Export it larger, or save the plot as a PDF: it stays sharp at any size.",
            page: number,
            at: middle,
          });
        }
      }
    }
    if (!text.trim() && !drawn && document.numPages < 30)
      report["pdf-pages"].push({
        message: "A page is empty",
        suggestion: "Look for an extra \\newpage, \\clearpage or a figure that moved.",
        page: number,
      });

    // --- Where the words are ---
    let tiny: { piece: Piece; size: number } | null = null;
    let outside: Piece | null = null;
    for (const piece of pieces) {
      if (!piece.str.trim()) continue;
      const [a, b, c, d, x, y] = piece.transform as Matrix;
      const size = Math.hypot(c, d);
      if (
        /\p{L}{3}|\d{2}/u.test(piece.str) &&
        size > 0.5 &&
        size < (tiny?.size ?? smallestText)
      )
        tiny = { piece, size };
      const along = Math.hypot(a, b) || 1;
      const endX = x + (a / along) * piece.width;
      const endY = y + (b / along) * piece.width;
      if (
        Math.min(x, endX) < left + edge ||
        Math.max(x, endX) > right - edge ||
        Math.min(y, endY) < bottom - 1 ||
        Math.max(y, endY) > top + 1
      )
        outside ??= piece;
    }
    if (outside)
      report["pdf-layout"].push({
        message: "Text runs off the page",
        detail: quoted(outside.str),
        suggestion: "Break the line, or make the table or formula narrower.",
        page: number,
        at: at(outside.transform[4]!, outside.transform[5]!),
      });
    if (tiny)
      report["pdf-figures"].push({
        message: "Text is too small to read",
        detail: `${quoted(tiny.piece.str)} is ${tiny.size.toFixed(1)} pt high. Most readers need 6 pt or more.`,
        suggestion: "Use larger letters in the figure or table, or show it bigger.",
        page: number,
        at: at(tiny.piece.transform[4]!, tiny.piece.transform[5]!),
      });

    // A page turned on its side is still the same paper.
    const size: [number, number] = [Math.min(width, height), Math.max(width, height)];
    firstSize ??= size;
    if (Math.abs(size[0] - firstSize[0]) > 3 || Math.abs(size[1] - firstSize[1]) > 3)
      report["pdf-layout"].push({
        message: "A page has another size than the first one",
        suggestion: "Printers and upload forms expect one paper size.",
        page: number,
      });

    // --- Its letters ---
    for (const id of usedFonts) {
      if (!page.commonObjs.has(id)) continue;
      const font = page.commonObjs.get(id) as Record<string, unknown>;
      const name = String(font.name ?? "").replace(/^[A-Z]{6}\+/, "") || "A font";
      const kind = font.isType3Font ? "bitmap" : font.missingFile ? "missing" : "";
      if (!kind || fonts.has(`${kind}${name}`)) continue;
      fonts.add(`${kind}${name}`);
      report["pdf-fonts"].push(
        kind === "bitmap"
          ? {
              message: "A font is a Type 3 font",
              detail: "IEEE and some other publishers refuse a PDF with Type 3 fonts.",
              suggestion:
                "In text: add \\usepackage{lmodern}. In a matplotlib figure: set pdf.fonttype to 42.",
              page: number,
            }
          : {
              message: `The font ${name} is not inside the PDF`,
              detail: "Another computer or a printer may show other letters.",
              suggestion:
                "It often comes from a figure: export that figure again with its fonts embedded.",
              page: number,
            },
      );
    }

    // --- Its links ---
    for (const link of await page.getAnnotations()) {
      if (link.subtype !== "Link") continue;
      const place = Array.isArray(link.rect)
        ? at(link.rect[0], link.rect[1])
        : undefined;
      if (typeof link.dest === "string" && !(await document.getDestination(link.dest)))
        report["pdf-info"].push({
          message: "A link leads nowhere",
          detail: `Its target “${link.dest}” is not in the PDF.`,
          page: number,
          at: place,
        });
      else if (/^file:|^https?:\/\/(?:localhost|127\.)/i.test(link.unsafeUrl ?? ""))
        report["pdf-info"].push({
          message: "A link only works on your computer",
          detail: String(link.unsafeUrl),
          suggestion: "Use a public web address.",
          page: number,
          at: place,
        });
    }
    page.cleanup();
  }

  if (unreadable)
    report["pdf-pages"].push({
      message: "The words cannot be searched, copied or read aloud",
      detail: "The PDF shows letters but does not say which ones they are.",
      suggestion: "Add \\usepackage{cmap} and \\usepackage[T1]{fontenc}.",
      page: unreadable,
    });

  const [metadata, outline] = await Promise.all([
    document.getMetadata().catch(() => null),
    document.getOutline().catch(() => null),
  ]);
  const info = (metadata?.info ?? {}) as Record<string, unknown>;
  const says = (name: string) => typeof info[name] === "string" && info[name].trim();
  if (!says("Title"))
    report["pdf-info"].push({
      message: "The PDF does not say its title",
      detail: "Screen readers and search engines then use the file name.",
      suggestion: "Load hyperref and add \\hypersetup{pdftitle={Your title}}.",
    });
  if (!says("Language"))
    report["pdf-info"].push({
      message: "The PDF does not say its language",
      detail: "A screen reader may read it with the wrong voice.",
      suggestion: "Load hyperref and add \\hypersetup{pdflang={en}}.",
    });
  if (document.numPages >= 15 && !outline?.length)
    report["pdf-info"].push({
      message: "A long PDF without bookmarks",
      detail: "Readers cannot jump to a section from the side of the window.",
      suggestion: "Load hyperref: it makes them from your sections.",
    });
  return report;
}

export async function inspectPdfData(
  data: Uint8Array,
  isStopped?: () => boolean,
): Promise<PdfReport> {
  const [{ GlobalWorkerOptions, getDocument, OPS }, worker] = await Promise.all([
    import("pdfjs-dist"),
    import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
  ]);
  if (!GlobalWorkerOptions.workerSrc) GlobalWorkerOptions.workerSrc = worker.default;
  // The worker takes the buffer it is given, so it gets a copy.
  const document = await getDocument({ data: data.slice() }).promise;
  try {
    return await inspectPdf(document, OPS, isStopped);
  } finally {
    void document.destroy();
  }
}
