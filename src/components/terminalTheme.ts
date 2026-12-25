import type { ITheme } from "@xterm/xterm";

/** The 16 colours programs print with, readable on a dark and on a light panel. */
const darkColors: ITheme = {
  black: "#1f2430",
  red: "#ff6b7a",
  green: "#7ee787",
  yellow: "#f4c95d",
  blue: "#79a8ff",
  magenta: "#c792ea",
  cyan: "#6bdfff",
  white: "#d6deeb",
  brightBlack: "#7d8898",
  brightRed: "#ff8b98",
  brightGreen: "#9ef0a8",
  brightYellow: "#ffe08a",
  brightBlue: "#9ec1ff",
  brightMagenta: "#d7a7ff",
  brightCyan: "#9df0ff",
  brightWhite: "#ffffff",
};

const lightColors: ITheme = {
  black: "#1f2937",
  red: "#b42318",
  green: "#177245",
  yellow: "#8a5a00",
  blue: "#2458c8",
  magenta: "#8a3ab0",
  cyan: "#0b6e83",
  white: "#5b6472",
  brightBlack: "#667085",
  brightRed: "#c4320a",
  brightGreen: "#1a7f4b",
  brightYellow: "#946200",
  brightBlue: "#2f6fdb",
  brightMagenta: "#9b45c4",
  brightCyan: "#0e7c93",
  brightWhite: "#374151",
};

const hex = (value: number) =>
  Math.round(Math.min(255, Math.max(0, value)))
    .toString(16)
    .padStart(2, "0");

/** A computed CSS colour, "rgb(…)" or "color(srgb …)", as #rrggbb or #rrggbbaa. */
export function cssColorToHex(color: string): string | undefined {
  const match = /^(rgba?|color)\((srgb )?([^)]*)\)$/.exec(color.trim());
  if (!match || (match[1] === "color") !== Boolean(match[2])) return undefined;
  const parts = match[3].split(/[\s,/]+/).filter(Boolean);
  const numbers = parts.map(Number);
  if (numbers.length < 3 || numbers.some(Number.isNaN)) return undefined;
  const scale = match[2] ? 255 : 1;
  const alpha = numbers[3] ?? 1;
  const rgb = numbers.slice(0, 3).map((part) => hex(part * scale));
  return `#${rgb.join("")}${alpha < 1 ? hex(alpha * 255) : ""}`;
}

function isLight(color: string): boolean {
  const [red, green, blue] = [1, 3, 5].map((at) =>
    Number.parseInt(color.slice(at, at + 2), 16),
  );
  return 0.299 * red + 0.587 * green + 0.114 * blue > 140;
}

/** The terminal's colours, taken from the app theme around `element`. */
export function readTerminalTheme(element: HTMLElement): ITheme {
  const probe = document.createElement("span");
  element.append(probe);
  const read = (token: string, fallback: string) => {
    probe.style.color = `var(${token})`;
    return cssColorToHex(getComputedStyle(probe).color) ?? fallback;
  };
  const background = read("--bg-panel", "#15181e");
  const light = isLight(background);
  const theme: ITheme = {
    ...(light ? lightColors : darkColors),
    background,
    foreground: read("--text-primary", light ? "#1f2937" : "#e0e4eb"),
    cursor: read("--accent", light ? "#2f6fdb" : "#729bf0"),
    cursorAccent: background,
    selectionBackground: read("--selection-bg", light ? "#dce8fb" : "#2f4f76"),
    scrollbarSliderBackground: read("--bg-scrollbar", light ? "#c5cfdc" : "#3a3f49"),
    scrollbarSliderHoverBackground: read(
      "--bg-scrollbar-hover",
      light ? "#9faebe" : "#4a505b",
    ),
    scrollbarSliderActiveBackground: read(
      "--bg-scrollbar-hover",
      light ? "#9faebe" : "#4a505b",
    ),
  };
  probe.remove();
  return theme;
}

/** Calls back when the person, or the system, changes the app's theme. */
export function watchTerminalTheme(
  element: HTMLElement,
  onChange: () => void,
): () => void {
  const shell = element.closest(".app-shell");
  if (!shell) return () => undefined;
  const observer = new MutationObserver(onChange);
  observer.observe(shell, {
    attributes: true,
    attributeFilter: [
      "data-theme",
      "data-appearance",
      "data-resolved-appearance",
      "style",
    ],
  });
  return () => observer.disconnect();
}
