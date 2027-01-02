// What a PDF says about itself: enough to look the paper up online.
import type { PdfFacts } from "../../../electron/library/types";

interface Piece {
  str: string;
  transform: number[];
  hasEOL: boolean;
}

/** Titles some programs write instead of the paper's own. */
const uselessTitle =
  /^(?:untitled|microsoft word|title|paper|main|manuscript|article|layout \d|\S+\.\w{2,5})\b/i;

export function factsFromPieces(pieces: Piece[], fileTitle = ""): PdfFacts {
  // Sideways text is a stamp in the margin (arXiv's, which names the paper).
  const upright = pieces.filter(({ transform }) => Math.abs(transform[1]) < 0.01);
  const sideways = pieces.filter((piece) => !upright.includes(piece));
  const sizeOf = (piece: Piece) => Math.round(Math.abs(piece.transform[3]) * 2) / 2;
  const sizes = [...new Set(upright.map(sizeOf))].sort((a, b) => b - a);
  const titles: string[] = [];
  for (const size of sizes.slice(0, 4)) {
    // Joined only while they follow each other: a title, not a scatter.
    let current = "";
    for (const piece of upright) {
      if (!piece.str.trim()) {
        if (current && !current.endsWith(" ")) current += " ";
      } else if (sizeOf(piece) === size) {
        current += piece.str + (piece.hasEOL ? " " : "");
      } else if (current) break;
    }
    const title = current
      .replace(/(\p{L})-\s+(?=\p{Ll})/gu, "$1")
      .replace(/\s+/g, " ")
      .trim();
    if (/\p{L}.*\p{L}/u.test(title) && title.length >= 12 && title.length <= 300)
      titles.push(title);
  }
  const own = fileTitle.replace(/\s+/g, " ").trim();
  if (own.length >= 12 && !uselessTitle.test(own)) titles.unshift(own.slice(0, 300));
  const text = (list: Piece[]) =>
    list.map((piece) => piece.str + (piece.hasEOL ? "\n" : " ")).join("");
  return {
    titles: [...new Set(titles)].slice(0, 3).map((title) => title.slice(0, 200)),
    text: `${text(sideways)}\n${text(upright)}`
      .replace(/(\p{L})-\s*\n\s*(?=\p{Ll})/gu, "$1")
      .replace(/[ \t]+/g, " ")
      .slice(0, 6000),
  };
}

/** `ownTitle` off: only the titles printed on the page, the largest first. */
export async function pdfFacts(data: Uint8Array, ownTitle = true): Promise<PdfFacts> {
  const [{ GlobalWorkerOptions, getDocument }, worker] = await Promise.all([
    import("pdfjs-dist"),
    import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
  ]);
  if (!GlobalWorkerOptions.workerSrc) GlobalWorkerOptions.workerSrc = worker.default;
  const document = await getDocument({ data: data.slice() }).promise.catch(
    (error: unknown) => {
      if ((error as Error | null)?.name === "PasswordException") return null;
      throw error;
    },
  );
  // Nothing can be read inside a locked PDF; its name may still tell.
  if (!document) return { titles: [], text: "" };
  try {
    const page = await document.getPage(1);
    const [content, metadata] = await Promise.all([
      page.getTextContent(),
      document.getMetadata().catch(() => null),
    ]);
    const title = (metadata?.info as { Title?: unknown } | undefined)?.Title;
    return factsFromPieces(
      content.items.flatMap((item) => ("str" in item ? [item as Piece] : [])),
      ownTitle && typeof title === "string" ? title : "",
    );
  } finally {
    void document.destroy();
  }
}
