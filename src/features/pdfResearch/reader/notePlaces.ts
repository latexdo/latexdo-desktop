/*
 * Where in a paper a note is, in the words of someone who looks for it: "page
 * 3, left column, line 12", or the number printed in the margin when the paper
 * has line numbers.
 */
import type { PdfAnnotation } from "../domain/PdfAnnotation";
import type { PdfRect } from "../domain/PdfAnchor";
import { openPdf, type OutlineEntry } from "./pdfOutline";

/** A piece of text on a page, measured from the top left corner. */
export interface PlacedText {
  text: string;
  left: number;
  right: number;
  /** The line it stands on. */
  base: number;
  height: number;
}

export interface PageText {
  width: number;
  height: number;
  pieces: PlacedText[];
}

export interface NotePlace {
  page: number;
  /** "left column, line 12"; "" when the page has no text to count. */
  where: string;
  section: string;
}

const sameLine = 3;

/** Numbers in the margin: one below the other, and growing. */
function marginNumbers(pieces: PlacedText[]): PlacedText[] {
  const numbers = pieces.filter(({ text }) => /^\d{1,4}$/.test(text.trim()));
  const columns: PlacedText[][] = [];
  for (const piece of numbers) {
    const column = columns.find(
      ([first]) =>
        Math.abs(first.right - piece.right) < 2 ||
        Math.abs(first.left - piece.left) < 2,
    );
    if (column) column.push(piece);
    else columns.push([piece]);
  }
  return columns
    .filter((column) => {
      if (column.length < 5) return false;
      const values = [...column]
        .sort((a, b) => a.base - b.base)
        .map(({ text }) => Number(text));
      const step = values[1] - values[0];
      return (
        step > 0 && values.every((value, i) => !i || value - values[i - 1] === step)
      );
    })
    .flat();
}

interface Run {
  left: number;
  right: number;
  base: number;
  text: string;
}

/** What is printed without a gap: a line of one column. */
function runs(pieces: PlacedText[]): Run[] {
  const found: Run[] = [];
  const sorted = pieces
    .filter(({ text }) => text.trim())
    .sort((a, b) => a.base - b.base || a.left - b.left);
  const rows: PlacedText[][] = [];
  for (const piece of sorted) {
    const row = rows.at(-1);
    if (row && Math.abs(row[0].base - piece.base) < sameLine) row.push(piece);
    else rows.push([piece]);
  }
  for (const row of rows) {
    row.sort((a, b) => a.left - b.left);
    let run: Run | null = null;
    for (const { left, right, base, text } of row) {
      if (run && left - run.right < 9) {
        run.right = Math.max(run.right, right);
        run.text += ` ${text}`;
      } else found.push((run = { left, right, base, text }));
    }
  }
  return found;
}

/** A heading without its number, which often stands apart from it. */
const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/^\s*(?:[\d.]*\d|[ivx]+(?=\.))[.\s]+/, "")
    .replace(/[^\p{L}\p{N}]+/gu, "");

export function placeOnPage(
  page: PageText,
  rects: readonly PdfRect[],
): { where: string; order: number; find: (title: string) => number | null } {
  const first = rects[0] ?? { x: 0, y: 0, width: 0, height: 0 };
  const x = (first.x + first.width / 2) * page.width;
  const y = (first.y + first.height / 2) * page.height;
  const numbers = marginNumbers(page.pieces);
  const lines = runs(page.pieces.filter((piece) => !numbers.includes(piece)));
  const middle = page.width / 2;
  const crosses = ({ left, right }: Run) => left < middle - 8 && right > middle + 8;
  const letters = (all: Run[]) => all.reduce((sum, { text }) => sum + text.length, 0);
  const twoColumns =
    letters(lines.filter(crosses)) < 0.35 * letters(lines) &&
    lines.some(({ right }) => right < middle + 8) &&
    lines.some(({ left }) => left > middle - 8);

  const near = (run: Run) =>
    Math.abs(run.base - y - 3) + Math.max(run.left - x, x - run.right, 0);
  const own = lines.length
    ? lines.reduce((best, run) => (near(run) < near(best) ? run : best))
    : null;
  const side = (run: Run) =>
    !twoColumns || crosses(run) ? 0 : (run.left + run.right) / 2 < middle ? 1 : 2;
  /** Reading order: what goes over both columns first, then left, then right. */
  const order = (run: Run) => side(run) * 10_000 + run.base;

  let where = "";
  const printed = numbers
    .filter(({ base }) => Math.abs(base - (own?.base ?? y)) < 8)
    .sort(
      (a, b) =>
        Math.abs(a.left - (own?.left ?? x)) - Math.abs(b.left - (own?.left ?? x)),
    )[0];
  if (printed) where = `line ${printed.text.trim()}`;
  else if (own) {
    const column = side(own);
    const above = new Set(
      lines
        .filter((run) => (column ? side(run) === column : true) && run.base <= own.base)
        .map(({ base }) => Math.round(base / sameLine)),
    );
    where = `${["", "left column, ", "right column, "][column]}line ${above.size}`;
  }
  return {
    where,
    order: own ? order(own) : 0,
    find: (title) => {
      const wanted = plain(title);
      const heading = lines.find(({ text }) => plain(text) === wanted);
      return heading ? order(heading) : null;
    },
  };
}

export async function placesOf(
  data: Uint8Array,
  annotations: readonly PdfAnnotation[],
  outline: readonly OutlineEntry[],
): Promise<Record<string, NotePlace>> {
  if (!annotations.length) return {};
  const document = await openPdf(data);
  try {
    const pages = new Map<number, PageText>();
    const places: Record<string, NotePlace> = {};
    for (const { id, pageNumber, anchor } of annotations) {
      // About the whole page, not about a line of it.
      if (!anchor.geometry.length) continue;
      let text = pages.get(pageNumber);
      if (!text) {
        const page = await document.getPage(pageNumber);
        const view = page.getViewport({ scale: 1 });
        const { items } = await page.getTextContent();
        text = {
          width: view.width,
          height: view.height,
          pieces: items.flatMap((item) => {
            // Sideways text is a stamp in the margin.
            if (!("str" in item) || Math.abs(item.transform[1] as number) > 0.01)
              return [];
            const [left, base] = view.convertToViewportPoint(
              item.transform[4] as number,
              item.transform[5] as number,
            ) as [number, number];
            return [
              {
                text: item.str,
                left,
                right: left + item.width,
                base,
                height: item.height,
              },
            ];
          }),
        };
        pages.set(pageNumber, text);
      }
      const place = placeOnPage(text, anchor.geometry);
      const section = outline
        .filter((entry) => {
          if (entry.pageNumber !== pageNumber) return entry.pageNumber < pageNumber;
          const at = place.find(entry.title);
          return at !== null && at <= place.order;
        })
        .at(-1);
      places[id] = {
        page: pageNumber,
        where: place.where,
        section: section?.title ?? "",
      };
    }
    return places;
  } finally {
    void document.destroy();
  }
}

/** "Page 3, left column, line 12". */
export const placeText = (page: number, place?: NotePlace) =>
  [`page ${page}`, place?.where].filter(Boolean).join(", ");
