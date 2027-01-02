import { describe, expect, it } from "vitest";
import { coloredIconUrl } from "../../app/appIcon";
import iconSource from "../../../build/icon.svg?raw";
import { contrast, customLook, hexOfHsv, hsvOf } from "./customColor";
import { colorThemeOptions } from "./settings";

const colors = [
  "#000000",
  "#ffffff",
  "#ffff00",
  "#0000ff",
  "#ff0000",
  "#00ff80",
  "#8b5cf6",
];

describe("a color of one's own", () => {
  it("stays readable in every theme, whatever the color", () => {
    for (const color of colors)
      for (const { id } of colorThemeOptions)
        for (const appearance of ["light", "dark"] as const) {
          const look = customLook(color, id, appearance);
          const where = `${color} ${id} ${appearance}`;
          expect(contrast(look.accent, look.page), where).toBeGreaterThanOrEqual(4.5);
          expect(contrast(look.fill, "#ffffff"), where).toBeGreaterThanOrEqual(4.5);
          expect(contrast(look.fill, look.page), where).toBeGreaterThanOrEqual(1.9);
          const ink = appearance === "light" ? "#1f2937" : "#d7dce5";
          expect(contrast(ink, look.page), where).toBeGreaterThanOrEqual(9);
        }
  });

  it("goes to the circle and back unchanged", () => {
    for (const color of [...colors, "#123456", "#fedcba"])
      expect(hexOfHsv(hsvOf(color))).toBe(color);
  });

  it("replaces every blue of the logo", () => {
    const blues = new Set(
      [...iconSource.matchAll(/#[0-9A-F]{6}/g)]
        .map(([color]) => color)
        // White, and the grey lines of text on the page.
        .filter((color) => !["#FFFFFF", "#C3CCE0", "#D5DCEB"].includes(color)),
    );
    expect(blues.size).toBe(9);
    const drawn = decodeURIComponent(coloredIconUrl("#c02040"));
    for (const blue of blues) expect(drawn).not.toContain(blue);
  });
});
