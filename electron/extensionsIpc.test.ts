import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Handler = (event: unknown, ...args: unknown[]) => Promise<unknown>;
const fake = vi.hoisted(() => ({
  handlers: new Map<string, unknown>(),
  save: vi.fn(),
  sandbox: vi.fn(),
}));
vi.mock("electron", () => ({
  BrowserWindow: { fromWebContents: () => null },
  dialog: { showSaveDialog: fake.save },
}));
vi.mock("./trustedIpc.js", () => ({
  ipcMain: { handle: (name: string, run: unknown) => fake.handlers.set(name, run) },
}));
vi.mock("./extensionSandbox.js", () => ({ runInSandbox: fake.sandbox }));

import { registerExtensionsIpc } from "./extensionsIpc.js";

const code = "export default () => ({ summary: 'ok' });";
const sender = {};
const call = (name: string, ...args: unknown[]) =>
  (fake.handlers.get(name) as Handler)({ sender }, ...args);

let root: string;
beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "latexdo-extensions-ipc-"));
  await writeFile(path.join(root, "main.tex"), "old");
  vi.resetAllMocks();
  registerExtensionsIpc({
    copyPath: () => path.join(root, ".kept.json"),
    fetchCatalog: async () => ({
      version: 1,
      extensions: [
        {
          id: "my-tool",
          name: "My Tool",
          description: "Does one thing.",
          author: "ada",
          iconSvg: "<path/>",
          sha256: createHash("sha256").update(code).digest("hex"),
          code,
        },
      ],
    }),
    projectRoot: () => root,
    resolvePath: async (folder, name) => path.join(folder, name),
    write: (place, text) => writeFile(place, text),
  });
  await call("extensions:get-catalog");
});
afterEach(() => rm(root, { recursive: true, force: true }));

describe("requests to extensions", () => {
  it("runs the code of the catalog, and writes only when asked", async () => {
    fake.sandbox.mockResolvedValue({
      summary: "Done",
      edits: { "main.tex": "new" },
      download: { name: "a.txt", files: { "a.txt": "saved" } },
    });
    const run = await call("extensions:run", "p", "my-tool", "main.tex", {
      on: true,
      odd: { code: "x" },
    });
    expect(run).toMatchObject({ summary: "Done", canApply: true, saveName: "a.txt" });
    expect(fake.sandbox).toHaveBeenCalledWith(code, expect.anything(), { on: true });
    expect(await readFile(path.join(root, "main.tex"), "utf8")).toBe("old");

    fake.save.mockResolvedValueOnce({ canceled: true });
    expect(await call("extensions:save", "p")).toBeNull();
    const target = path.join(root, "saved.txt");
    fake.save.mockResolvedValueOnce({ canceled: false, filePath: target });
    expect(await call("extensions:save", "p")).toBe(target);
    expect(await readFile(target, "utf8")).toBe("saved");

    expect(await call("extensions:apply", "p")).toEqual(["main.tex"]);
    expect(await readFile(path.join(root, "main.tex"), "utf8")).toBe("new");
    await expect(call("extensions:apply", "p")).rejects.toThrow("Run it again");
  });

  it("does not write over what was typed since, or into another paper", async () => {
    fake.sandbox.mockResolvedValue({ summary: "Done", edits: { "main.tex": "new" } });
    await call("extensions:run", "p", "my-tool", "main.tex", {});
    await expect(call("extensions:apply", "other")).rejects.toThrow("Run it again");
    await writeFile(path.join(root, "main.tex"), "typed since");
    await expect(call("extensions:apply", "p")).rejects.toThrow("has changed since");
    expect(await readFile(path.join(root, "main.tex"), "utf8")).toBe("typed since");
  });

  it("lists the files and refuses what it does not know", async () => {
    expect(await call("extensions:files", "p", "main.tex")).toEqual(["main.tex"]);
    await expect(call("extensions:run", "p", "gone", "main.tex", {})).rejects.toThrow(
      "no longer available",
    );
    await expect(call("extensions:run", 4, "my-tool", "main.tex", {})).rejects.toThrow(
      "Invalid request",
    );
  });
});
