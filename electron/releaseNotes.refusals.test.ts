// @vitest-environment node
import { mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  defaultReleaseNotesFetcher,
  isApprovedReleaseNotesDocumentUrl,
  isApprovedReleaseNotesFetchUrl,
  isApprovedReleaseNotesOrigin,
  parseReleaseNotesDocument,
  parseReleaseNotesIndex,
  resolveReleaseNotesRange,
  sha256HexOfText,
  trustedReleaseNotesFromText,
} from "./releaseNotes.js";

const url = "https://latexdo.org/updates/release-notes/2.0.0.json";
const highlight = { id: "a", category: "new", title: "New", description: "Text" };
const notes = {
  schemaVersion: 1,
  product: "LatexDo",
  version: "2.0.0",
  publishedAt: "2026-12-01T00:00:00.000Z",
  title: "LatexDo 2.0.0",
  releaseUrl: "https://latexdo.org/downloads/",
  highlights: [highlight],
};
const entry = {
  version: "2.0.0",
  publishedAt: "2026-12-01T00:00:00.000Z",
  releaseNotesUrl: url,
};
const index = { schemaVersion: 1, product: "LatexDo", releases: [entry] };

describe("release notes that must not be shown", () => {
  it("accepts the sample these tests spoil", () => {
    expect(parseReleaseNotesDocument(notes)?.version).toBe("2.0.0");
    expect(parseReleaseNotesIndex(index)?.releases).toHaveLength(1);
  });

  it.each([
    ["no object", { title: null }],
    ["another product", { product: "Other" }],
    ["a link to another site", { releaseUrl: "https://evil.example/" }],
    ["fixes that are no texts", { fixes: [1] }],
    ["a newer format", { schemaVersion: 99 }],
    ["a strange version", { version: "../../etc" }],
    ["a date that is none", { publishedAt: "soon" }],
    ["an endless summary", { summary: "x".repeat(100_000) }],
    ["an unknown category", { highlights: [{ ...highlight, category: "ads" }] }],
    ["markup as an id", { highlights: [{ ...highlight, id: "<b>" }] }],
    ["a highlight without text", { highlights: [{ ...highlight, description: 1 }] }],
    ["an empty title", { highlights: [{ ...highlight, title: "" }] }],
    ["a highlight that is text", { highlights: ["hello"] }],
  ])("refuses notes with %s", (_, change) => {
    expect(parseReleaseNotesDocument({ ...notes, ...change })).toBeNull();
  });

  it.each([
    ["no releases", { ...index, releases: [] }],
    ["another product", { ...index, product: "Other" }],
    ["an entry that is text", { ...index, releases: ["2.0.0"] }],
    ["a bad version", { ...index, releases: [{ ...entry, version: "x" }] }],
    ["a bad date", { ...index, releases: [{ ...entry, publishedAt: "x" }] }],
    ["a bad checksum", { ...index, releases: [{ ...entry, sha256: "12" }] }],
    [
      "notes on another site",
      { ...index, releases: [{ ...entry, releaseNotesUrl: "https://evil.example/a" }] },
    ],
    ["a list", []],
  ])("refuses an index with %s", (_, value) => {
    expect(parseReleaseNotesIndex(value)).toBeNull();
  });

  it.each([
    "not a url",
    "http://latexdo.org/updates/release-notes/a.json",
    "x".repeat(1e5),
  ])("does not fetch or open an address like that", (value) => {
    expect(isApprovedReleaseNotesFetchUrl(value)).toBe(false);
    expect(isApprovedReleaseNotesDocumentUrl(value)).toBe(false);
    expect(isApprovedReleaseNotesOrigin(value)).toBe(false);
  });
});

describe("text that arrives from the network", () => {
  const trust = async (raw: string, pinned: string | null, version = "2.0.0") =>
    trustedReleaseNotesFromText(raw, {
      publicKeyPemPath: "/missing.pem",
      pinnedSha256: pinned,
      expectedVersion: version,
    });

  it("trusts a pinned checksum, and nothing that differs from it", async () => {
    const raw = JSON.stringify(notes);
    const pinned = await sha256HexOfText(raw);
    expect((await trust(raw, pinned))?.title).toBe("LatexDo 2.0.0");
    expect(await trust(`${raw} `, pinned)).toBeNull();
    expect(await trust(raw, pinned, "1.0.0")).toBeNull();
  });

  it("refuses unsigned notes, empty text and text that is no JSON", async () => {
    expect(await trust(JSON.stringify(notes), null)).toBeNull();
    expect(await trust("", null)).toBeNull();
    expect(await trust("<html>", await sha256HexOfText("<html>"))).toBeNull();
  });

  afterEach(() => vi.unstubAllGlobals());
  it("passes on what the site sent, unless it failed or is too large", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    fetch.mockResolvedValueOnce(new Response("fine"));
    expect(await defaultReleaseNotesFetcher(url)).toBe("fine");
    fetch.mockResolvedValueOnce(new Response("", { status: 503 }));
    await expect(defaultReleaseNotesFetcher(url)).rejects.toThrow("HTTP 503");
    fetch.mockResolvedValueOnce(new Response("x".repeat(20_000_000)));
    await expect(defaultReleaseNotesFetcher(url)).rejects.toThrow("size limit");
  });
});

describe("notes after an update without a connection", () => {
  let folder: string;
  beforeEach(async () => {
    folder = await mkdtemp(path.join(os.tmpdir(), "latexdo-notes-"));
  });
  afterEach(() => rm(folder, { recursive: true, force: true }));

  it("says there are none and keeps nothing", async () => {
    const result = await resolveReleaseNotesRange(
      {
        dataDirectory: folder,
        publicKeyPemPath: "/missing.pem",
        baseUrl: "https://latexdo.org/updates/release-notes",
        fetch: async () => {
          throw new Error("offline");
        },
      },
      "1.0.0",
      "2.0.0",
    );
    expect(result).toEqual({ documents: [], available: false });
    expect(await readdir(folder)).toEqual([]);
  });
});
