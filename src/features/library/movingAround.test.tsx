// Moving between libraries on the real store, with its files on disk: what the
// page shows, where it comes back to, and what happens when something goes away.
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LibraryStore } from "../../../electron/library/store";
import { mainLibraryId } from "../../../electron/library/types";
import { requestAuthorPapers } from "./authorRequest";
import { requestLibrary } from "./libraryRequest";
import { ReferenceLibrary } from "./ReferenceLibrary";
import { existingView, loadLastView, saveLastView, type View } from "./view";

let directory: string;
let store: LibraryStore;

/** What the preload bridge offers, straight on the store. */
async function connect() {
  store = new LibraryStore({ directory });
  await store.load();
  window.latexdo = {
    library: {
      // Structured clones, as they arrive over IPC.
      snapshot: async () => structuredClone(store.snapshot()),
      onChanged: (listener: () => void) => store.onChange(listener),
      createLibrary: (name: string) => store.createLibrary(name),
      renameLibrary: (id: string, name: string) => store.renameLibrary(id, name),
      deleteLibrary: (id: string) => store.deleteLibrary(id),
      createCollection: (name: string, parent: string | null, library?: string) =>
        store.createCollection(name, parent, library),
      deleteCollection: (id: string) => store.deleteCollection(id),
      moveCollection: (id: string, parent: string | null, library?: string) =>
        store.moveCollection(id, parent, library),
      findAuthors: async () => ({ matches: [], more: false, partial: false }),
    },
  } as unknown as typeof window.latexdo;
}

const settle = () =>
  act(async () => void (await new Promise((done) => setTimeout(done, 40))));
const titles = () =>
  screen
    .queryAllByRole("option")
    .flatMap((row) => row.querySelector(".reflib-item-title")?.textContent ?? []);
const heading = () => screen.getByRole("heading", { level: 1 }).textContent;
const click = async (element: HTMLElement) => {
  fireEvent.click(element);
  await settle();
};
const sidebar = (library: string) =>
  within(screen.getByRole("region", { name: library }));
const nav = (library: string, name: RegExp) =>
  sidebar(library).getByRole("button", { name });
async function show() {
  render(<ReferenceLibrary active />);
  await settle();
}
/** Closes LatexDo and opens it again: only what was saved is left. */
async function restart() {
  cleanup();
  await connect();
  await show();
}

let work: string;
let reports: string;

beforeEach(async () => {
  localStorage.clear();
  vi.stubGlobal("confirm", () => true);
  directory = await mkdtemp(path.join(os.tmpdir(), "moving-around-"));
  await connect();
  work = (await store.createLibrary("Work")).id;
  reports = (await store.createCollection("Reports", null, work)).id;
  await store.add({ title: "At home" }, null);
  await store.add({ title: "At work" }, null, work);
  await store.add({ title: "Quarterly report" }, reports);
});
afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  await rm(directory, { recursive: true, force: true });
});

describe("moving between libraries", () => {
  it("shows only what is in the chosen one, back and forth", async () => {
    await show();
    expect(titles()).toEqual(["At home"]);
    for (let round = 0; round < 3; round += 1) {
      await click(nav("Work", /^Work/));
      expect(heading()).toBe("Work");
      expect(titles().sort()).toEqual(["At work", "Quarterly report"]);
      await click(nav("Work", /^Reports/));
      expect(titles()).toEqual(["Quarterly report"]);
      await click(nav("My library", /^My library/));
      expect(titles()).toEqual(["At home"]);
    }
  });

  it("comes back to the same place after a restart", async () => {
    await show();
    await click(nav("Work", /^Reports/));
    await restart();
    expect(heading()).toBe("Reports");
    expect(titles()).toEqual(["Quarterly report"]);
    await click(nav("Work", /^Unfiled/));
    await restart();
    expect(titles()).toEqual(["At work"]);
  });

  it("makes one, fills it, and finds it again", async () => {
    await show();
    await click(screen.getByRole("button", { name: "New library" }));
    const field = screen.getByLabelText("New library name");
    fireEvent.change(field, { target: { value: "Teaching" } });
    fireEvent.submit(field);
    await settle();
    expect(heading()).toBe("Teaching");
    expect(titles()).toEqual([]);
    const id = store.snapshot().libraries.find(({ name }) => name === "Teaching")!.id;
    await act(async () => void (await store.add({ title: "Syllabus" }, null, id)));
    await restart();
    expect(heading()).toBe("Teaching");
    expect(titles()).toEqual(["Syllabus"]);
  });

  it("opens the one chosen in the account, also when it was folded away", async () => {
    await show();
    await click(screen.getByRole("button", { name: "Collapse Work" }));
    act(() => requestLibrary(work));
    await settle();
    expect(heading()).toBe("Work");
    expect(nav("Work", /^Reports/)).toBeVisible();
    // Asked for before the tab is open.
    cleanup();
    requestLibrary(mainLibraryId);
    await show();
    expect(heading()).toBe("My library");
  });

  it("looks for someone's papers in the library that is open", async () => {
    await show();
    await click(nav("Work", /^Reports/));
    act(() => requestAuthorPapers("Ada Doe"));
    await settle();
    expect(heading()).toBe("Work");
  });

  it("never stays on something deleted elsewhere", async () => {
    await show();
    await click(nav("Work", /^Reports/));
    await act(async () => void (await store.deleteCollection(reports)));
    await settle();
    // Still in the same library, with nothing lost.
    expect(heading()).toBe("Work");
    expect(titles().sort()).toEqual(["At work", "Quarterly report"]);
    await act(async () => void (await store.deleteLibrary(work)));
    await settle();
    expect(heading()).toBe("My library");
    expect(titles().sort()).toEqual(["At home", "At work", "Quarterly report"]);
  });

  it("starts at the beginning when the last place is gone after a restart", async () => {
    await show();
    await click(nav("Work", /^Work/));
    cleanup();
    await store.deleteLibrary(work);
    await restart();
    expect(heading()).toBe("My library");
    expect(titles()).toHaveLength(3);
  });

  it("follows a collection moved to another library", async () => {
    await show();
    await click(nav("Work", /^Reports/));
    fireEvent.change(screen.getByLabelText("Move this collection to another library"), {
      target: { value: mainLibraryId },
    });
    await settle();
    expect(heading()).toBe("Reports");
    expect(titles()).toEqual(["Quarterly report"]);
    expect(nav("My library", /^Reports/)).toBeVisible();
    await click(nav("Work", /^Work/));
    expect(titles()).toEqual(["At work"]);
  });
});

describe("the last place", () => {
  it("is kept, and anything unreadable is ignored", () => {
    expect(loadLastView()).toEqual({ kind: "all" });
    const views: View[] = [
      { kind: "collection", id: "CCCC2222" },
      { kind: "trash", library: "WWWW2222" },
    ];
    for (const view of views) {
      saveLastView(view);
      expect(loadLastView()).toEqual(view);
    }
    for (const saved of ["{", "null", '{"kind":"collection"}', '{"kind":"x"}']) {
      localStorage.setItem("latexdo.library.last-view", saved);
      expect(loadLastView()).toEqual({ kind: "all" });
    }
  });

  it("falls back to the library a collection was in", () => {
    const now = store.snapshot();
    const view: View = { kind: "collection", id: "GONE2222" };
    expect(existingView(view, null, now)).toEqual({
      kind: "all",
      library: mainLibraryId,
    });
    const kept: View = { kind: "unfiled", library: work };
    expect(existingView(kept, null, now)).toBe(kept);
  });
});
