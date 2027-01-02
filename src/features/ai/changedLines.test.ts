import { describe, expect, it } from "vitest";
import { changedLines } from "./changedLines";

describe("the lines an edit changes", () => {
  const paper = (end: string) => `${"line\n".repeat(300)}${end}\n\\end{document}\n`;

  it.each([
    ["a sentence far down", paper("Old."), paper("New."), "Old.", "New.", 301],
    ["an added line", "a\nc", "a\nb\nc", "", "b", 2],
    ["a removed line", "a\nb\nc", "a\nc", "b", "", 2],
    ["a repeated line", "a\na", "a\na\na", "", "a", 3],
    ["a new file", "", "a\nb", "", "a\nb", 1],
    ["only the line endings", "a\r\nb", "a\nb", "", "", 3],
  ])("finds %s", (_name, before, after, was, is, line) => {
    expect(changedLines(before, after)).toEqual({ before: was, after: is, line });
  });
});
