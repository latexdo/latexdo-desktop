import type { PdfRect } from "../domain/PdfAnchor";

/** Pieces this near, as a share of the page's width, belong to one line. */
const nearby = 0.02;

/**
 * One box for each line. A selection gives a box for every piece of text, often
 * twice, and boxes over each other look like dark stripes.
 */
export function markedLines(rects: readonly PdfRect[]): PdfRect[] {
  const lines: PdfRect[] = [];
  for (const rect of rects) {
    let line = { ...rect };
    // A piece can join two that were apart until now.
    for (let i = lines.length - 1; i >= 0; i -= 1) {
      if (!sameLine(lines[i], line)) continue;
      line = around(lines[i], line);
      lines.splice(i, 1);
      i = lines.length;
    }
    lines.push(line);
  }
  lines.sort((a, b) => a.y - b.y || a.x - b.x);
  // Lines set close together meet halfway.
  for (const [i, upper] of lines.entries())
    for (const lower of lines.slice(i + 1)) {
      const over = upper.y + upper.height - lower.y;
      const beside =
        upper.x + upper.width <= lower.x || lower.x + lower.width <= upper.x;
      if (over <= 0 || beside || over > Math.min(upper.height, lower.height)) continue;
      upper.height -= over / 2;
      lower.y += over / 2;
      lower.height -= over / 2;
    }
  return lines;
}

function sameLine(a: PdfRect, b: PdfRect): boolean {
  const shared = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  const gap = Math.max(a.x, b.x) - Math.min(a.x + a.width, b.x + b.width);
  return shared > Math.min(a.height, b.height) / 2 && gap < nearby;
}

function around(a: PdfRect, b: PdfRect): PdfRect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  };
}
