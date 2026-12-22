import { afterEach, describe, expect, it } from "vitest";
import {
  projectDataFolder,
  projectDataPath,
  rememberResearchSpace,
  reviewPathsForDisk,
  reviewPathsFromDisk,
} from "./projectDataPath";

const folder = (name: string, kind: "paper" | "shared") => ({
  name,
  kind,
  path: `/${name}`,
});
const space = (...folders: ReturnType<typeof folder>[]) => ({
  schemaVersion: 1 as const,
  name: "S",
  filePath: "/s",
  folders,
});
afterEach(() => rememberResearchSpace("p", null));

describe("where LatexDo keeps a project's own files", () => {
  it("uses the project itself unless it is a Research Space", () => {
    expect(projectDataPath("p", "/.latexdo\\a.json")).toBe(".latexdo/a.json");
    rememberResearchSpace(
      "p",
      space(folder("Code", "shared"), folder("Paper", "paper")),
    );
    expect(projectDataPath("p", ".latexdo/a.json")).toBe("Paper/.latexdo/a.json");
    expect(projectDataPath("p", ".latexdo/a.json", "Code/x.tex")).toBe(
      "Code/.latexdo/a.json",
    );
    rememberResearchSpace("p", space(folder("Code", "shared")));
    expect(projectDataFolder("p")).toBe("Code");
    rememberResearchSpace("p", undefined);
    expect(projectDataFolder("p")).toBe("");
  });

  it("translates review paths both ways and leaves the rest alone", () => {
    const data = {
      deletedChatIds: ["x"],
      items: [
        { id: "1", filePath: "Paper/a/b.tex" },
        { id: "2", filePath: "Code/c.tex" },
        { id: "3" },
      ],
    } as never as Parameters<typeof reviewPathsForDisk>[1];
    const saved = reviewPathsForDisk("Paper", data);
    expect(saved.items!.map((item) => item.filePath)).toEqual([
      "a/b.tex",
      "../Code/c.tex",
      undefined,
    ]);
    expect(saved).not.toHaveProperty("chats");
    expect(reviewPathsFromDisk("Paper", saved)).toEqual(data);
    expect(reviewPathsForDisk("", data)).toBe(data);
    expect(reviewPathsFromDisk("", data)).toBe(data);
    // Broken files are reported by the loader, not here.
    expect(reviewPathsFromDisk("Paper", { chats: {} } as never)).toEqual({ chats: {} });
  });
});
