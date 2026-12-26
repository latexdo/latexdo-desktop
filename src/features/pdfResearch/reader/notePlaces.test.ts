import { describe, expect, it } from "vitest";
import { placeOnPage, placeText, type PlacedText } from "./notePlaces";

const piece = (
  text: string,
  left: number,
  right: number,
  base: number,
): PlacedText => ({
  text,
  left,
  right,
  base,
  height: 10,
});
const page = (pieces: PlacedText[]) => ({ width: 600, height: 800, pieces });
/** A selection around words that stand on this line. */
const on = (left: number, right: number, base: number) => [
  { x: left / 600, y: (base - 9) / 800, width: (right - left) / 600, height: 11 / 800 },
];
const words = "some words of a line that is as long as a column";

describe("where a note is", () => {
  const columns = page([
    piece("A Title over both columns", 150, 450, 60),
    ...[100, 112, 124, 136].flatMap((base) => [
      piece(base === 112 ? "2 Method" : words, 50, 280, base),
      ...(base === 124
        ? [piece("3", 320, 326, base), piece("Results", 340, 390, base)]
        : [piece(words, 320, 550, base)]),
    ]),
  ]);

  it("counts the lines of the column", () => {
    expect(placeOnPage(columns, on(60, 120, 124)).where).toBe("left column, line 3");
    expect(placeOnPage(columns, on(330, 400, 136)).where).toBe("right column, line 4");
    expect(placeOnPage(columns, on(200, 300, 60)).where).toBe("line 1");
  });

  it("knows which heading comes before it", () => {
    const place = placeOnPage(columns, on(60, 120, 124));
    expect(place.find("2 Method")).toBeLessThan(place.order);
    expect(place.find("Method")).toBeLessThan(place.order);
    expect(place.find("3 Results")).toBeGreaterThan(place.order);
    expect(place.find("4 Conclusion")).toBeNull();
  });

  it("does not take a formula in pieces for more lines", () => {
    const text = page([
      piece(words, 50, 550, 100),
      piece("where", 50, 80, 112),
      piece("x", 83, 88, 113.5),
      piece("is the time that each person slept in one night", 91, 550, 112),
      piece(words, 50, 550, 124),
    ]);
    expect(placeOnPage(text, on(60, 100, 124)).where).toBe("line 3");
  });

  it("uses the printed line numbers of a manuscript", () => {
    const text = page(
      [1, 2, 3, 4, 5, 6].flatMap((n) => [
        piece(String(411 + n), 20, 38, 100 + n * 12),
        piece(words, 50, 550, 100 + n * 12),
      ]),
    );
    expect(placeOnPage(text, on(60, 100, 136)).where).toBe("line 414");
  });

  it("does not take a column of a table for line numbers", () => {
    const text = page(
      [7, 3, 9, 1, 4, 4].flatMap((n, i) => [
        piece(String(n), 20, 26, 100 + i * 12),
        piece(words, 50, 550, 100 + i * 12),
      ]),
    );
    expect(placeOnPage(text, on(60, 100, 124)).where).toBe("line 3");
  });

  it("still has the page of a scan", () => {
    expect(placeOnPage(page([]), on(1, 2, 3)).where).toBe("");
    expect(placeText(4)).toBe("page 4");
    expect(placeText(4, { page: 4, where: "line 2", section: "" })).toBe(
      "page 4, line 2",
    );
  });
});
