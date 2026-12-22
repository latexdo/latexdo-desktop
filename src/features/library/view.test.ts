import { describe, expect, it } from "vitest";
import { sanitizeItem } from "../../../electron/library/store";
import type { Collection, Item } from "../../../electron/library/types";
import {
  bytes,
  collectionTree,
  creatorSummary,
  dateTime,
  descendants,
  progressOf,
  readableAttachment,
  shortReference,
  tagCounts,
  visibleItems,
  type SortKey,
  type View,
} from "./view";

const person = (family: string, given = "A.") => ({
  role: "author" as const,
  family,
  given,
});
const make = (record: object): Item => sanitizeItem(record)!;
const collection = (id: string, name: string, parentId: string | null = null) =>
  ({ id, name, parentId }) as Collection;

const collections = [
  collection("CCCC2222", "Thesis"),
  collection("DDDD2222", "Chapter 1", "CCCC2222"),
  collection("EEEE2222", "Course"),
];
const items = [
  make({
    id: "AAAA2222",
    title: "Réseaux de neurones",
    creators: [person("Zola"), person("Roe"), person("Moe")],
    date: "2015-05",
    tags: ["deep", "thesis"],
    collections: ["DDDD2222"],
    addedAt: "2026-01-01T00:00:00.000Z",
  }),
  make({
    id: "BBBB2222",
    title: "Alphabet",
    creators: [person("Doe")],
    date: "2020",
    tags: ["thesis"],
    addedAt: "2026-02-01T00:00:00.000Z",
  }),
  make({ id: "FFFF2222", title: "Old", deleted: true, tags: ["gone"] }),
];
const titles = (
  view: View,
  search = "",
  tag: string | null = null,
  sort: SortKey = "added",
) => visibleItems(items, collections, view, search, tag, sort).map((i) => i.title);

describe("the library's item list", () => {
  it("shows each view's items, with the collections inside a collection", () => {
    expect(titles({ kind: "all" })).toEqual(["Alphabet", "Réseaux de neurones"]);
    expect(titles({ kind: "unfiled" })).toEqual(["Alphabet"]);
    expect(titles({ kind: "trash" })).toEqual(["Old"]);
    expect(titles({ kind: "collection", id: "CCCC2222" })).toEqual([
      "Réseaux de neurones",
    ]);
    expect(titles({ kind: "collection", id: "EEEE2222" })).toEqual([]);
    expect([...descendants(collections, "CCCC2222")]).toEqual(["CCCC2222", "DDDD2222"]);
  });

  it("finds every word without its accents, and filters by tag", () => {
    expect(titles({ kind: "all" }, "reseaux zola 2015")).toEqual([
      "Réseaux de neurones",
    ]);
    expect(titles({ kind: "all" }, "reseaux doe")).toEqual([]);
    expect(titles({ kind: "all" }, "", "deep")).toEqual(["Réseaux de neurones"]);
  });

  it("sorts by title, author and year", () => {
    const all: View = { kind: "all" };
    expect(titles(all, "", null, "title")[0]).toBe("Alphabet");
    expect(titles(all, "", null, "creator")[0]).toBe("Alphabet");
    expect(titles(all, "", null, "year")[0]).toBe("Alphabet");
  });

  it("counts tags outside the trash, and draws collections as a tree", () => {
    expect(tagCounts(items)).toEqual([
      { tag: "thesis", count: 2 },
      { tag: "deep", count: 1 },
    ]);
    expect(
      collectionTree(collections).map((row) => [row.collection.name, row.depth]),
    ).toEqual([
      ["Course", 0],
      ["Thesis", 0],
      ["Chapter 1", 1],
    ]);
  });

  it("writes names, references, sizes and dates for people", () => {
    expect(creatorSummary({ creators: [] })).toBe("");
    expect(creatorSummary({ creators: [person("Doe"), person("Roe")] })).toBe(
      "Doe and Roe",
    );
    expect(creatorSummary(items[0])).toBe("Zola et al.");
    expect(shortReference(items[1])).toBe("Doe (2020). Alphabet.");
    expect(
      shortReference(
        make({ title: "Untold", containerTitle: "Nature", doi: "10.1234/x" }),
      ),
    ).toBe("Anonymous. Untold. Nature. https://doi.org/10.1234/x");
    expect([bytes(-1), bytes(12), bytes(1536), bytes(200 * 1024 * 1024)]).toEqual([
      "–",
      "12 B",
      "1.5 KB",
      "200 MB",
    ]);
    expect(dateTime("never")).toBe("–");
    expect(dateTime(Date.UTC(2026, 5, 15, 12))).toContain("Jun 2026");
  });
});

describe("how far a paper was read", () => {
  const pdf = (id: string, kind = "stored", reading?: object) => ({
    id,
    kind,
    title: "PDF",
    path: `x/${id}.pdf`,
    url: kind === "link" ? "https://example.org/a.pdf" : undefined,
    contentType: "application/pdf",
    reading,
  });
  const at = (page: number, seen: number[], openedAt: string) => ({
    page,
    offset: 0,
    pages: 3,
    seen,
    openedAt,
  });
  const withPdfs = (...attachments: object[]) =>
    make({ id: "AAAA2222", title: "A", attachments });

  it("follows the PDF that was open last", () => {
    const item = withPdfs(
      pdf("PPPP2222", "stored", at(3, [1, 2, 3], "2026-01-01")),
      pdf("QQQQ2222", "stored", at(2, [1], "2026-02-01")),
    );
    expect(progressOf(item)).toMatchObject({
      status: "reading",
      percent: 33,
      page: 2,
      attachmentId: "QQQQ2222",
    });
    expect(readableAttachment(item)?.id).toBe("QQQQ2222");
    expect(progressOf({ ...item, finishedAt: "2026-03-01" })).toMatchObject({
      status: "finished",
      percent: 100,
    });
  });

  it("opens a file here before one to download, and nothing without any", () => {
    const item = withPdfs(pdf("LLLL2222", "link"), pdf("PPPP2222"));
    expect(progressOf(item).status).toBe("new");
    expect(readableAttachment(item)?.id).toBe("PPPP2222");
    expect(readableAttachment(withPdfs(pdf("LLLL2222", "link")))?.id).toBe("LLLL2222");
    expect(readableAttachment(withPdfs())).toBeNull();
  });
});
