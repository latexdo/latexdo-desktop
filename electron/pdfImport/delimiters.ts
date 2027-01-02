/**
 * Tall brackets.
 *
 * TeX draws a bracket around several rows from an extension font: as one large
 * glyph, or for taller ones as a stack of pieces. Its height is what tells a matrix
 * from ordinary brackets, so it is measured here and a stack becomes one glyph.
 */

import { isExtensionFont } from "./fonts.js";
import type { FontDescriptor, Glyph } from "./model.js";

/** One part of a stacked bracket, with its origin at `y`. */
export interface DelimiterPiece {
  code: number;
  x: number;
  y: number;
  width: number;
  size: number;
  font: FontDescriptor;
  pageIndex: number;
}

/** The fonts of newtx and newpx, whose pieces have other sizes. */
export const timesExtension = /^(TX|PX|NEWTX|NEWPX)EX/;

/** How far a piece reaches above and below its origin, in ems, from the font metrics. */
function pieceExtent({ code, font }: DelimiterPiece): [number, number] {
  if (timesExtension.test(font.family)) {
    if (code === 0x30 || code === 0x31 || code === 0x3c || code === 0x3d) {
      return [0, 1.17];
    }
    if (code === 0x40 || code === 0x41) return [0, 1.24];
    if (code === 0x3e) return [0.3, 0];
    return [code >= 0xa9 && code <= 0xac ? 1.44 : 0.6, 0];
  }
  if (code >= 0x38 && code <= 0x3b) return [0, 0.9];
  if (code === 0x3e) return [0, 0.3];
  if (
    code === 0x36 ||
    code === 0x37 ||
    code === 0x3f ||
    code === 0x42 ||
    code === 0x43
  ) {
    return [0, 0.6];
  }
  return [0, 1.8];
}

/** The bracket a stack draws. Floors have only a bottom, ceilings only a top. */
function stackedDelimiter(codes: Set<number>): string | null {
  const has = (...wanted: number[]): boolean => wanted.some((code) => codes.has(code));
  if (has(0x30, 0x40, 0xa9, 0xab)) return "(";
  if (has(0x31, 0x41, 0xaa, 0xac)) return ")";
  if (has(0x38, 0x3a, 0x3c)) return "{";
  if (has(0x39, 0x3b, 0x3d)) return "}";
  if (has(0x32)) return has(0x34) ? "[" : "\u2308";
  if (has(0x33)) return has(0x35) ? "]" : "\u2309";
  if (has(0x34)) return "\u230a";
  return has(0x35) ? "\u230b" : null;
}

/** Splits parts drawn at one x position into the stacks that touch. */
function stacks<T extends { x: number; y: number; size: number }>(
  parts: T[],
  height: (part: T) => number,
): T[][] {
  const result: T[][] = [];
  for (const part of [...parts].sort((a, b) => a.y - b.y)) {
    const stack = result.find((items) => {
      const last = items[items.length - 1];
      return (
        Math.abs(last.x - part.x) < part.size * 0.12 &&
        part.y - (last.y + height(last)) < part.size * 0.25
      );
    });
    if (stack) stack.push(part);
    else result.push([part]);
  }
  return result;
}

/** Replaces the parts of each stacked bracket by one glyph with its full height. */
export function joinTallDelimiters(glyphs: Glyph[], pieces: DelimiterPiece[]): Glyph[] {
  const joined: Glyph[] = [];
  const add = (
    part: Omit<DelimiterPiece, "code" | "y">,
    text: string,
    top: number,
    bottom: number,
  ): void => {
    joined.push({
      text,
      x: part.x,
      // Centred on the maths axis, a quarter em above the baseline.
      y: (top + bottom) / 2 + part.size * 0.25,
      width: part.width,
      size: part.size,
      font: part.font,
      rise: 0,
      space: false,
      pageIndex: part.pageIndex,
      tall: bottom - top,
    });
  };

  const heightOf = (piece: DelimiterPiece): number =>
    pieceExtent(piece).reduce((sum, part) => sum + part, 0) * piece.size;
  const hanging = pieces.map((piece) => ({
    ...piece,
    y: piece.y - pieceExtent(piece)[0] * piece.size,
  }));
  for (const stack of stacks(hanging, heightOf)) {
    const text = stackedDelimiter(new Set(stack.map((piece) => piece.code)));
    const last = stack[stack.length - 1];
    if (text) add(stack[0], text, stack[0].y, last.y + heightOf(last));
  }

  // Vertical bars are the same short stroke, repeated.
  const strokes = glyphs.filter(
    (glyph) => /^[\u2223\u2225]$/.test(glyph.text) && isExtensionFont(glyph.font),
  );
  const replaced = new Set<Glyph>();
  for (const stack of stacks(strokes, (glyph) => glyph.size * 0.6)) {
    if (stack.length < 2) continue;
    stack.forEach((glyph) => replaced.add(glyph));
    const [first] = stack;
    const last = stack[stack.length - 1];
    // `y` of a stroke points at the baseline a quarter em below its own middle.
    const centre = (first.y + last.y) / 2 - first.size * 0.25;
    const half = (last.y - first.y + first.size * 0.6) / 2;
    add(first, first.text, centre - half, centre + half);
  }
  if (!joined.length) return glyphs;
  return [...glyphs.filter((glyph) => !replaced.has(glyph)), ...joined];
}
