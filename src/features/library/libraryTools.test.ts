// @vitest-environment node
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LibraryStore } from "../../../electron/library/store";
import type { AddOutcome } from "../../../electron/library/types";
import { defaultAiConfig } from "../ai/aiConfig";
import {
  agentToolSchemas,
  availableAgentToolSchemas,
  executeTool,
  isMutatingAgentTool,
  unavailableToolMessage,
  type AgentContext,
  type EditProposal,
} from "../ai/aiTools";
import { buildSystemPrompt } from "../ai/aiSystemPrompt";
import {
  librarySummaryFor,
  libraryToolSchemas,
  type LibraryAccess,
} from "./libraryTools";
import { folderPath } from "./view";

let directory: string;
let store: LibraryStore;
let approvals: EditProposal[];
let approve: boolean;
const searchOnline = vi.fn();
const addToPaper = vi.fn();
const listSource = vi.fn();

beforeEach(async () => {
  directory = await mkdtemp(path.join(os.tmpdir(), "library-tools-"));
  store = new LibraryStore({ directory });
  await store.load();
  approvals = [];
  approve = true;
  vi.clearAllMocks();
  const thesis = await store.createCollection("Thesis", null);
  await store.createCollection("Methods", thesis.id);
  const add = (family: string, title: string, collection: string | null, doi = "") =>
    store.add(
      { title, doi, date: "2020", creators: [{ role: "author", family, given: "" }] },
      collection,
    );
  await add("Doe", "Graph networks", thesis.id, "10.1/graph");
  await add("Roe", "Deep parsing", null);
  await add("Poe", "Old survey", null);
});
afterEach(() => rm(directory, { recursive: true, force: true }));

const api = (): LibraryAccess["api"] => ({
  snapshot: async () => structuredClone(store.snapshot()),
  add: async (text) =>
    Promise.all(
      text.split("\n").map(async (input): Promise<AddOutcome> => {
        if (input === "bad") return { input, status: "failed", error: "Unknown DOI." };
        const item = await store.add({ title: `Paper ${input}`, doi: input });
        return { input, status: "added", itemId: item.id, title: item.title };
      }),
    ),
  listSource,
  addFromSource: async (_id, indexes, folder) => ({
    ...(await store.addAll(
      indexes.map((index) => ({ title: `Work number ${index + 1} of the list` })),
      folder,
    )),
    failed: 0,
  }),
  update: (id, changes) => store.update(id, changes),
  trash: (ids, deleted = true) => store.setDeleted(ids, deleted),
  createLibrary: (name) => store.createLibrary(name),
  createCollection: (name, parent, target) =>
    store.createCollection(name, parent, target),
  renameCollection: (id, name) => store.renameCollection(id, name),
  moveCollection: (id, parent, target) => store.moveCollection(id, parent, target),
  deleteCollection: (id) => store.deleteCollection(id),
  fileItems: (moves, from) => store.fileItems(moves, from),
});
const callTool = (name: string, args: object = {}, paper = true) =>
  executeTool(
    name,
    args as Record<string, unknown>,
    {
      library: { api: api(), searchOnline, addToPaper: paper ? addToPaper : null },
      requestApproval: async (proposal: EditProposal) => {
        approvals.push(proposal);
        return approve;
      },
    } as unknown as AgentContext,
    { autoApprove: false },
  );
const paths = () => {
  const { collections } = store.snapshot();
  return collections.map(({ id }) => folderPath(collections, id)).sort();
};
const item = (key: string) =>
  store.snapshot().items.find((entry) => entry.citationKey === key)!;
const foldersOf = (key: string) =>
  item(key).collections.map((id) => folderPath(store.snapshot().collections, id));

describe("looking around", () => {
  it("lists folders and items, by folder and by words", async () => {
    const all = JSON.parse((await callTool("list_library")).content);
    expect(all.folders).toEqual([
      { path: "Thesis", items: 1 },
      { path: "Thesis/Methods", items: 0 },
    ]);
    expect(all).toMatchObject({ totalItems: 3, nextOffset: null });
    const keys = async (args: object) =>
      JSON.parse((await callTool("list_library", args)).content).items.map(
        (entry: { key: string }) => entry.key,
      );
    expect(await keys({ folder: "thesis" })).toEqual(["doe2020"]);
    expect(await keys({ folder: "Unfiled", query: "survey" })).toEqual(["poe2020"]);
    expect(await keys({ offset: 60 })).toEqual([]);
    expect(await callTool("list_library", { folder: "Nope" })).toMatchObject({
      ok: false,
      content: expect.stringContaining("Folders: Thesis, Thesis/Methods"),
    });
    expect(approvals).toEqual([]);
  });

  it("finds papers online and says which are already here", async () => {
    searchOnline.mockResolvedValue([
      { title: "Graph networks", authors: ["Doe"], year: 2020, doi: "10.1/GRAPH" },
      { title: "New", authors: [], year: 2024, url: "https://example.org" },
    ]);
    const found = JSON.parse(
      (await callTool("find_papers", { query: "graphs" })).content,
    );
    expect(found[0].inLibrary).toBe("doe2020");
    expect(found[1]).toMatchObject({ title: "New", url: "https://example.org" });
    expect(found[1].inLibrary).toBeUndefined();
    searchOnline.mockResolvedValue([]);
    expect((await callTool("find_papers", { query: "x" })).content).toContain(
      "No paper",
    );
    expect((await callTool("find_papers")).ok).toBe(false);
  });
});

describe("adding and organizing", () => {
  it("adds papers to a folder it makes, reporting what failed", async () => {
    const result = await callTool("add_to_library", {
      references: "10.2/a\nbad",
      folder: "Reading/New",
    });
    expect(result.ok).toBe(true);
    expect(result.content).toMatch(/Added: .*Paper 10\.2\/a/);
    expect(result.content).toContain("Not added: bad. Unknown DOI.");
    expect(paths()).toContain("Reading/New");
    const failed = await callTool("add_to_library", {
      references: "bad",
      folder: "Empty",
    });
    expect(failed.ok).toBe(false);
    expect(paths()).not.toContain("Empty");
    expect(approvals).toEqual([]);
  });

  it("lists a source first, then saves the chosen numbers", async () => {
    const entry = (title: string, itemId: string | null) => ({
      title,
      authors: "Doe",
      year: "2020",
      venue: "",
      itemId,
    });
    listSource.mockResolvedValue({
      id: "LLLL2222",
      name: "Ada Doe",
      service: "ORCID",
      total: 201,
      entries: Array.from({ length: 201 }, (_, i) =>
        entry(`Work ${i}`, i ? null : "X"),
      ),
    });
    const source = { source: "0000-0002-1825-0097", kind: "orcid" };
    const shown = await callTool("import_papers_from_source", source);
    expect(shown.content).toContain("1. Work 0 (Doe, 2020) [in the library]");
    expect(shown.content).toContain("Nothing is saved yet");
    expect(store.snapshot().items).toHaveLength(3);
    const done = await callTool("import_papers_from_source", {
      ...source,
      numbers: "1-3, 7",
      folder: "Thesis/Mine",
    });
    expect(done.content).toBe(
      "Added 4 from Ada Doe; 0 were already in the library. In the folder Thesis/Mine.",
    );
    expect(approvals).toHaveLength(0);
    expect(
      (await callTool("import_papers_from_source", { ...source, numbers: "all" }))
        .content,
    ).toContain("Added 197");
    for (const numbers of ["some", "900"])
      expect(
        (await callTool("import_papers_from_source", { ...source, numbers })).ok,
      ).toBe(false);
    expect((await callTool("import_papers_from_source", { source: "x" })).ok).toBe(
      false,
    );
  });

  it("creates nested folders once", async () => {
    const { content } = await callTool("create_library_folders", {
      paths: "Course/Week 1\nthesis / methods",
    });
    expect(content).toBe("Created: Course/Week 1\nAlready there: thesis / methods");
    expect(paths()).toEqual(["Course", "Course/Week 1", "Thesis", "Thesis/Methods"]);
  });

  it("sorts items with one approval, and changes nothing without it", async () => {
    const plan = "Parsing: roe2020, poe2020\nThesis/Methods: doe2020";
    approve = false;
    expect((await callTool("organize_library", { plan })).content).toContain(
      "declined",
    );
    expect(paths()).toEqual(["Thesis", "Thesis/Methods"]);
    approve = true;
    await callTool("organize_library", { plan });
    expect(approvals.at(-1)).toMatchObject({
      kind: "library",
      path: "Move 3 items in the library",
      newText:
        "Parsing (new folder)\n  Deep parsing\n  Old survey\nThesis/Methods\n  Graph networks",
    });
    expect(foldersOf("doe2020")).toEqual(["Thesis/Methods"]);
    expect(foldersOf("roe2020")).toEqual(["Parsing"]);
    await callTool("organize_library", {
      plan: "Thesis: roe2020",
      keep_existing: true,
    });
    expect(foldersOf("roe2020").sort()).toEqual(["Parsing", "Thesis"]);
    await callTool("organize_library", { plan: "Unfiled: roe2020" });
    expect(foldersOf("roe2020")).toEqual([]);
  });

  it("refuses made-up keys and unreadable plans before asking", async () => {
    for (const plan of ["Thesis: fake2020", "no colon here", "", "Thesis:"])
      expect((await callTool("organize_library", { plan })).ok).toBe(false);
    expect(approvals).toEqual([]);
  });

  it("renames, moves and deletes folders", async () => {
    await callTool("move_library_folder", {
      path: "Methods",
      new_path: "Archive/Ways",
    });
    expect(paths()).toEqual(["Archive", "Archive/Ways", "Thesis"]);
    const bad = [
      { path: "Archive", new_path: "Archive/Ways/Archive" },
      { path: "Archive", new_path: "Thesis" },
      { path: "Archive", new_path: " / " },
    ];
    for (const args of bad)
      expect((await callTool("move_library_folder", args)).ok).toBe(false);
    await callTool("delete_library_folder", { path: "Thesis" });
    expect(paths()).toEqual(["Archive", "Archive/Ways"]);
    expect(item("doe2020").deleted).toBe(false);
    approve = false;
    await callTool("delete_library_folder", { path: "Archive" });
    await callTool("move_library_folder", { path: "Archive", new_path: "Old" });
    expect(paths()).toEqual(["Archive", "Archive/Ways"]);
  });
});

describe("items", () => {
  it("edits tags and notes, keeping what is there", async () => {
    await store.update(item("doe2020").id, { tags: ["Old", "keep"], note: "Mine" });
    await callTool("edit_library_items", {
      keys: "doe2020",
      add_tags: "gnn",
      remove_tags: "old",
      note: "Key paper",
    });
    expect(item("doe2020")).toMatchObject({
      tags: ["keep", "gnn"],
      note: "Mine\nKey paper",
    });
    await callTool("edit_library_items", { keys: "roe2020", note: "First" });
    expect(item("roe2020").note).toBe("First");
    expect((await callTool("edit_library_items", { keys: "doe2020" })).ok).toBe(false);
    approve = false;
    await callTool("edit_library_items", { keys: "doe2020", add_tags: "no" });
    expect(item("doe2020").tags).toEqual(["keep", "gnn"]);
  });

  it("only ever trashes, after asking", async () => {
    approve = false;
    await callTool("trash_library_items", { keys: "poe2020" });
    expect(item("poe2020").deleted).toBe(false);
    approve = true;
    await callTool("trash_library_items", { keys: "poe2020" });
    expect(item("poe2020").deleted).toBe(true);
    expect((await callTool("trash_library_items", { keys: "" })).ok).toBe(false);
  });

  it("writes references to the open paper", async () => {
    addToPaper.mockResolvedValue(["doe"]);
    const args = { keys: "doe2020" };
    expect((await callTool("add_library_items_to_paper", args)).content).toContain(
      "doe",
    );
    addToPaper.mockResolvedValue(null);
    expect((await callTool("add_library_items_to_paper", args)).ok).toBe(false);
    expect((await callTool("add_library_items_to_paper", args, false)).ok).toBe(false);
    approve = false;
    addToPaper.mockClear();
    await callTool("add_library_items_to_paper", args);
    expect(addToPaper).not.toHaveBeenCalled();
  });
});

describe("when the tools are offered", () => {
  const access = { ...defaultAiConfig.access, bibliography: true, projectFiles: true };
  const caps = {
    hasLibrary: true,
    hasProject: false,
    hasActiveDocument: false,
    hasSelection: false,
    access,
  };
  const offered = (changes: object) =>
    availableAgentToolSchemas({ ...caps, ...changes }).map((tool) => tool.name);

  it("works without a project, but follows the access settings", () => {
    const names = libraryToolSchemas.map((tool) => tool.name);
    expect(offered({})).toEqual(
      names.filter((name) => name !== "add_library_items_to_paper"),
    );
    expect(offered({ hasProject: true })).toEqual(expect.arrayContaining(names));
    expect(offered({ hasLibrary: false })).toEqual([]);
    expect(offered({ access: { ...access, bibliography: false } })).toEqual([]);
    expect(isMutatingAgentTool("organize_library")).toBe(true);
    expect(isMutatingAgentTool("find_papers")).toBe(false);
  });

  it("explains why one is missing", async () => {
    const why = (changes: object) =>
      unavailableToolMessage("add_library_items_to_paper", { ...caps, ...changes });
    expect(why({})).toContain("No LatexDo project is open");
    expect(why({ hasLibrary: false })).toContain("desktop app");
    expect(why({ access: { ...access, bibliography: false } })).toContain(
      "Bibliography and citations",
    );
    expect(why({ hasProject: true })).toContain("Project files");
    const bare = {} as AgentContext;
    expect(
      (await executeTool("list_library", {}, bare, { autoApprove: true })).ok,
    ).toBe(false);
  });

  it("tells the model about the library only when it has it", () => {
    const prompt = (availableTools: typeof agentToolSchemas) =>
      buildSystemPrompt({
        projectName: "",
        userName: "",
        hasProject: false,
        activeFilePath: null,
        hasSelection: false,
        providerSupportsNativeTools: true,
        availableTools,
      });
    expect(prompt(agentToolSchemas)).toContain("organize_library plan");
    expect(prompt(agentToolSchemas)).toContain("do work without a project");
    expect(prompt([])).not.toContain("reference library");
  });
});

describe("several libraries", () => {
  it("creates one, sorts within it, and moves papers there", async () => {
    await callTool("create_library", { name: "Work" });
    expect((await callTool("create_library", { name: "work" })).content).toMatch(
      /Already there/,
    );
    const work = store.snapshot().libraries[1];
    await callTool("create_library_folders", {
      paths: "Thesis/New",
      library: "work",
    });
    // The other library's folder of the same name is another folder.
    const made = store.snapshot().collections.filter((f) => f.libraryId === work.id);
    expect(made.map(({ name }) => name)).toEqual(["Thesis", "New"]);
    await callTool("organize_library", {
      plan: "Thesis/New: doe2020",
      library: "Work",
    });
    expect(item("doe2020")).toMatchObject({
      libraryId: work.id,
      collections: [made[1].id],
    });
    const list = async (args: object) =>
      JSON.parse((await callTool("list_library", args)).content);
    expect(await list({})).toMatchObject({
      library: "My library",
      otherLibraries: ["Work"],
      totalItems: 2,
    });
    expect(await list({ library: "Work" })).toMatchObject({
      totalItems: 1,
      folders: [
        { path: "Thesis", items: 1 },
        { path: "Thesis/New", items: 1 },
      ],
    });
    const unknown = await callTool("list_library", { library: "Home" });
    expect(unknown.content).toMatch(/no library "Home".*My library, Work/);
  });

  it("tells how far papers were read", async () => {
    await store.setFinished([item("doe2020").id], true);
    const { items } = JSON.parse((await callTool("list_library")).content);
    expect(items.map((entry: { reading?: string }) => entry.reading)).toEqual(
      expect.arrayContaining(["read"]),
    );
  });
});

// Everything here was seen in runs with the models the app offers.
describe("what small models get wrong", () => {
  it("knows the main library and all folders by the names they use", async () => {
    for (const library of ["main", "Main Library (default)", "My library (main)"])
      expect(await callTool("list_library", { library, folder: "All" })).toMatchObject({
        ok: true,
        content: expect.stringContaining('"totalItems":3'),
      });
    expect((await callTool("list_library", { library: "Maine" })).content).toContain(
      "call create_library first",
    );
  });

  it("reads a plan on one line, a list of paths, and a title for a key", async () => {
    await callTool("organize_library", {
      plan: "Graphs: doe2020, Language: roe2020, Old survey",
    });
    expect(foldersOf("doe2020")).toEqual(["Graphs"]);
    expect(foldersOf("roe2020")).toEqual(["Language"]);
    expect(foldersOf("poe2020")).toEqual(["Language"]);
    await callTool("create_library_folders", { paths: ["One", "Two/Three"] });
    expect(paths()).toEqual(expect.arrayContaining(["One", "Two/Three"]));
    // Folder names with a comma still work, one step per line.
    await callTool("organize_library", { plan: "Trees, graphs: doe2020" });
    expect(foldersOf("doe2020")).toEqual(["Trees, graphs"]);
  });

  it("names the real keys when one is made up, and what a plan left out", async () => {
    expect(
      (await callTool("trash_library_items", { keys: "survey" })).content,
    ).toContain("poe2020 (Old survey)");
    expect(
      (await callTool("organize_library", { plan: "Language: roe2020" })).content,
    ).toContain("Still in no folder: poe2020.");
  });

  it("creates the library papers are moved to, only once approved", async () => {
    const plan = { plan: "Compilers: poe2020", library: "Teaching" };
    approve = false;
    await callTool("organize_library", plan);
    expect(store.snapshot().libraries).toHaveLength(1);
    approve = true;
    await callTool("organize_library", plan);
    expect(approvals.at(-1)!.path).toBe(
      "Create the library Teaching and move 1 item there",
    );
    const teaching = store.snapshot().libraries[1];
    expect(teaching.name).toBe("Teaching");
    expect(item("poe2020").libraryId).toBe(teaching.id);
    expect(foldersOf("poe2020")).toEqual(["Compilers"]);
  });

  it("does not claim a folder moved when it stayed", async () => {
    const same = { path: "Methods", new_path: "Thesis/Methods" };
    expect(await callTool("move_library_folder", same)).toMatchObject({
      ok: false,
      content: expect.stringContaining("nothing was moved"),
    });
    expect(approvals).toEqual([]);
  });

  it("filters by reading progress", async () => {
    const { id } = item("doe2020");
    const file = await store.addStored(id, {
      id: "ATTA2345",
      relative: "ATTA2345/a.pdf",
      size: 1,
      source: "user",
    });
    await store.saveReading(id, file.id, { page: 1, offset: 0, pages: 4, seen: [1] });
    const keys = async (reading: string) =>
      JSON.parse((await callTool("list_library", { reading })).content).items.map(
        (entry: { key: string }) => entry.key,
      );
    expect(await keys("reading")).toEqual(["doe2020"]);
    expect(await keys("read")).toEqual([]);
    expect(await keys("to-read")).toHaveLength(2);
  });

  it("gives them the library with a question about it, and only then", async () => {
    const library = { api: api(), searchOnline, addToPaper: null };
    await store.setDeleted([item("poe2020").id], true);
    const summary = await librarySummaryFor("Which paper is unread?", false, library);
    expect(summary).toContain("doe2020: Graph networks | Doe 2020 | folder Thesis");
    expect(summary).not.toContain("poe2020");
    expect(await librarySummaryFor("Hello", false, library)).toBeNull();
    expect(await librarySummaryFor("Shorten the paper", true, library)).toBeNull();
    expect(await librarySummaryFor("Sort my library", true, library)).toContain(
      "roe2020",
    );
    await store.addAll(
      Array.from({ length: 50 }, (_, index) => ({ title: `Paper number ${index}` })),
      null,
    );
    expect(await librarySummaryFor("my library", true, library)).toContain(
      "and 12 more; use list_library",
    );
  });
});
