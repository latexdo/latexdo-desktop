import { afterEach, describe, expect, it, vi } from "vitest";
import { cssColorToHex, readTerminalTheme, watchTerminalTheme } from "./terminalTheme";

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

/** The browser's resolved colour of each token; jsdom does not resolve them. */
function withTokens(tokens: Record<string, string>) {
  const original = window.getComputedStyle.bind(window);
  vi.spyOn(window, "getComputedStyle").mockImplementation((element) => {
    const token = /var\((--[\w-]+)\)/.exec((element as HTMLElement).style.color)?.[1];
    return token
      ? ({ color: tokens[token] ?? "" } as CSSStyleDeclaration)
      : original(element);
  });
}

function contrast(a: string, b: string) {
  const luminance = (color: string) => {
    const [red, green, blue] = [1, 3, 5].map((at) => {
      const part = Number.parseInt(color.slice(at, at + 2), 16) / 255;
      return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

describe("cssColorToHex", () => {
  it.each([
    ["rgb(21, 24, 30)", "#15181e"],
    ["rgba(66, 109, 155, 0.32)", "#426d9b52"],
    ["rgb(66 109 155 / 1)", "#426d9b"],
    ["color(srgb 0.0823529 0.0941176 0.117647)", "#15181e"],
    ["color(srgb 1.2 -0.1 0.5 / 0.5)", "#ff008080"],
    ["", undefined],
    ["rgb(1, 2)", undefined],
    ["rgb(a, b, c)", undefined],
    ["color(display-p3 1 1 1)", undefined],
  ])("reads %j", (color, expected) => {
    expect(cssColorToHex(color)).toBe(expected);
  });
});

describe("readTerminalTheme", () => {
  it.each([
    ["dark", "rgb(21, 24, 30)", "#15181e", "#e0e4eb"],
    ["light", "rgb(250, 245, 236)", "#faf5ec", "#1f2937"],
  ])("takes the %s panel and keeps every colour readable", (_name, css, hex, text) => {
    withTokens({ "--bg-panel": css });
    const element = document.createElement("div");
    document.body.append(element);
    const theme = readTerminalTheme(element);
    expect(theme).toMatchObject({
      background: hex,
      cursorAccent: hex,
      foreground: text,
    });
    for (const name of ["red", "green", "yellow", "blue", "magenta", "cyan"] as const) {
      expect(contrast(theme[name]!, hex), name).toBeGreaterThan(4.4);
    }
    expect(element.childElementCount).toBe(0);
  });

  it("uses the theme's own accent and selection", () => {
    withTokens({ "--accent": "rgb(160, 106, 38)", "--selection-bg": "rgb(1, 2, 3)" });
    const element = document.createElement("div");
    expect(readTerminalTheme(element)).toMatchObject({
      cursor: "#a06a26",
      selectionBackground: "#010203",
    });
  });
});

describe("watchTerminalTheme", () => {
  it("reports theme changes until stopped, and nothing outside the app", async () => {
    document.body.innerHTML = '<div class="app-shell"><p></p></div><i></i>';
    const shell = document.querySelector(".app-shell")!;
    const onChange = vi.fn();
    const stop = watchTerminalTheme(document.querySelector("p")!, onChange);
    shell.setAttribute("title", "ignored");
    await Promise.resolve();
    expect(onChange).not.toHaveBeenCalled();
    shell.setAttribute("data-resolved-appearance", "light");
    await Promise.resolve();
    expect(onChange).toHaveBeenCalledTimes(1);
    stop();
    shell.setAttribute("data-theme", "forest");
    await Promise.resolve();
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(() =>
      watchTerminalTheme(document.querySelector("i")!, onChange)(),
    ).not.toThrow();
  });
});
