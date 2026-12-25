import { describe, expect, it, vi } from "vitest";
import * as monaco from "monaco-editor";
import { ClosedChapters } from "./closedChapters";
import { insideNonProse, ProjectProse } from "./projectProse";

describe("ProjectProse", () => {
  it("describes the place of the cursor and learns from the other files", () => {
    const prose = new ProjectProse();
    prose.setOtherTexts(() => ["A quokka jumps. A quokka jumps. A quokka jumps."]);
    const model = monaco.editor.createModel("It ends. A quo", "latex");
    const place = prose.at(model, new monaco.Position(1, 15));
    expect(place).toMatchObject({ typed: "quo", before: ["It", "ends", ".", "A"] });
    expect(place.model.complete(place.before, "quo").words[0].word).toBe("quokka");
    expect(prose.at(model, new monaco.Position(1, 15))).toBe(place);
    expect(prose.at(model, new monaco.Position(1, 10)).startsSentence).toBe(true);
    expect(prose.at(model, new monaco.Position(1, 12)).startsSentence).toBe(false);
    model.dispose();
  });

  it("does not take the half-typed word for an example", () => {
    const prose = new ProjectProse();
    const model = monaco.editor.createModel("a zyx", "latex");
    const { model: words } = prose.at(model, new monaco.Position(1, 4));
    expect(words.complete(["a"], "z").words.map(({ word }) => word)).not.toContain(
      "zyx",
    );
    model.dispose();
  });
});

describe("insideNonProse", () => {
  it.each([
    ["\\documentclass{article}\n", "\\begin{document}\nHi", true],
    ["\\begin{align}\n x ", "\\end{align}", true],
    ["\\begin{align} x \\end{align} We ", "", false],
    ["\\[ x ", "", true],
    ["$$ x ", "", true],
    ["It costs \\$5 and ", "", false],
    ["a $x$ and ", "", false],
    ["$ left open\n\nA new paragraph ", "", false],
    ["\\begin{itemize} \\item We ", "\\end{itemize}", false],
    ["% \\begin{verbatim}\nWe ", "", false],
  ])("%j", (before, after, expected) =>
    expect(insideNonProse(before, after)).toBe(expected),
  );
});

describe("ClosedChapters", () => {
  const files = [
    { path: "/p/a.tex", relativePath: "a.tex" },
    { path: "/p/b.tex", relativePath: "b.tex" },
    { path: "/p/gone.tex", relativePath: "gone.tex" },
  ];
  it("reads files in the background, once per listing, and leaves out open ones", async () => {
    const read = vi.fn(async (path: string) => {
      if (path === "gone.tex") throw new Error("gone");
      return `text of ${path}`;
    });
    const chapters = new ClosedChapters(read);
    const listing = {};
    const get = (open: string[] = [], of: object = listing) =>
      chapters.get(of, () => files, new Set(open)).filter(Boolean);
    expect(get()).toEqual([]);
    await vi.waitFor(() => expect(get()).toEqual(["text of a.tex", "text of b.tex"]));
    expect(get(["/p/a.tex"])).toEqual(["text of b.tex"]);
    expect(read).toHaveBeenCalledTimes(3);
  });

  it("drops what it was reading when the project changes, and stops at a limit", async () => {
    const big = "x".repeat(2_000_000);
    const chapters = new ClosedChapters(async () => big);
    chapters.get("one", () => files, new Set());
    chapters.get("two", () => files, new Set());
    await vi.waitFor(() =>
      expect(chapters.get("two", () => files, new Set())).toHaveLength(1),
    );
  });
});
