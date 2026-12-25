import type { CSSProperties } from "react";
import type { AppSettings, ColorTheme } from "./settings";
import { colorThemeOptions } from "./settings";

/** The person's own colors: how many can be kept. */
export const customColorCount = 3;
/** What an empty place starts with, until the person moves the circle. */
export const startingColors = ["#8b5cf6", "#16a37b", "#e5673a"];

export const isHexColor = (value: unknown): value is string =>
  typeof value === "string" && /^#[0-9a-f]{6}$/.test(value);

type Rgb = [number, number, number];
export type Hsv = { hue: number; saturation: number; value: number };

const rgbOf = (hex: string): Rgb =>
  [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16)) as Rgb;

const hexOf = (rgb: number[]) =>
  `#${rgb.map((part) => Math.round(part).toString(16).padStart(2, "0")).join("")}`;

/** `amount` (0 to 1) of `other` in `color`. */
export function mixColors(color: string, other: string, amount: number): string {
  const to = rgbOf(other);
  return hexOf(rgbOf(color).map((part, i) => part + (to[i] - part) * amount));
}

function luminance(hex: string): number {
  const [red, green, blue] = rgbOf(hex).map((part) => {
    const share = part / 255;
    return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** The WCAG contrast of two colors, from 1 to 21. */
export function contrast(first: string, second: string): number {
  const [low, high] = [luminance(first), luminance(second)].sort((a, b) => a - b);
  return (high + 0.05) / (low + 0.05);
}

/** The color itself, or the nearest shade toward `towards` that is readable. */
function shadeFor(color: string, against: string, least: number, towards: string) {
  for (let step = 0; step <= 50; step += 1) {
    const shade = mixColors(color, towards, step / 50);
    if (contrast(shade, against) >= least) return shade;
  }
  return towards;
}

export interface CustomLook {
  /** For text and lines on the page. */
  accent: string;
  /** Behind white text. */
  fill: string;
  /** The page itself, with a breath of the color. */
  page: string;
  statusbar: string;
}

/** Any color, turned into shades that stay readable in this look. */
export function customLook(
  color: string,
  theme: ColorTheme,
  appearance: "light" | "dark",
): CustomLook {
  const base = colorThemeOptions.find((option) => option.id === theme)!;
  const page = mixColors(
    base.swatches[appearance][0],
    color,
    appearance === "light" ? 0.05 : 0.06,
  );
  const visible = appearance === "dark" ? shadeFor(color, page, 2, "#ffffff") : color;
  const fill = shadeFor(visible, "#ffffff", 4.6, "#000000");
  return {
    accent: shadeFor(color, page, 4.6, appearance === "light" ? "#000000" : "#ffffff"),
    fill,
    page,
    statusbar: mixColors(fill, "#000000", 0.2),
  };
}

/** The color in use, or null for LatexDo's own. */
export function chosenColor(
  settings: Pick<AppSettings, "customColors" | "colorSlot">,
): string | null {
  return settings.customColors[settings.colorSlot - 1] || null;
}

/** For the app's outermost element: every other color is derived from these. */
export function customColorStyle(look: CustomLook | null): CSSProperties | undefined {
  if (!look) return undefined;
  return {
    "--accent": look.accent,
    "--accent-fill": look.fill,
    "--editor-bg": look.page,
    "--theme-tint": look.page,
    "--selection-bg": `${look.accent}33`,
    "--selection-bg-inactive": `${look.accent}24`,
    "--bg-statusbar-author": look.statusbar,
  } as CSSProperties;
}

export function hsvOf(hex: string): Hsv {
  const [red, green, blue] = rgbOf(hex).map((part) => part / 255);
  const value = Math.max(red, green, blue);
  const range = value - Math.min(red, green, blue);
  let hue = 0;
  if (range) {
    if (value === red) hue = ((green - blue) / range) % 6;
    else if (value === green) hue = (blue - red) / range + 2;
    else hue = (red - green) / range + 4;
  }
  return {
    hue: (hue * 60 + 360) % 360,
    saturation: value ? range / value : 0,
    value,
  };
}

export function hexOfHsv({ hue, saturation, value }: Hsv): string {
  const channel = (offset: number) => {
    const at = (offset + hue / 60) % 6;
    return 255 * (value - value * saturation * Math.max(0, Math.min(at, 4 - at, 1)));
  };
  return hexOf([channel(5), channel(3), channel(1)]);
}
