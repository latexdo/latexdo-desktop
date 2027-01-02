import { expect, it } from "vitest";
import { markedLines } from "./markedLines";

const box = (x: number, y: number, width: number, height = 0.02) => ({
  x,
  y,
  width,
  height,
});

it("draws a line once, however many pieces it was selected in", () => {
  const lines = markedLines([
    box(0.1, 0.1, 0.4),
    box(0.1, 0.1, 0.4),
    box(0.6, 0.1, 0.2),
    // The piece between them comes last, and a small raised one stays with it.
    box(0.5, 0.1, 0.1),
    box(0.8, 0.098, 0.01, 0.01),
  ]);
  expect(lines).toHaveLength(1);
  expect(lines[0].x).toBeCloseTo(0.1);
  expect(lines[0].width).toBeCloseTo(0.71);
});

it("keeps lines and columns apart, and lets close lines meet", () => {
  const lines = markedLines([
    box(0.1, 0.118, 0.3),
    box(0.1, 0.1, 0.3),
    box(0.55, 0.1, 0.3),
  ]);
  expect(lines).toHaveLength(3);
  const [first, second] = lines.filter(({ x }) => x < 0.5);
  expect(first.y + first.height).toBeCloseTo(second.y);
});
