import {
  act,
  createEvent,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sanitizeItem } from "../../../electron/library/store";
import type { Collection, LibrarySnapshot } from "../../../electron/library/types";
import { ReferenceLibrary } from "./ReferenceLibrary";

const names = [
  "snapshot",
  "add",
  "create",
  "trash",
  "emptyTrash",
  "importFile",
  "exportText",
  "exportFile",
  "exportFolder",
  "createCollection",
  "renameCollection",
  "deleteCollection",
  "addToCollection",
  "moveCollection",
  "fileItems",
  "removeFromCollection",
  "getSettings",
  "listSource",
  "addFromSource",
  "createLibrary",
  "renameLibrary",
  "deleteLibrary",
  "mergeItems",
  "setFinished",
  "importPdfs",
  "matchOnline",
  "writePdfInfo",
  "readPdf",
  "update",
  "regenerateKey",
  "keepPdfCopy",
  "saveReading",
  "commentsText",
  "commentsFile",
] as const;
const library = Object.fromEntries(names.map((name) => [name, vi.fn()])) as Record<
  (typeof names)[number],
  ReturnType<typeof vi.fn>
>;
const writeText = vi.fn();
const confirm = vi.fn();
let snapshot: LibrarySnapshot;

const item = (id: string, title: string, changes: object = {}) =>
  sanitizeItem({
    id,
    title,
    citationKey: title.toLowerCase(),
    addedAt: `2026-01-0${9 - title.length}T00:00:00.000Z`,
    ...changes,
  })!;
const click = (name: string | RegExp) =>
  act(async () => void fireEvent.click(screen.getByRole("button", { name })));
/** Picks from the "…" menu of a library or collection. */
const pick = async (name: string, entry: string | RegExp) => {
  await click(`More for ${name}`);
  await choose(entry);
};
const choose = (name: string | RegExp) =>
  act(
    async () =>
      void fireEvent.click(
        screen.queryByRole("menuitem", { name }) ??
          screen.getByRole("menuitemcheckbox", { name }),
      ),
  );
const row = (title: string) =>
  screen
    .getByText(title, { selector: ".reflib-item-title" })
    .closest<HTMLElement>("[role=option]")!;
const shown = () =>
  screen.queryAllByRole("option").flatMap((element) => {
    const title = element.querySelector(".reflib-item-title");
    return title ? [title.textContent] : [];
  });
async function open() {
  const view = render(<ReferenceLibrary active onCite={vi.fn()} />);
  await screen.findByRole("heading", { name: "My library" });
  await waitFor(() => expect(library.snapshot).toHaveBeenCalled());
  await act(async () => undefined);
  return view;
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  for (const name of names) library[name].mockReset().mockResolvedValue(undefined);
  writeText.mockResolvedValue(undefined);
  confirm.mockReturnValue(true);
  snapshot = {
    libraries: [{ id: "MAIN2222", name: "My library" }],
    items: [
      item("AAAA2222", "A", { tags: ["deep"], collections: ["CCCC2222"] }),
      item("BBBB2222", "BB", { collections: ["CCCC2222"] }),
      item("DDDD2222", "CCC"),
      item("EEEE2222", "Old1", { deleted: true }),
      item("FFFF2222", "Old22", { deleted: true }),
    ],
    collections: [
      { id: "CCCC2222", libraryId: "MAIN2222", name: "Thesis", parentId: null },
      { id: "GGGG2222", libraryId: "MAIN2222", name: "Chapter", parentId: "CCCC2222" },
    ] as Collection[],
    storagePath: "/library/storage",
  };
  library.snapshot.mockImplementation(async () => snapshot);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  vi.stubGlobal("confirm", confirm);
  window.latexdo = {
    library: { ...library, onChanged: () => () => undefined },
  } as unknown as typeof window.latexdo;
});
afterEach(() => vi.unstubAllGlobals());

describe("papers from a source", () => {
  it("opens the list for an ORCID iD pasted as a reference, and shows the result", async () => {
    library.listSource.mockResolvedValue({
      id: "LLLL2222",
      name: "Thesis",
      service: "ORCID",
      total: 1,
      entries: [{ title: "New", authors: "", year: "", venue: "", itemId: null }],
    });
    library.addFromSource.mockResolvedValue({ added: 1, duplicates: 2, failed: 0 });
    await open();
    await click(/Add by identifier/);
    fireEvent.change(screen.getByLabelText(/Paste DOIs/), {
      target: { value: "0000-0002-1825-0097" },
    });
    await click(/^Add to library/);
    expect(library.add).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/ORCID iD or link/)).toHaveValue(
      "0000-0002-1825-0097",
    );
    await click("Show papers");
    await click("Add 1 paper");
    expect(library.addFromSource).toHaveBeenCalledWith(
      "LLLL2222",
      [0],
      "CCCC2222",
      "MAIN2222",
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      "Added 1 item, 2 already in the library.",
    );
    expect(screen.getByRole("heading", { name: "Thesis" })).toBeInTheDocument();
    await click(/Get from ORCID/);
    // A name is what everyone has, so that is what it asks for first.
    expect(screen.getByLabelText("Author's name")).toHaveValue("");
    await click(/Get from ORCID/);
    expect(screen.queryByLabelText("Author's name")).toBeNull();
  });
});

describe("finding references", () => {
  it("searches, sorts and filters by tag", async () => {
    await open();
    expect(shown()).toEqual(["A", "BB", "CCC"]);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "bb" } });
    expect(shown()).toEqual(["BB"]);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "zz" } });
    expect(screen.getByText("Nothing matches that search.")).toBeVisible();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "" } });
    await click("Sort by title");
    expect(shown()).toEqual(["A", "BB", "CCC"]);
    // Once more turns it round; another column starts its own way.
    await click("Sort by title");
    expect(shown()).toEqual(["CCC", "BB", "A"]);
    await click("Sort by added");
    expect(shown()).toEqual(["A", "BB", "CCC"]);
    await click(/^deep/);
    expect(shown()).toEqual(["A"]);
    await click(/^deep/);
    expect(shown()).toHaveLength(3);
  });

  it("looks up a DOI typed in the search that is not there yet", async () => {
    library.add.mockResolvedValue([
      { input: "10.1234/x", status: "failed", error: "Not found." },
    ]);
    await open();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "10.1234/x" } });
    await click(/Look it up/);
    expect(library.add).toHaveBeenCalledWith("10.1234/x", null, "MAIN2222");
    expect(screen.getByLabelText("Results of the last add")).toHaveTextContent(
      "Not added",
    );
    expect(screen.getByText("Not found.")).toBeVisible();
    await click("Dismiss");
    expect(screen.queryByLabelText("Results of the last add")).toBeNull();
  });

  it("draws a large library in parts", async () => {
    snapshot = {
      ...snapshot,
      items: Array.from({ length: 305 }, (_, index) =>
        item(`A${String(index).padStart(7, "0")}`, `T${index}`, {
          addedAt: "2026-01-01T00:00:00.000Z",
        }),
      ),
    };
    await open();
    expect(shown()).toHaveLength(300);
    await click(/Show more \(5 more\)/);
    expect(shown()).toHaveLength(305);
  });
});

describe("choosing references", () => {
  it("chooses with the mouse and the keyboard", async () => {
    await open();
    fireEvent.click(row("A"));
    fireEvent.click(row("CCC"), { shiftKey: true });
    expect(screen.getByText("3 items selected")).toBeVisible();
    fireEvent.click(row("BB"), { ctrlKey: true });
    expect(screen.getByText("2 items selected")).toBeVisible();
    fireEvent.keyDown(row("A"), { key: "ArrowDown" });
    expect(row("BB")).toHaveFocus();
    expect(row("BB")).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(row("CCC"), { key: "Enter" });
    expect(row("CCC")).toHaveAttribute("aria-selected", "true");
  });

  it("copies, exports and moves several to the trash", async () => {
    library.exportText.mockResolvedValue("@article{}");
    library.exportFile.mockResolvedValue("/home/references.ris");
    await open();
    fireEvent.click(row("A"));
    fireEvent.click(row("BB"), { metaKey: true });
    await click("Copy as BibTeX");
    expect(library.exportText).toHaveBeenCalledWith(["AAAA2222", "BBBB2222"], "bibtex");
    expect(screen.getByRole("status")).toHaveTextContent("Copied 2 references");
    await click(/^Copy \\cite/);
    expect(writeText).toHaveBeenLastCalledWith("\\cite{a,bb}");
    fireEvent.contextMenu(row("BB"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Export…" }));
    fireEvent.click(screen.getByRole("radio", { name: "RIS" }));
    await click("Save…");
    expect(library.exportFile).toHaveBeenCalledWith(
      ["AAAA2222", "BBBB2222"],
      "ris",
      "My library",
    );
    expect(screen.getByRole("status")).toHaveTextContent("Saved /home/references.ris");

    // The same papers, each in a folder of its own.
    library.exportFolder.mockResolvedValue({ folder: "/home/Papers", withoutPdf: 1 });
    await click("Export…");
    const files = () => screen.getByRole("group", { name: "What you get" });
    expect(files()).toHaveTextContent("My library.bib");
    fireEvent.click(screen.getByRole("radio", { name: "A folder each" }));
    expect(files()).toHaveTextContent("bb.bib");
    expect(screen.queryByRole("button", { name: "Copy" })).toBeNull();
    await click("Save…");
    expect(library.exportFolder).toHaveBeenCalledWith(
      ["AAAA2222", "BBBB2222"],
      {
        format: "bibtex",
        layout: "folders",
        pdfs: expect.any(Boolean),
        comments: false,
      },
      "My library",
    );
    expect(screen.getByRole("status")).toHaveTextContent("Saved /home/Papers");
    await click("Move to trash");
    expect(library.trash).toHaveBeenCalledWith(["AAAA2222", "BBBB2222"]);
  });

  it("completes the details of the papers that miss some", async () => {
    library.matchOnline.mockResolvedValue(null);
    await open();
    fireEvent.contextMenu(row("BB"));
    await act(async () => {
      fireEvent.click(screen.getByRole("menuitem", { name: "Complete the details" }));
    });
    expect(library.matchOnline).toHaveBeenCalledWith("BBBB2222", expect.anything());
  });
});

describe("adding references", () => {
  it("adds what is typed in the panel", async () => {
    library.add.mockResolvedValue([
      { input: "10.1234/x", status: "duplicate", itemId: "BBBB2222", title: "BB" },
    ]);
    await open();
    await click(/Add by identifier/);
    const field = screen.getByLabelText(/Paste DOIs/);
    fireEvent.change(field, { target: { value: "10.1234/x" } });
    await act(async () => {
      fireEvent.keyDown(field, { key: "Enter", ctrlKey: true });
    });
    expect(library.add).toHaveBeenCalledWith("10.1234/x", null, "MAIN2222");
    expect(screen.getByText("Already in the library")).toBeVisible();
    expect(screen.queryByLabelText(/Paste DOIs/)).toBeNull();
    expect(row("BB")).toHaveAttribute("aria-selected", "true");
  });

  it("creates an empty item and imports a file", async () => {
    library.create.mockResolvedValue("DDDD2222");
    library.importFile.mockResolvedValue({ added: 1, duplicates: 0, failed: 2 });
    await open();
    await click("New item");
    expect(row("CCC")).toHaveAttribute("aria-selected", "true");
    await click("Import");
    expect(screen.getByRole("status")).toHaveTextContent(
      "Imported 1 item, 2 unreadable.",
    );
    library.importFile.mockRejectedValue(new Error("That file is too large."));
    await click("Import");
    expect(screen.getByRole("alert")).toHaveTextContent("That file is too large.");
    await click("Dismiss");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("invites to add the first one", async () => {
    snapshot = { ...snapshot, items: [], collections: [] };
    await open();
    expect(screen.getByText("Add your first one.")).toBeVisible();
    await click(/^Paste a link/);
    expect(screen.getByLabelText(/Paste DOIs/)).toBeVisible();
    await click("Unfiled");
    expect(screen.getByText("Every item is in a collection.")).toBeVisible();
    await click("Trash");
    expect(screen.getByText("The trash is empty.")).toBeVisible();
  });
});

describe("the trash", () => {
  it("restores, deletes for good and empties, after asking", async () => {
    await open();
    await click(/^Trash/);
    fireEvent.click(row("Old1"));
    fireEvent.click(row("Old22"), { shiftKey: true });
    await click("Restore");
    expect(library.trash).toHaveBeenLastCalledWith(["EEEE2222", "FFFF2222"], false);
    confirm.mockReturnValue(false);
    await click("Delete for good");
    await click("Empty trash");
    expect(library.emptyTrash).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    await click("Delete for good");
    expect(library.emptyTrash).toHaveBeenLastCalledWith(["EEEE2222", "FFFF2222"]);
    await click("Empty trash");
    expect(library.emptyTrash).toHaveBeenLastCalledWith(["EEEE2222", "FFFF2222"]);
  });
});

describe("collections", () => {
  it("opens one, takes references out and adds to it", async () => {
    await open();
    await click("Thesis");
    expect(shown()).toEqual(["A", "BB"]);
    fireEvent.click(row("A"));
    fireEvent.click(row("BB"), { shiftKey: true });
    await click(/Remove from this/);
    expect(library.removeFromCollection).toHaveBeenCalledWith(
      ["AAAA2222", "BBBB2222"],
      "CCCC2222",
    );
    await click(/Add by identifier/);
    expect(screen.getByRole("button", { name: "Add to Thesis" })).toBeDisabled();
  });

  it("creates one once, renames it, and drops the change on Escape", async () => {
    library.createCollection.mockResolvedValue({ id: "GGGG2222" });
    await open();
    await click("New collection in My library");
    let field = screen.getByLabelText("New collection name");
    fireEvent.change(field, { target: { value: " Course " } });
    await act(async () => {
      fireEvent.submit(field);
      fireEvent.blur(field);
    });
    expect(library.createCollection).toHaveBeenCalledExactlyOnceWith(
      "Course",
      null,
      "MAIN2222",
    );
    expect(screen.getByRole("heading", { name: "Chapter" })).toBeVisible();
    await click("New collection inside Chapter");
    field = screen.getByLabelText("New collection name");
    fireEvent.change(field, { target: { value: "Never" } });
    fireEvent.keyDown(field, { key: "Escape" });
    expect(library.createCollection).toHaveBeenCalledTimes(1);
    await pick("Chapter", "Rename");
    field = screen.getByLabelText("Collection name");
    fireEvent.change(field, { target: { value: "Part" } });
    await act(async () => void fireEvent.blur(field));
    expect(library.renameCollection).toHaveBeenCalledWith("GGGG2222", "Part");
    fireEvent.doubleClick(screen.getByRole("button", { name: "Thesis" }));
    expect(screen.getByLabelText("Collection name")).toHaveValue("Thesis");
  });

  it("deletes one after asking, and says when that failed", async () => {
    library.deleteCollection.mockRejectedValue(new Error("It is gone."));
    await open();
    await click("Thesis");
    confirm.mockReturnValue(false);
    await pick("Thesis", /^Delete/);
    expect(library.deleteCollection).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    await pick("Thesis", /^Delete/);
    expect(library.deleteCollection).toHaveBeenCalledWith("CCCC2222");
    expect(screen.getByRole("heading", { name: "My library" })).toBeVisible();
    expect(screen.getByRole("alert")).toHaveTextContent("It is gone.");
  });

  /** Drags one thing onto another, as the browser reports it. */
  async function drag(from: Element | null, to: Element, options: object = {}) {
    const data = new Map<string, string>(
      Object.entries((options as { data?: object }).data ?? {}),
    );
    const dataTransfer = {
      get types() {
        return [...data.keys()];
      },
      setData: (type: string, value: string) => data.set(type, value),
      getData: (type: string) => data.get(type) ?? "",
    };
    if (from) fireEvent.dragStart(from, { dataTransfer });
    fireEvent.dragOver(to, { dataTransfer });
    const accepted = to.hasAttribute("data-drop");
    // jsdom has no DragEvent, so the keys held are set on the event itself.
    const event = createEvent.drop(to, { dataTransfer });
    Object.assign(event, { altKey: false, ctrlKey: false }, options);
    await act(async () => void fireEvent(to, event));
    if (from) fireEvent.dragEnd(from, { dataTransfer });
    return accepted;
  }
  const folder = (name: string) =>
    screen.getByRole("button", { name }).closest(".reflib-collection-row")!;

  it("files references dragged onto a folder, and undoes it", async () => {
    await open();
    expect(await drag(row("CCC"), folder("Thesis"))).toBe(true);
    expect(library.fileItems).toHaveBeenLastCalledWith(
      [{ ids: ["DDDD2222"], to: "CCCC2222", libraryId: "MAIN2222" }],
      null,
    );
    expect(screen.getByRole("status")).toHaveTextContent("Added 1 item to Thesis.");
    await click("Undo");
    expect(library.fileItems).toHaveBeenLastCalledWith(
      [{ ids: ["DDDD2222"], to: null, libraryId: "MAIN2222" }],
      "all",
    );
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("moves from the open folder, or keeps both with a key held", async () => {
    await open();
    await click("Thesis");
    fireEvent.click(row("A"));
    fireEvent.click(row("BB"), { shiftKey: true });
    const moves = [
      { ids: ["AAAA2222", "BBBB2222"], to: "GGGG2222", libraryId: "MAIN2222" },
    ];
    await drag(row("A"), screen.getByRole("button", { name: /Open the collection/ }));
    expect(library.fileItems).toHaveBeenLastCalledWith(moves, "CCCC2222");
    await drag(row("A"), folder("Chapter"), { altKey: true });
    expect(library.fileItems).toHaveBeenLastCalledWith(moves, null);
    fireEvent.change(screen.getByLabelText("Move to a collection"), {
      target: { value: "GGGG2222" },
    });
    expect(library.fileItems).toHaveBeenLastCalledWith(moves, "CCCC2222");
    await act(async () => undefined);
  });

  it("takes references to the trash, out of folders and back", async () => {
    await open();
    await drag(row("A"), screen.getByRole("button", { name: /^Trash/ }));
    expect(library.trash).toHaveBeenLastCalledWith(["AAAA2222"]);
    await click("Undo");
    expect(library.trash).toHaveBeenLastCalledWith(["AAAA2222"], false);
    await drag(row("A"), screen.getByRole("button", { name: "Unfiled" }));
    expect(library.fileItems).toHaveBeenLastCalledWith(
      [{ ids: ["AAAA2222"], to: null, libraryId: "MAIN2222" }],
      "all",
    );
    await click(/^Trash/);
    await drag(row("Old1"), screen.getByRole("button", { name: /^My library/ }));
    expect(library.trash).toHaveBeenLastCalledWith(["EEEE2222"], false);
    await drag(row("Old1"), folder("Thesis"));
    expect(library.fileItems).toHaveBeenLastCalledWith(
      [{ ids: ["EEEE2222"], to: "CCCC2222", libraryId: "MAIN2222" }],
      null,
    );
    await click("Undo");
    expect(library.trash).toHaveBeenLastCalledWith(["EEEE2222"]);
  });

  it("moves folders into each other, but never into themselves", async () => {
    await open();
    expect(await drag(folder("Thesis"), folder("Chapter"))).toBe(false);
    expect(library.moveCollection).not.toHaveBeenCalled();
    await drag(folder("Chapter"), screen.getByRole("button", { name: /^My library/ }));
    expect(library.moveCollection).toHaveBeenLastCalledWith(
      "GGGG2222",
      null,
      "MAIN2222",
    );
    await click("Undo");
    expect(library.moveCollection).toHaveBeenLastCalledWith(
      "GGGG2222",
      "CCCC2222",
      "MAIN2222",
    );
    await drag(folder("Chapter"), folder("Thesis"));
    expect(library.moveCollection).toHaveBeenCalledTimes(2);
  });

  it("adds a link dropped from another app to the folder", async () => {
    library.add.mockResolvedValue([{ input: "x", status: "added", title: "New one" }]);
    await open();
    await drag(null, folder("Thesis"), {
      data: { "text/plain": "https://doi.org/10.1234/x" },
    });
    expect(library.add).toHaveBeenCalledWith(
      "https://doi.org/10.1234/x",
      "CCCC2222",
      "MAIN2222",
    );
    expect(screen.getByRole("status")).toHaveTextContent("Added New one.");
    await drag(null, folder("Thesis"), { data: { "text/plain": "some words" } });
    expect(library.add).toHaveBeenCalledTimes(1);
    library.add.mockResolvedValue([
      { input: "x", status: "failed", error: "Unknown." },
    ]);
    await drag(null, folder("Thesis"), { data: { "text/plain": "10.1234/y" } });
    expect(screen.getByRole("alert")).toHaveTextContent("Unknown.");
  });

  it("opens folders like a file manager and remembers the closed ones", async () => {
    const view = await open();
    await click("Open the collection Thesis");
    await click("Open the collection Chapter");
    expect(screen.getByRole("heading", { name: "Chapter" })).toBeVisible();
    await click("Go to Thesis");
    await click("Collapse Thesis");
    expect(screen.queryByRole("button", { name: "Chapter" })).toBeNull();
    view.unmount();
    // Back where it was left.
    render(<ReferenceLibrary active onCite={vi.fn()} />);
    expect(await screen.findByRole("heading", { name: "Thesis" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Chapter" })).toBeNull();
    // Holding something over it opens it.
    fireEvent.dragEnter(folder("Thesis"));
    expect(
      await screen.findByRole("button", { name: "Chapter" }, { timeout: 2000 }),
    ).toBeVisible();
    await click("New collection in My library");
    expect(screen.getByLabelText("New collection name")).toBeVisible();
  });

  it("shows a line to make one, which also takes papers dropped on it", async () => {
    library.createCollection.mockResolvedValue({ id: "HHHH2222" });
    await open();
    const line = screen.getByRole("button", { name: "New collection in My library" });
    expect(line).toHaveTextContent("New collection");
    const dataTransfer = {
      types: ["application/x-latexdo-library-items"],
      getData: () => '["DDDD2222"]',
    };
    fireEvent.dragOver(line, { dataTransfer });
    expect(line).toHaveTextContent("New collection with these");
    fireEvent.drop(line, { dataTransfer });
    const dialog = screen.getByRole("dialog", { name: "New collection with 1 paper" });
    expect(screen.getByRole("button", { name: "Create" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("New collection name"), {
      target: { value: "Survey" },
    });
    fireEvent.change(screen.getByLabelText("Create it in"), {
      target: { value: "CCCC2222" },
    });
    await act(async () => void fireEvent.submit(dialog));
    expect(library.createCollection).toHaveBeenCalledWith(
      "Survey",
      "CCCC2222",
      "MAIN2222",
    );
    expect(library.addToCollection).toHaveBeenCalledWith(["DDDD2222"], "HHHH2222");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("fills an empty one with papers the library has", async () => {
    await open();
    await click("Chapter");
    expect(screen.getByText("Add your first one.")).toBeVisible();
    await click(/^From my library/);
    const dialog = screen.getByRole("dialog", { name: "Add papers to “Chapter”" });
    expect(screen.getAllByRole("checkbox")).toHaveLength(3);
    fireEvent.click(screen.getByRole("checkbox", { name: /BB/ }));
    // What was ticked stays so while searching for the next one.
    fireEvent.change(screen.getByLabelText("Search your library"), {
      target: { value: "ccc" },
    });
    expect(screen.getAllByRole("checkbox")).toHaveLength(1);
    fireEvent.click(screen.getByRole("checkbox"));
    expect(screen.getByRole("button", { name: "Add 2 papers" })).toBeEnabled();
    await act(async () => void fireEvent.submit(dialog));
    expect(library.addToCollection).toHaveBeenCalledWith(
      ["BBBB2222", "DDDD2222"],
      "GGGG2222",
    );
    await click("Undo");
    expect(library.removeFromCollection).toHaveBeenCalledWith(
      ["BBBB2222", "DDDD2222"],
      "GGGG2222",
    );
  });

  it("files papers with a right click", async () => {
    await open();
    fireEvent.contextMenu(row("CCC"));
    expect(row("CCC")).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("menu", { name: "CCC" })).toBeVisible();
    await choose("Thesis");
    expect(library.addToCollection).toHaveBeenCalledWith(["DDDD2222"], "CCCC2222");
    expect(screen.queryByRole("menu")).toBeNull();
    // Both chosen, one of them in it already: only the other is added.
    fireEvent.click(row("A"));
    fireEvent.click(row("CCC"), { metaKey: true });
    fireEvent.contextMenu(row("A"));
    await choose("Thesis");
    expect(library.addToCollection).toHaveBeenCalledTimes(2);
    expect(library.addToCollection).toHaveBeenLastCalledWith(["DDDD2222"], "CCCC2222");
    fireEvent.click(row("A"));
    fireEvent.contextMenu(row("A"));
    expect(screen.getByRole("menuitemcheckbox", { name: "Thesis" })).toBeChecked();
    await choose("Thesis");
    expect(library.removeFromCollection).toHaveBeenCalledWith(["AAAA2222"], "CCCC2222");
    fireEvent.contextMenu(row("A"));
    await choose("New collection with this paper…");
    expect(screen.getByRole("dialog")).toHaveAccessibleName(/with 1 paper$/);
  });

  it("moves through a menu with the arrow keys and closes it with Escape", async () => {
    await open();
    const more = screen.getByRole("button", { name: "More for Thesis" });
    more.focus();
    fireEvent.click(more);
    const menu = screen.getByRole("menu", { name: "Thesis" });
    const entries = screen.getAllByRole("menuitem");
    expect(entries[0]).toHaveFocus();
    fireEvent.keyDown(menu, { key: "ArrowUp" });
    expect(entries.at(-1)).toHaveFocus();
    fireEvent.keyDown(menu, { key: "ArrowDown" });
    expect(entries[0]).toHaveFocus();
    fireEvent.keyDown(menu, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(more).toHaveFocus();
  });

  it("opens the assistant", async () => {
    const onAskAi = vi.fn();
    render(<ReferenceLibrary active onAskAi={onAskAi} />);
    await screen.findByText("BB");
    await click("Ask AI");
    expect(onAskAi).toHaveBeenCalledOnce();
  });
});
