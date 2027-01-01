import type { DrawShape } from "../../tikzGenerator";

const byPoints = ({ kind }: DrawShape) =>
  kind === "line" || kind === "arrow" || kind === "freehand";

export const moved = (shape: DrawShape, dx: number, dy: number): DrawShape =>
  byPoints(shape)
    ? { ...shape, points: shape.points.map(([x, y]) => [x + dx, y + dy]) }
    : { ...shape, x: shape.x + dx, y: shape.y + dy };

/** Pulls at the lower right corner, or at the end of a line. */
export const resized = (shape: DrawShape, dx: number, dy: number): DrawShape =>
  shape.kind === "text" || shape.kind === "freehand"
    ? shape
    : byPoints(shape)
      ? {
          ...shape,
          points: shape.points.map(([x, y], index) =>
            index === shape.points.length - 1 ? [x + dx, y + dy] : [x, y],
          ),
        }
      : { ...shape, w: Math.max(20, shape.w + dx), h: Math.max(20, shape.h + dy) };

const names: Partial<Record<DrawShape["kind"], string>> = {
  rect: "rectangle",
  freehand: "freehand line",
};
const cm = (value: number) => `${Math.round(value / 5) / 10}`;

/** A shape in words, for who cannot see where it is. */
export function inWords(shape: DrawShape): string {
  const name = names[shape.kind] ?? shape.kind;
  if (byPoints(shape) && shape.points.length) {
    const [x1, y1] = shape.points[0]!;
    const [x2, y2] = shape.points.at(-1)!;
    return `${name} from ${cm(x1)}, ${cm(y1)} to ${cm(x2)}, ${cm(y2)} centimeters`;
  }
  const what = shape.label ? `${name} “${shape.label}”` : name;
  const size = shape.kind === "text" ? "" : `, ${cm(shape.w)} by ${cm(shape.h)}`;
  return `${what} at ${cm(shape.x)}, ${cm(shape.y)}${size} centimeters`;
}
