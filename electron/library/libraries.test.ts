// Several libraries, duplicates, reading progress and comments, on disk.
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { commentsText } from "./comments.js";
import { duplicateGroups } from "./duplicates.js";
import { LibraryStore } from "./store.js";
import { mainLibraryId } from "./types.js";

let directory: string;
let store: LibraryStore;
const open = async () => {
  const opened = new LibraryStore({ directory });
  await opened.load();
  return opened;
};
beforeEach(async () => {
  directory = await mkdtemp(path.join(os.tmpdir(), "libraries-"));
  store = await open();
});
afterEach(() => rm(directory, { recursive: true, force: true }));

const add = (title: string, collection: string | null = null, library?: string) =>
  store.add({ title, date: "2020" }, collection, library);
const where = (id: string) => {
  const { libraryId, collections } = store.get(id)!;
  return { libraryId, collections };
};

describe("several libraries", () => {
  it("keeps each one's items and collections apart, also after a restart", async () => {
    const work = await store.createLibrary(" Work ");
    const folder = await store.createCollection("Reports", null, work.id);
    const inside = await store.createCollection("2024", folder.id);
    expect(inside.libraryId).toBe(work.id);
    await add("Mine");
    // The collection decides the library.
    const item = await add("Theirs", inside.id);
    await store.renameLibrary(work.id, "Lab");
    store = await open();
    expect(store.snapshot().libraries).toEqual([
      { id: mainLibraryId, name: "My library" },
      { id: work.id, name: "Lab" },
    ]);
    expect(where(item.id)).toEqual({ libraryId: work.id, collections: [inside.id] });
    expect(store.itemsIn(mainLibraryId).map(({ title }) => title)).toEqual(["Mine"]);
    await store.renameLibrary(mainLibraryId, "Home");
    expect((await open()).snapshot().libraries[0].name).toBe("Home");
    await expect(store.createLibrary("  ")).rejects.toThrow("needs a name");
    await expect(store.renameLibrary("XXXX2222", "X")).rejects.toThrow("cannot be");
    await expect(add("Lost", null, "XXXX2222")).rejects.toThrow("no longer exists");
  });

  it("opens a library made before there were several", async () => {
    await writeFile(
      store.libraryPath,
      JSON.stringify({
        schemaVersion: 1,
        items: [
          { id: "AAAA2222", title: "Old", collections: ["CCCC2222", "GONE2222"] },
        ],
        collections: [{ id: "CCCC2222", name: "Thesis", parentId: null }],
      }),
    );
    store = await open();
    expect(where("AAAA2222")).toEqual({
      libraryId: mainLibraryId,
      collections: ["CCCC2222"],
    });
  });

  it("puts what names an unknown library in the first one", async () => {
    await writeFile(
      store.libraryPath,
      JSON.stringify({
        schemaVersion: 2,
        libraries: [null, { id: "bad", name: "No" }, { id: "WWWW2222", name: "Work" }],
        items: [{ id: "AAAA2222", title: "A", libraryId: "GONE2222" }],
        collections: [
          { id: "CCCC2222", name: "Top", parentId: null, libraryId: "WWWW2222" },
          {
            id: "DDDD2222",
            name: "Stray",
            parentId: "CCCC2222",
            libraryId: "GONE2222",
          },
        ],
      }),
    );
    store = await open();
    expect(store.snapshot().libraries.map(({ name }) => name)).toEqual([
      "My library",
      "Work",
    ]);
    expect(where("AAAA2222").libraryId).toBe(mainLibraryId);
    expect(store.snapshot().collections[1]).toMatchObject({
      libraryId: mainLibraryId,
      parentId: null,
    });
  });

  it("moves items between libraries, and back as they were", async () => {
    const work = await store.createLibrary("Work");
    const reports = await store.createCollection("Reports", null, work.id);
    const thesis = await store.createCollection("Thesis", null);
    const { id } = await add("Paper", thesis.id);
    await store.fileItems([{ ids: [id], to: null, libraryId: work.id }], "all");
    expect(where(id)).toEqual({ libraryId: work.id, collections: [] });
    // A folder there is enough to say which library, even without "from".
    await store.fileItems([{ ids: [id], to: thesis.id }], null);
    expect(where(id)).toEqual({ libraryId: mainLibraryId, collections: [thesis.id] });
    await store.fileItems([{ ids: [id], to: reports.id }], null);
    expect(where(id)).toEqual({ libraryId: work.id, collections: [reports.id] });
    // Collections of another library are never mixed in.
    await store.update(id, { collections: [reports.id, thesis.id] });
    await store.addToCollection([id], thesis.id);
    expect(where(id).collections).toEqual([reports.id]);
  });

  it("moves a collection with everything inside to another library", async () => {
    const work = await store.createLibrary("Work");
    const thesis = await store.createCollection("Thesis", null);
    const methods = await store.createCollection("Methods", thesis.id);
    const other = await store.createCollection("Other", null);
    const inner = await add("Inner", methods.id);
    const both = await add("Both", thesis.id);
    await store.addToCollection([both.id], other.id);
    const outside = await add("Outside", other.id);
    await store.moveCollection(thesis.id, null, work.id);
    const libraryOf = (id: string) =>
      store.snapshot().collections.find((entry) => entry.id === id)!.libraryId;
    expect([thesis.id, methods.id, other.id].map(libraryOf)).toEqual([
      work.id,
      work.id,
      mainLibraryId,
    ]);
    expect(where(inner.id)).toEqual({ libraryId: work.id, collections: [methods.id] });
    expect(where(both.id)).toEqual({ libraryId: work.id, collections: [thesis.id] });
    expect(where(outside.id).libraryId).toBe(mainLibraryId);
    // Into a collection of the other library, without naming it.
    await store.moveCollection(methods.id, other.id);
    expect(where(inner.id)).toEqual({
      libraryId: mainLibraryId,
      collections: [methods.id],
    });
    // Within one library it stays there.
    await store.moveCollection(methods.id, null);
    expect(libraryOf(methods.id)).toBe(mainLibraryId);
  });

  it("deletes a library without losing what is in it", async () => {
    const work = await store.createLibrary("Work");
    const top = await store.createCollection("Reports", null, work.id);
    const child = await store.createCollection("2024", top.id);
    const filed = await add("Filed", child.id);
    const loose = await add("Loose", null, work.id);
    await store.deleteLibrary(work.id);
    const { libraries, collections } = store.snapshot();
    expect(libraries).toHaveLength(1);
    const folder = collections.find(({ name }) => name === "Work")!;
    expect(collections.find(({ id }) => id === top.id)!.parentId).toBe(folder.id);
    expect(collections.find(({ id }) => id === child.id)!.parentId).toBe(top.id);
    expect(where(filed.id)).toEqual({
      libraryId: mainLibraryId,
      collections: [child.id],
    });
    expect(where(loose.id)).toEqual({
      libraryId: mainLibraryId,
      collections: [folder.id],
    });
    const empty = await store.createLibrary("Empty");
    await store.deleteLibrary(empty.id);
    await store.deleteLibrary(empty.id);
    expect(store.snapshot().collections).toHaveLength(3);
    await expect(store.deleteLibrary(mainLibraryId)).rejects.toThrow("cannot be");
  });
});

describe("duplicates", () => {
  it("are looked for in one library, not across them", async () => {
    const work = await store.createLibrary("Work");
    const draft = { title: "A long enough title", doi: "10.1234/x" };
    await store.add(draft);
    expect(store.duplicateOf(draft)).not.toBeNull();
    expect(store.duplicateOf(draft, work.id)).toBeNull();
    expect(await store.addAll([draft, draft], null, work.id)).toEqual({
      added: 1,
      duplicates: 1,
    });
  });

  it("are grouped by identifier or title, without the trash", async () => {
    const a = await store.add({ title: "Something else", doi: "10.1234/a" });
    const b = await store.add({ title: "Another name", doi: "10.1234/A" });
    const preprint = await store.add({
      title: "Learning graphs quickly",
      doi: "10.1234/p",
    });
    const journal = await store.add({
      title: "Learning graphs quickly",
      doi: "10.1234/j",
    });
    await add("On its own, unlike the rest");
    const groups = () =>
      duplicateGroups(store.snapshot().items).map((group) =>
        group.map(({ id }) => id).sort(),
      );
    // Same title, two DOIs: a preprint and its journal version are two works.
    expect(groups()).toEqual([[a.id, b.id].sort()]);
    // One without a DOI could be either, but never makes them one.
    const bare = await add("Learning graphs quickly");
    const other = groups().find((group) => group.includes(bare.id))!;
    expect(other).toHaveLength(2);
    expect(other.includes(preprint.id)).not.toBe(other.includes(journal.id));
    await store.setDeleted([bare.id, b.id], true);
    expect(groups()).toEqual([]);
  });

  it("merge into one that has what all of them had", async () => {
    const thesis = await store.createCollection("Thesis", null);
    const keep = await store.add({ title: "Paper", tags: ["a"], note: "Mine" });
    const other = await store.add(
      {
        title: "Paper!",
        doi: "10.1234/x",
        tags: ["a", "b"],
        note: "Theirs",
        creators: [{ role: "author", family: "Doe", given: "" }],
      },
      thesis.id,
    );
    const link = { url: "https://example.org/a.pdf", source: "url" as const };
    await store.addLink(keep.id, link);
    await store.addLink(other.id, link);
    const file = path.join(directory, "a.pdf");
    await writeFile(file, "%PDF-1.4");
    const stored = await store.addFile(other.id, file, "stored");
    await store.saveAnnotation(other.id, { attachmentId: stored.id, comment: "Good" });
    await store.setFinished([other.id], true);
    const key = keep.citationKey;
    const merged = await store.mergeItems(keep.id, [other.id, keep.id]);
    expect(merged).toMatchObject({
      title: "Paper",
      citationKey: key,
      doi: "10.1234/x",
      tags: ["a", "b"],
      note: "Mine\n\nTheirs",
      collections: [thesis.id],
      creators: [{ family: "Doe" }],
      attachments: [{ kind: "link" }, { id: stored.id }],
      annotations: [{ comment: "Good" }],
    });
    expect(merged.finishedAt).not.toBe("");
    // The file belongs to the one kept: the trash cannot take it away.
    expect(await store.emptyTrash()).toBe(1);
    expect((await stat(store.filePath(keep.id, stored.id)!)).size).toBe(8);
    const work = await store.createLibrary("Work");
    const far = await add("Far", null, work.id);
    await expect(store.mergeItems(keep.id, [far.id])).rejects.toThrow("same library");
  });
});

describe("reading and comments", () => {
  let id: string;
  let pdf: string;
  beforeEach(async () => {
    id = (
      await store.add({
        title: "Paper",
        date: "2021",
        doi: "10.1234/x",
        creators: [{ role: "author", family: "Doe", given: "Ada" }],
      })
    ).id;
    const file = path.join(directory, "a.pdf");
    await writeFile(file, "%PDF-1.4");
    pdf = (await store.addFile(id, file, "stored")).id;
  });

  it("remembers the place and the pages read, and when it is finished", async () => {
    const before = store.get(id)!.modifiedAt;
    await store.saveReading(id, pdf, {
      page: 2,
      offset: 0.4,
      pages: 3,
      seen: [2, 1, 2, 9],
    });
    store = await open();
    expect(store.get(id)!.attachments[0].reading).toMatchObject({
      page: 2,
      offset: 0.4,
      pages: 3,
      seen: [1, 2],
    });
    // Reading is not editing.
    expect(store.get(id)).toMatchObject({ finishedAt: "", modifiedAt: before });
    await store.saveReading(id, pdf, { page: 9, offset: 7, pages: 3, seen: [1, 2, 3] });
    expect(store.get(id)!.attachments[0].reading).toMatchObject({ page: 3, offset: 1 });
    expect(store.get(id)!.finishedAt).not.toBe("");
    await store.setFinished([id], false);
    expect(store.get(id)!.finishedAt).toBe("");
    expect(store.get(id)!.attachments[0].reading!.seen).toEqual([]);
    await store.saveReading(id, pdf, { page: 1, offset: 0, pages: 0, seen: [] });
    expect(store.get(id)!.attachments[0].reading!.pages).toBe(3);
    await expect(
      store.saveReading(id, "GONE2222", { page: 1, offset: 0, pages: 1, seen: [] }),
    ).rejects.toThrow("gone");
  });

  it("counts a paper as read at its references, give or take a page", async () => {
    const seen = (from: number, to: number) =>
      Array.from({ length: to - from + 1 }, (_, index) => from + index);
    const read = async (pages: number[]) => {
      await store.saveReading(id, pdf, {
        page: 1,
        offset: 0,
        pages: 30,
        body: 20,
        seen: pages,
      });
      return Boolean(store.get(id)!.finishedAt);
    };
    expect(await read(seen(1, 19))).toBe(false);
    expect(await read([1, 20, 21, 25])).toBe(false);
    expect(await read([...seen(1, 9), ...seen(11, 20)])).toBe(true);
    expect(store.get(id)!.attachments[0].reading!.body).toBe(20);
  });

  it("adds, changes and deletes comments, also after a restart", async () => {
    const rects = [{ x: 0.1, y: 0.5, width: 2, height: Number.NaN }, null];
    const saved = await store.saveAnnotation(id, {
      attachmentId: pdf,
      page: 2,
      color: "green",
      quote: "graphs are trees",
      rects,
    });
    expect(saved.rects).toEqual([{ x: 0.1, y: 0.5, width: 1, height: 0 }]);
    await store.saveAnnotation(id, { ...saved, comment: "Really?", color: "red" });
    store = await open();
    expect(store.get(id)!.annotations).toMatchObject([
      { id: saved.id, comment: "Really?", color: "yellow", createdAt: saved.createdAt },
    ]);
    await expect(store.saveAnnotation(id, { attachmentId: pdf })).rejects.toThrow(
      "needs some text",
    );
    await expect(
      store.saveAnnotation(id, { attachmentId: "GONE2222", comment: "x" }),
    ).rejects.toThrow("gone");
    await store.deleteAnnotation(id, saved.id);
    expect(store.get(id)!.annotations).toEqual([]);
    // Undoing that brings the same one back.
    await store.saveAnnotation(id, saved);
    expect(store.get(id)!.annotations[0]).toMatchObject({
      id: saved.id,
      createdAt: saved.createdAt,
    });
    await store.removeAttachment(id, pdf);
    expect(store.get(id)!.annotations).toEqual([]);
  });

  it("extracts them in reading order, as Markdown and as text", async () => {
    const at = (y: number) => [{ x: 0, y, width: 0.5, height: 0.1 }];
    const note = (page: number, quote: string, comment: string, y: number) =>
      store.saveAnnotation(id, {
        attachmentId: pdf,
        page,
        quote,
        comment,
        rects: at(y),
      });
    await note(2, "later", "", 0.1);
    await note(1, "low", "Second", 0.8);
    await note(1, "high", "First\nline", 0.2);
    const empty = await add("Without comments");
    const items = [store.get(id)!, empty];
    expect(commentsText(items, "markdown")).toBe(
      [
        "# Paper",
        "Ada Doe · 2021 · https://doi.org/10.1234/x",
        "Citation key: `doe2021`",
        "**Page 1**",
        "> high",
        "First\nline",
        "**Page 1**",
        "> low",
        "Second",
        "**Page 2**",
        "> later\n",
      ].join("\n\n"),
    );
    const plain = commentsText(items, "text");
    expect(plain).toContain('Page 1\n  "high"\n  First\n  line');
    expect(plain).not.toContain("Without comments");
  });

  it("knows a file it already keeps", async () => {
    const same = path.join(directory, "renamed.pdf");
    await writeFile(same, "%PDF-1.4");
    expect((await store.itemWithFile(same, mainLibraryId))?.id).toBe(id);
    // Details written at the end of our copy do not make it another file.
    const copy = store.filePath(id, pdf)!;
    await writeFile(copy, `${await readFile(copy, "utf8")}\nmore`);
    expect((await store.itemWithFile(same, mainLibraryId))?.id).toBe(id);
    await writeFile(same, "%PDF-1.5");
    expect(await store.itemWithFile(same, mainLibraryId)).toBeNull();
    await store.setDeleted([id], true);
    await writeFile(same, "%PDF-1.4");
    expect(await store.itemWithFile(same, mainLibraryId)).toBeNull();
  });
});
