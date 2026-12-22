import { beforeEach, expect, it, vi } from "vitest";
import {
  FileChangedError,
  applyChange,
  registerLiveDocument,
  releaseLiveDocument,
  replaceChangedFile,
  saveOpenDocument,
  setOpenTabs,
  setSharedProject,
  writeProjectFile,
} from "./liveDocuments";

const api = {
  writeFile: vi.fn(async (..._args: string[]) => {}),
  readFile: vi.fn(async () => ""),
};
const live = {
  projectId: "p",
  relativePath: "main.tex",
  replaceText: vi.fn(),
  flush: vi.fn(async () => {}),
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("latexdo", api);
  window.latexdo = api as never;
  setSharedProject("");
  setSharedProject("p");
});

it("never writes a whole snapshot over a live file", async () => {
  registerLiveDocument(live);
  await saveOpenDocument("p", {
    relativePath: "main.tex",
    content: "mine",
    savedContent: "",
  });
  expect(live.flush).toHaveBeenCalledOnce();
  expect(live.replaceText).not.toHaveBeenCalled();
  await writeProjectFile("p", "./main.tex", "by a tool");
  expect(live.replaceText).toHaveBeenCalledWith("by a tool");
  expect(api.writeFile).not.toHaveBeenCalled();
  await writeProjectFile("p", "other.tex", "x");
  await writeProjectFile("q", "main.tex", "y");
  expect(api.writeFile).toHaveBeenCalledTimes(2);
  releaseLiveDocument(live, "", true);
});

it("keeps a co-author's edits when a tab that was left is saved", async () => {
  registerLiveDocument(live);
  releaseLiveDocument(live, "One. Two.", true);
  const save = (content: string) =>
    saveOpenDocument("p", { relativePath: "main.tex", content, savedContent: "" });
  await save("One. Two.");
  expect(api.writeFile).not.toHaveBeenCalled();
  api.readFile.mockResolvedValue("Zero. One. Two.");
  await save("One. Two. Three.");
  expect(api.writeFile).toHaveBeenCalledWith("p", "main.tex", "Zero. One. Two. Three.");
  api.readFile.mockResolvedValue("Rewritten");
  await expect(save("One.")).rejects.toThrow("Someone else changed");
  registerLiveDocument(live);
  releaseLiveDocument(live, "Unsent", false);
  await expect(save("Unsent")).rejects.toThrow("while connected");
});

it("makes one change in a text that moved on, or refuses", () => {
  expect(applyChange("a b c", "a X c", "a b c")).toBe("a X c");
  expect(applyChange("a b c", "a X c", "0 a b c 9")).toBe("0 a X c 9");
  expect(applyChange("a b c", "a X c", "a b c a b c")).toBeNull();
  expect(applyChange("a b c", "a X c", "none")).toBeNull();
});

it("never undoes another program's change to an open file", async () => {
  setSharedProject("");
  const tab = { relativePath: "a.tex", content: "mine", savedContent: "old" };
  api.readFile.mockResolvedValue("old");
  await saveOpenDocument("p", tab);
  expect(api.writeFile).toHaveBeenCalledTimes(1);
  // LatexDo's own last write is not someone else's change.
  api.readFile.mockResolvedValue("mine");
  await saveOpenDocument("p", { ...tab, content: "mine, longer" });
  expect(api.writeFile).toHaveBeenCalledTimes(2);

  api.readFile.mockResolvedValue("theirs");
  await expect(saveOpenDocument("p", tab)).rejects.toBeInstanceOf(FileChangedError);
  // Builds, AI edits and citation tools write through here.
  setOpenTabs(() => ({ projectId: "p", documents: [tab as never] }));
  await expect(writeProjectFile("p", "./a.tex", "tool")).rejects.toThrow(
    "changed by another program",
  );
  expect(api.writeFile).toHaveBeenCalledTimes(2);
  await writeProjectFile("p", "closed.tex", "tool");
  expect(api.writeFile).toHaveBeenCalledTimes(3);

  const backup = await replaceChangedFile("p", tab, "theirs");
  expect(api.writeFile.mock.calls.slice(3)).toEqual([
    ["p", backup, "theirs"],
    ["p", "a.tex", "mine"],
  ]);
  api.readFile.mockResolvedValue("theirs again");
  await expect(replaceChangedFile("p", tab, "theirs")).rejects.toThrow("changed by");

  api.readFile.mockRejectedValue(new Error("deleted"));
  await saveOpenDocument("p", tab);
  expect(api.writeFile).toHaveBeenLastCalledWith("p", "a.tex", "mine");
  setOpenTabs(() => ({ projectId: "", documents: [] }));
});
