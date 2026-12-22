import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const sources = readdirSync("src", { recursive: true, encoding: "utf8" })
  .filter((file) => /\.(?:css|tsx?)$/.test(file) && !/\.test\./.test(file))
  .map((file) => ({ file, text: readFileSync(path.join("src", file), "utf8") }));

describe("style variables", () => {
  // A misspelt variable fails silently: no background, no hover, no red.
  it("are all defined, or used with a fallback", () => {
    const defined = new Set(
      sources.flatMap(({ text }) => [
        ...[...text.matchAll(/(?:^|[\s;{"'[`])(--[\w-]+)["'`]?\]?\s*:/g)].map(
          (m) => m[1],
        ),
        ...[...text.matchAll(/setProperty\(\s*["'`](--[\w-]+)/g)].map((m) => m[1]),
      ]),
    );
    const undefinedUses = sources.flatMap(({ file, text }) =>
      [...text.matchAll(/var\(\s*(--[\w-]+)\s*\)/g)]
        .filter((m) => !defined.has(m[1]))
        .map((m) => `${file}: ${m[1]}`),
    );
    expect(undefinedUses).toEqual([]);
  });

  it("give every sidebar view the same width", () => {
    const widths = sources
      .filter(({ file }) => file.endsWith(".css"))
      .flatMap(({ text }) => [...text.matchAll(/([^{}]*)\{([^{}]*)\}/g)])
      // The expanded AI chat fills the window instead.
      .filter(([, selector]) => !selector.includes("ai-sidebar-expanded"))
      .filter(([, selector]) =>
        selector
          .replace(/\/\*[\s\S]*?\*\//g, "")
          .split(",")
          .some((part) => /^\.sidebar(?:[.[:]\S*)?$/.test(part.trim())),
      )
      .flatMap(
        ([, , body]) => body.match(/(?<![\w-])(?:width|flex(?:-basis)?):[^;]+/g) ?? [],
      );
    expect(widths).toEqual([
      "width: var(--sidebar-width)",
      "flex: 0 0 var(--sidebar-width)",
    ]);
  });
});
