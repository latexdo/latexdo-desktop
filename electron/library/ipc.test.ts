import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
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
const chooseSaveFile = vi.fn();
const showInFolder = vi.fn();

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
    chooseSaveFile,
    openExternal,
    openPath,
    showInFolder,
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
  chooseSaveFile.mockResolvedValue(null);
  register();
});
afterEach(() => rm(root, { recursive: true, force: true }));

describe("reference library IPC", () => {
  it("lists a source and saves from it, checking what the window sends", async () => {
    await expect(call("library:source-list", "x", "dblp")).rejects.toThrow(
      "Invalid IPC",
    );
    await expect(call("library:authors-find", 5)).rejects.toThrow("Invalid IPC");
    await expect(call("library:authors-find", "a".repeat(201))).rejects.toThrow(
      "Invalid IPC",
    );
    await expect(call("library:source-list", 5, "link")).rejects.toThrow("Invalid IPC");
    await expect(call("library:source-add", "AAAA2222", [-1], null)).rejects.toThrow(
      "Invalid IPC",
    );
    await expect(call("library:source-add", "AAAA2222", [0], null)).rejects.toThrow(
      "Look it up again",
    );
    await expect(
      call("library:source-list", "0000-0002-1825-0097", "orcid"),
    ).rejects.toThrow("no public ORCID record");
  });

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
    ["library:items-file", ["ABCD2345", null]],
    ["library:items-file", [[null], null]],
    ["library:items-file", [[{ ids: ["../x"], to: null }], null]],
    ["library:items-file", [[], "everything"]],
    ["library:collection-move", ["ABCD2345", "../x"]],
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

  it("edits, files, trashes and removes references", async () => {
    const thesis = await call<{ id: string }>(
      "library:collection-create",
      "Thesis",
      null,
    );
    const item = await call<string>("library:create", null);
    await call("library:update", item, {
      title: "A study",
      date: "2021",
      creators: [
        { role: "author", family: "Doe", given: "Ada" },
        { role: "editor", literal: "The Lab" },
      ],
      tags: ["deep"],
      collections: [],
    });
    await call("library:regenerate-key", item);
    await call("library:collection-add", [item], thesis.id);
    await call("library:collection-rename", thesis.id, "Book");
    let state = await snapshot();
    expect(state.collections[0].name).toBe("Book");
    expect(state.items[0]).toMatchObject({
      title: "A study",
      citationKey: "doe2021",
      tags: ["deep"],
      collections: [thesis.id],
    });
    expect(state.items[0].creators[1].literal).toBe("The Lab");
    await call("library:collection-remove", [item], thesis.id);
    await call("library:collection-delete", thesis.id);
    await call("library:trash", [item]);
    state = await snapshot();
    expect(state.collections).toEqual([]);
    expect(state.items[0]).toMatchObject({ deleted: true, collections: [] });
    await call("library:trash", [item], false);
    expect(await call("library:empty-trash", null)).toBe(0);
    await call("library:trash", [item]);
    expect(await call("library:empty-trash", [item])).toBe(1);
    expect((await snapshot()).items).toEqual([]);
  });

  it("keeps a copy of a PDF, shows it and says when it went missing", async () => {
    const item = await call<string>("library:create", null);
    const source = path.join(root, "paper.pdf");
    await writeFile(source, "%PDF-1.4\n%%EOF");
    chooseFiles.mockResolvedValueOnce(null);
    expect(await call("library:pdf-attach", item, "stored", null)).toBe(0);
    expect(await call("library:pdf-attach", item, "stored", [source])).toBe(1);
    chooseFiles.mockResolvedValueOnce([source]);
    expect(await call("library:pdf-attach", item, "file", null)).toBe(1);
    const [kept, linked] = (await snapshot()).items[0].attachments;
    expect([kept.kind, linked.kind]).toEqual(["stored", "file"]);

    await call("library:pdf-open", item, kept.id);
    const copy = openPath.mock.lastCall![0] as string;
    expect(copy.startsWith(path.join(directory, "storage"))).toBe(true);
    await call("library:pdf-reveal", item, linked.id);
    expect(showInFolder).toHaveBeenCalledWith(source);
    openPath.mockResolvedValue("No application.");
    await expect(call("library:pdf-open", item, kept.id)).rejects.toThrow(
      "No application.",
    );
    await expect(call("library:open-folder")).rejects.toThrow("No application.");
    await rm(source);
    await expect(call("library:pdf-open", item, linked.id)).rejects.toThrow("missing");

    await call("library:pdf-remove", item, kept.id);
    await expect(readFile(copy)).rejects.toThrow("ENOENT");
    await expect(call("library:pdf-open", item, kept.id)).rejects.toThrow("gone");
    expect((await snapshot()).items[0].attachments).toHaveLength(1);
  });

  it("says when no free PDF is found, or a link gives none", async () => {
    const [{ itemId }] = await call<AddOutcome[]>(
      "library:add",
      "10.1234/example",
      null,
    );
    expect(await call("library:pdf-find", itemId)).toMatchObject({ found: false });
    await call("library:pdf-link", itemId, "https://example.org/none.pdf");
    const [{ attachments }] = (await snapshot()).items;
    await expect(call("library:pdf-keep", itemId, attachments[0].id)).rejects.toThrow();
    expect((await snapshot()).items[0].attachments[0].kind).toBe("link");
  });

  it("exports to the clipboard or a file, and keeps settings", async () => {
    await call("library:add", "10.1234/example", null);
    expect(await call("library:export-text", null, "bibtex")).toContain(
      "@article{doe2020",
    );
    expect(await call("library:export-file", null, "ris")).toBeNull();
    const file = path.join(root, "out.ris");
    chooseSaveFile.mockResolvedValue(file);
    expect(await call("library:export-file", null, "ris")).toBe(file);
    expect(await readFile(file, "utf8")).toContain("TY  - JOUR");
    expect(chooseSaveFile.mock.lastCall![0].defaultPath).toBe(
      path.join(root, "references.ris"),
    );
    const { settings } = await call<{ settings: object }>("library:settings-get");
    await call("library:settings-save", { ...settings, pdfMode: "store" });
    register();
    expect(await call("library:settings-get")).toMatchObject({
      settings: { pdfMode: "store" },
      libraryPath: path.join(directory, "library.json"),
    });
    chooseFiles.mockResolvedValue(null);
    expect(await call("library:import-file", null)).toBeNull();
  });
});

describe("several libraries, PDFs and comments over IPC", () => {
  const pdf = "%PDF-1.4 not much of one";
  it("imports chosen or dropped PDFs, reads them and keeps comments", async () => {
    const file = path.join(root, "My paper.pdf");
    await writeFile(file, pdf);
    const work = await call<{ id: string }>("library:library-create", "Work");
    chooseFiles.mockResolvedValue([file]);
    const [added] = await call<Array<{ itemId: string; attachmentId: string }>>(
      "library:pdf-import",
      null,
      null,
      work.id,
    );
    const { itemId, attachmentId } = added;
    expect((await snapshot()).items[0]).toMatchObject({
      title: "My paper",
      libraryId: work.id,
    });
    const bytes = await call<Uint8Array>("library:pdf-read", itemId, attachmentId);
    expect(Buffer.from(bytes).toString()).toBe(pdf);
    await call("library:reading-save", itemId, attachmentId, {
      page: 1,
      offset: 0.5,
      pages: 2,
      seen: [1],
    });
    await call("library:annotation-save", itemId, { attachmentId, comment: "Good" });
    expect(await call("library:comments-text", [itemId], "markdown")).toContain("Good");
    const target = path.join(root, "out.md");
    chooseSaveFile.mockResolvedValue(target);
    expect(
      await call("library:comments-file", [itemId], "markdown", "a/b: notes"),
    ).toBe(target);
    expect(await readFile(target, "utf8")).toContain("# My paper");

    // One folder for the paper, with everything that belongs to it.
    const all = { format: "bibtex", layout: "folders", pdfs: true, comments: true };
    chooseFiles.mockResolvedValue([root]);
    const [{ citationKey: key }] = (await snapshot()).items;
    const out = await call<{ folder: string }>(
      "library:export-folder",
      [itemId],
      all,
      "Thesis",
    );
    expect(out).toEqual({ folder: path.join(root, "Thesis"), withoutPdf: 0 });
    expect(showInFolder).toHaveBeenCalledWith(out.folder);
    expect((await readdir(path.join(out.folder, key))).sort()).toEqual([
      `${key}-comments.md`,
      `${key}.bib`,
      `${key}.pdf`,
    ]);
    // The same name again: a new folder, nothing written over.
    expect(
      await call(
        "library:export-folder",
        [itemId],
        { ...all, layout: "merged", comments: false },
        "Thesis",
      ),
    ).toMatchObject({ folder: path.join(root, "Thesis 2") });
    expect((await readdir(path.join(root, "Thesis 2"))).sort()).toEqual(
      ["Thesis.bib", `${key}.pdf`].sort(),
    );
    await call(
      "library:export-folder",
      [itemId],
      { format: "ris", layout: "files" },
      "Files",
    );
    expect(await readdir(path.join(root, "Files"))).toEqual([`${key}.ris`]);
    await expect(
      call("library:export-folder", [itemId], { ...all, layout: "../x" }, "a"),
    ).rejects.toThrow("Invalid IPC");
    chooseFiles.mockResolvedValue(null);
    expect(await call("library:export-folder", [itemId], all, "a")).toBeNull();
    const { items } = await snapshot();
    expect(items[0].attachments[0].reading).toMatchObject({ page: 1, seen: [1] });
    await call("library:annotation-delete", itemId, items[0].annotations[0].id);
    await call("library:finished", [itemId], true);
    await call("library:library-rename", work.id, "Lab");
    await call("library:library-delete", work.id);
    expect((await snapshot()).libraries).toHaveLength(1);
    // It is not really a PDF inside, so nothing is written to it.
    await expect(call("library:pdf-write-info", itemId, attachmentId)).rejects.toThrow(
      "damaged",
    );
    expect(await readFile(file, "utf8")).toBe(pdf);
    await call("library:update", itemId, { doi: "10.1234/example" });
    expect(
      await call("library:pdf-match", itemId, { titles: [], text: "" }),
    ).toMatchObject({ details: { title: "A study of citations" } });
  });

  it.each([
    ["library:library-create", [5]],
    ["library:library-delete", ["../x"]],
    ["library:items-merge", ["ABCD2345", ["../x"]]],
    ["library:reading-save", ["ABCD2345", "../x", {}]],
    ["library:finished", ["ABCD2345", true]],
    ["library:comments-text", [["ABCD2345"], "html"]],
    ["library:pdf-match", ["ABCD2345", { titles: "x", text: "" }]],
    ["library:pdf-import", [["relative.pdf"], null, null]],
    ["library:pdf-read", ["ABCD2345", "../../x"]],
  ])("refuses bad values for %s", async (channel, args) => {
    await expect(call(channel, ...args)).rejects.toThrow("Invalid IPC");
  });
});
