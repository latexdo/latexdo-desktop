import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AddOutcome, ImportResult, LibrarySnapshot } from "./types.js";

const handlers = vi.hoisted(
  () => new Map<string, (event: unknown, ...args: unknown[]) => Promise<unknown>>(),
);
vi.mock("../trustedIpc.js", () => ({
  ipcMain: {
    handle: (channel: string, handler: never) => handlers.set(channel, handler),
  },
}));
import { registerLibraryIpc } from "./ipc.js";

let root: string;
let directory: string;
let requests: Array<{ url: string; agent: string | null }>;
const chooseFiles = vi.fn();
const openExternal = vi.fn();
const openPath = vi.fn();
const onChange = vi.fn();

const call = <T>(channel: string, ...args: unknown[]) =>
  handlers.get(channel)!({}, ...args) as Promise<T>;
const snapshot = () => call<LibrarySnapshot>("library:snapshot");

function register() {
  handlers.clear();
  registerLibraryIpc({
    directory,
    appVersion: "1.2.3",
    documentsPath: () => root,
    chooseFiles,
    chooseSaveFile: vi.fn().mockResolvedValue(null),
    openExternal,
    openPath,
    showInFolder: vi.fn(),
    onChange,
    fetch: (async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      requests.push({ url, agent: new Headers(init?.headers).get("user-agent") });
      return url.startsWith("https://api.crossref.org/")
        ? Response.json({
            message: {
              DOI: "10.1234/example",
              type: "journal-article",
              title: ["A study of citations"],
              author: [{ family: "Doe", given: "Ada" }],
              issued: { "date-parts": [[2020]] },
            },
          })
        : new Response("", { status: 404 });
    }) as typeof fetch,
  });
}

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "library-ipc-"));
  directory = path.join(root, "library");
  requests = [];
  vi.clearAllMocks();
  openPath.mockResolvedValue("");
  register();
});
afterEach(() => rm(root, { recursive: true, force: true }));

describe("reference library IPC", () => {
  it("adds a pasted DOI, keeps it on disk and finds it again", async () => {
    const added = await call<AddOutcome[]>("library:add", "10.1234/example", null);
    expect(added[0]).toMatchObject({ status: "added", title: "A study of citations" });
    expect(onChange).toHaveBeenCalled();
    const again = await call<AddOutcome[]>(
      "library:add",
      "https://doi.org/10.1234/example",
      null,
    );
    expect(again[0]).toMatchObject({ status: "duplicate", itemId: added[0].itemId });

    register();
    expect((await snapshot()).items.map((item) => item.citationKey)).toEqual([
      "doe2020",
    ]);
  });

  it("sends no contact address unless one is set", async () => {
    await call("library:add", "10.1234/example", null);
    expect(requests.length).toBeGreaterThan(0);
    for (const { url, agent } of requests) {
      expect(decodeURIComponent(url)).not.toMatch(/mailto|@/);
      expect(agent).toBe("LatexDo/1.2.3 (+https://latexdo.org)");
    }
  });

  it("answers before the PDF search, whose link follows", async () => {
    const [outcome] = await call<AddOutcome[]>("library:add", "10.1234/example", null);
    expect(outcome).toMatchObject({ status: "added", pdf: false });
  });

  it.each([
    ["library:add", [42, null]],
    ["library:add", ["10.1234/example", "../x"]],
    ["library:update", ["ABCD2345", { title: 1 }]],
    ["library:update", ["ABCD2345", { creators: [{ role: "boss" }] }]],
    ["library:pdf-attach", ["ABCD2345", "stored", ["relative.pdf"]]],
    ["library:pdf-attach", ["ABCD2345", "link", null]],
    ["library:export-text", [null, "toString"]],
    ["library:trash", ["ABCD2345"]],
  ])("rejects bad input on %s", async (channel, args) => {
    await expect(call(channel, ...args)).rejects.toThrow("Invalid IPC input");
  });

  it("opens links in the browser and refuses files that are not documents", async () => {
    const item = await call<string>("library:create", null);
    await call("library:pdf-link", item, "https://example.org/paper.pdf");
    const [{ attachments }] = (await snapshot()).items;
    await call("library:pdf-open", item, attachments[0].id);
    expect(openExternal).toHaveBeenCalledWith("https://example.org/paper.pdf");
    await expect(call("library:pdf-link", item, "file:///etc/passwd")).rejects.toThrow(
      "not a web address",
    );
    const script = path.join(root, "run.sh");
    await writeFile(script, "echo");
    await expect(call("library:pdf-attach", item, "stored", [script])).rejects.toThrow(
      "not a document",
    );
  });

  it("never replaces a library it could not read", async () => {
    await mkdir(directory, { recursive: true });
    const file = path.join(directory, "library.json");
    const newer = JSON.stringify({ schemaVersion: 99, items: [{ title: "Kept" }] });
    await writeFile(file, newer);
    await expect(call("library:create", null)).rejects.toThrow("newer LatexDo");
    expect(await readFile(file, "utf8")).toBe(newer);
    // Repaired (or LatexDo updated): the next request reads it.
    await writeFile(
      file,
      JSON.stringify({ schemaVersion: 1, items: [{ title: "Kept" }] }),
    );
    expect((await snapshot()).items[0].title).toBe("Kept");

    await rm(file);
    await mkdir(file);
    register();
    await expect(call("library:create", null)).rejects.toThrow("EISDIR");
  });

  it("imports the LatexDo Library app's file, with links but not its stored copies", async () => {
    const file = path.join(root, "library.json");
    const attachment = { kind: "stored", path: "ABCD2345/a.pdf", title: "PDF" };
    await writeFile(
      file,
      JSON.stringify({
        schemaVersion: 1,
        items: [
          {
            title: "Paper with a kept copy",
            citationKey: "mine2020",
            tags: ["thesis"],
            attachments: [
              { ...attachment, url: "https://example.org/a.pdf" },
              attachment,
            ],
          },
          { title: "In the trash", deleted: true },
        ],
      }),
    );
    chooseFiles.mockResolvedValue([file]);
    expect(await call<ImportResult>("library:import-file", null)).toEqual({
      added: 1,
      duplicates: 0,
      failed: 0,
    });
    const [item] = (await snapshot()).items;
    expect(item).toMatchObject({ citationKey: "mine2020", tags: ["thesis"] });
    expect(item.attachments).toHaveLength(1);
    expect(item.attachments[0]).toMatchObject({
      kind: "link",
      url: "https://example.org/a.pdf",
    });
  });

  it("imports a large .bib quickly, once, and files known papers in the collection", async () => {
    const bib = Array.from(
      { length: 3000 },
      (_, index) =>
        `@article{k${index}, title={A long enough title number ${index}}, year={2020}, doi={10.1234/${index}}}`,
    ).join("\n");
    expect(await call<ImportResult>("library:import-text", bib, null)).toEqual({
      added: 3000,
      duplicates: 0,
      failed: 0,
    });
    expect(onChange).toHaveBeenCalledTimes(1);
    const collection = await call<{ id: string }>(
      "library:collection-create",
      "Thesis",
      null,
    );
    expect(
      await call<ImportResult>("library:import-text", bib, collection.id),
    ).toMatchObject({ added: 0, duplicates: 3000 });
    expect(
      (await snapshot()).items.every((item) => item.collections[0] === collection.id),
    ).toBe(true);
  });
});
