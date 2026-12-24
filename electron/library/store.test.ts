import { chmod, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LibraryStore, replaceFile, safeFileName, sanitizeItem } from "./store.js";

let directory: string;

beforeEach(async () => {
  directory = await mkdtemp(path.join(os.tmpdir(), "library-store-"));
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

async function open() {
  const store = new LibraryStore({ directory });
  await store.load();
  return store;
}

const person = (family: string) => ({ role: "author" as const, family, given: "A." });

describe("LibraryStore", () => {
  it("adds items with unique citation keys and survives a restart", async () => {
    const store = await open();
    const first = await store.add({
      title: "One",
      creators: [person("Doe")],
      date: "2020",
    });
    const second = await store.add({
      title: "Two",
      creators: [person("Doe")],
      date: "2020-02",
    });
    expect([first.citationKey, second.citationKey]).toEqual(["doe2020", "doe2020a"]);
    expect(first.id).toMatch(/^[A-Z0-9]{8}$/);

    const again = await open();
    expect(again.snapshot().items.map((item) => item.title)).toEqual(["Two", "One"]);
    expect(
      JSON.parse(await readFile(path.join(directory, "library.json"), "utf8"))
        .schemaVersion,
    ).toBe(2);
  });

  it.each([
    ["authorYear", "doe2020"],
    ["authorYearTitle", "doe2020Gardens"],
    ["authorTitleYear", "doeGardens2020"],
  ] as const)("makes new keys in the chosen style: %s", async (pattern, key) => {
    const store = new LibraryStore({ directory, citationKeyPattern: () => pattern });
    await store.load();
    const item = await store.add({
      title: "Gardens of the river",
      creators: [person("Doe")],
      date: "2020",
    });
    expect(item.citationKey).toBe(key);
  });

  it("keeps a typed key a key, and refuses one already used", async () => {
    const store = await open();
    const item = await store.add({
      title: "One",
      creators: [person("Doe")],
      date: "2020",
    });
    const other = await store.add({
      title: "Two",
      creators: [person("Roe")],
      date: "2021",
    });
    await store.update(item.id, { citationKey: "my:key-1" });
    expect(store.get(item.id)!.citationKey).toBe("my:key-1");
    await expect(store.update(other.id, { citationKey: "my:key-1" })).rejects.toThrow(
      /already uses/,
    );
    await expect(store.update(other.id, { citationKey: "has space" })).rejects.toThrow(
      /no spaces/,
    );
    // Changing the title does not change a key once given.
    await store.update(item.id, { title: "Renamed", creators: [person("Zed")] });
    expect(store.get(item.id)!.citationKey).toBe("my:key-1");
    expect((await store.regenerateCitationKey(item.id)).citationKey).toBe("zed2020");
  });

  it("cleans what it is given", async () => {
    const store = await open();
    const item = await store.add({ title: "x" });
    await store.update(item.id, {
      doi: "https://doi.org/10.1000/ABC",
      pages: "1 - 9",
      date: "March 3, 2021",
      tags: ["a", "a", " b ", ""],
      collections: ["NOPE2345"],
    });
    expect(store.get(item.id)).toMatchObject({
      doi: "10.1000/abc",
      pages: "1–9",
      date: "2021-03-03",
      tags: ["a", "b"],
      collections: [],
    });
  });

  it("moves items to the trash and empties it with their stored files", async () => {
    const store = await open();
    const item = await store.add({ title: "Paper" });
    const source = path.join(directory, "mine.pdf");
    await writeFile(source, "%PDF-1.4 test");
    const attachment = await store.addFile(item.id, source, "stored");
    const copy = store.filePath(item.id, attachment.id)!;
    expect(await readFile(copy, "utf8")).toBe("%PDF-1.4 test");
    expect(path.dirname(path.dirname(copy))).toBe(store.storagePath);

    await store.setDeleted([item.id], true);
    expect(store.get(item.id)!.deleted).toBe(true);
    await store.setDeleted([item.id], false);
    await store.setDeleted([item.id], true);
    expect(await store.emptyTrash()).toBe(1);
    expect(store.get(item.id)).toBeUndefined();
    await expect(stat(path.dirname(copy))).rejects.toThrow();
    // The original file is never touched.
    expect(await readFile(source, "utf8")).toBe("%PDF-1.4 test");
  });

  it("links files in place and refuses programs", async () => {
    const store = await open();
    const item = await store.add({ title: "Paper" });
    const pdf = path.join(directory, "elsewhere.pdf");
    await writeFile(pdf, "%PDF-1.4");
    const linked = await store.addFile(item.id, pdf, "file");
    expect(store.filePath(item.id, linked.id)).toBe(pdf);
    const program = path.join(directory, "run.command");
    await writeFile(program, "#!/bin/sh");
    await expect(store.addFile(item.id, program, "file")).rejects.toThrow(
      /not a document/,
    );
  });

  it("files items in one step and moves folders, never into themselves", async () => {
    const store = await open();
    const top = await store.createCollection("Top", null);
    const sub = await store.createCollection("Sub", top.id);
    const other = await store.createCollection("Other", null);
    const one = await store.add({ title: "One" }, sub.id);
    const two = await store.add({ title: "Two" }, other.id);
    const folders = (id: string) => store.get(id)!.collections;

    await store.fileItems([{ ids: [one.id, two.id], to: top.id }], null);
    expect(folders(one.id)).toEqual([sub.id, top.id]);
    // Out of a folder means out of everything inside it as well.
    await store.fileItems([{ ids: [one.id, two.id], to: other.id }], top.id);
    expect([folders(one.id), folders(two.id)]).toEqual([[other.id], [other.id]]);
    await store.fileItems(
      [
        { ids: [one.id], to: top.id },
        { ids: [one.id], to: sub.id },
        { ids: [two.id], to: null },
      ],
      "all",
    );
    expect([folders(one.id), folders(two.id)]).toEqual([[top.id, sub.id], []]);
    await expect(
      store.fileItems([{ ids: [one.id], to: "NOPE2345" }], "all"),
    ).rejects.toThrow("no longer exists");
    expect(folders(one.id)).toHaveLength(2);

    await expect(store.moveCollection(top.id, sub.id)).rejects.toThrow("inside itself");
    await expect(store.moveCollection(top.id, top.id)).rejects.toThrow("inside itself");
    await expect(store.moveCollection(top.id, "NOPE2345")).rejects.toThrow();
    await store.moveCollection(sub.id, other.id);
    const parents = (await open())
      .snapshot()
      .collections.map((entry) => entry.parentId);
    expect(parents).toEqual([null, other.id, null]);
  });

  it("deletes a collection without its items and lifts its subcollections", async () => {
    const store = await open();
    const parent = await store.createCollection("Thesis", null);
    const child = await store.createCollection("Chapter 1", parent.id);
    const grandchild = await store.createCollection("Figures", child.id);
    const item = await store.add({ title: "Paper" }, child.id);
    expect(item.collections).toEqual([child.id]);
    await store.deleteCollection(child.id);
    expect(store.get(item.id)!.collections).toEqual([]);
    expect(
      store.snapshot().collections.find((entry) => entry.id === grandchild.id)!
        .parentId,
    ).toBe(parent.id);
    await store.addToCollection([item.id], parent.id);
    await store.addToCollection([item.id], parent.id);
    expect(store.get(item.id)!.collections).toEqual([parent.id]);
  });

  it("removes a stored copy with its attachment", async () => {
    const store = await open();
    const item = await store.add({ title: "Paper" });
    const target = await store.prepareStorage("a.pdf");
    await writeFile(target.absolute, "%PDF");
    const stored = await store.addStored(item.id, { ...target, size: 4, source: "oa" });
    await store.removeAttachment(item.id, stored.id);
    expect(store.get(item.id)!.attachments).toEqual([]);
    await expect(stat(target.absolute)).rejects.toThrow();
  });

  it("waits for a file another program holds for a moment", async () => {
    const folder = path.join(directory, "held");
    await mkdir(folder);
    const [temporary, target] = [path.join(folder, "new"), path.join(folder, "old")];
    await writeFile(temporary, "new");
    await writeFile(target, "old");
    await chmod(folder, 0o500);
    const waiting = replaceFile(temporary, target);
    setTimeout(() => void chmod(folder, 0o700), 60);
    await waiting;
    expect(await readFile(target, "utf8")).toBe("new");
    // Anything else fails at once.
    await expect(replaceFile(temporary, target)).rejects.toThrow("ENOENT");
  });

  it("falls back to the backup when the library file is damaged, keeping the damaged one", async () => {
    const store = await open();
    await store.add({ title: "Kept" });
    await store.add({ title: "Also kept" });
    await writeFile(path.join(directory, "library.json"), "{ not json");
    const reopened = await open();
    expect(reopened.snapshot().items.map((item) => item.title)).toEqual(["Kept"]);
    const files = await (await import("node:fs/promises")).readdir(directory);
    expect(files.some((file) => file.startsWith("library.json.damaged-"))).toBe(true);
  });

  it.each(["", "null", "[]", "{}"])(
    "uses the backup when the library file holds %j instead of a library",
    async (content) => {
      const store = await open();
      await store.add({ title: "Kept" });
      await store.add({ title: "Also kept" });
      await writeFile(path.join(directory, "library.json"), content);
      expect((await open()).snapshot().items.map((item) => item.title)).toEqual([
        "Kept",
      ]);
    },
  );

  it("never copies a damaged library over the good backup it was read from", async () => {
    const store = await open();
    await store.add({ title: "Kept" });
    await store.add({ title: "Also kept" });
    await writeFile(path.join(directory, "library.json"), "{ not json");
    const titles = async (file: string) =>
      JSON.parse(await readFile(path.join(directory, file), "utf8")).items.map(
        (item: { title: string }) => item.title,
      );
    const reopened = await open();
    // Whole again at once, so opening it a second time finds no damage.
    expect(await titles("library.json")).toEqual(["Kept"]);
    expect(await titles("library.json.bak")).toEqual(["Kept"]);
    await reopened.add({ title: "New" });
    expect(await titles("library.json.bak")).toEqual(["Kept"]);
  });

  it("refuses to start over when the file and its backup are both unreadable", async () => {
    await mkdir(directory, { recursive: true });
    await writeFile(path.join(directory, "library.json"), "garbage");
    await expect(open()).rejects.toThrow(/damaged and has no usable backup/);
  });

  it("never lets a stored path climb out of storage", () => {
    const item = sanitizeItem({
      id: "ABCD2345",
      title: "x",
      attachments: [
        { id: "ATTA2345", kind: "stored", path: "../../etc/passwd" },
        { id: "ATTB2345", kind: "stored", path: "/etc/passwd" },
        { id: "ATTC2345", kind: "link" },
        { id: "ATTD2345", kind: "link", url: "https://ok.example/a.pdf" },
      ],
    })!;
    expect(item.attachments.map((attachment) => attachment.id)).toEqual(["ATTD2345"]);
    expect(safeFileName("../a/b:c?.pdf")).toBe("-a-b-c-.pdf");
    expect(safeFileName("aux.pdf")).toBe("_aux.pdf");
    expect(safeFileName("auxiliary.pdf")).toBe("auxiliary.pdf");
    expect(safeFileName(" . ")).toBe("file.pdf");
  });
});
