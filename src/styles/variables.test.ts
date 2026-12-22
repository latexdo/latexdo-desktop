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
});
