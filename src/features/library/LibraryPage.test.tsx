import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sanitizeItem } from "../../../electron/library/store";
import type { Collection, LibrarySnapshot } from "../../../electron/library/types";
import { ReferenceLibrary } from "./ReferenceLibrary";
import { itemsDragType } from "./view";

const names = [
  "snapshot",
  "add",
  "create",
  "trash",
  "emptyTrash",
  "importFile",
  "exportText",
  "exportFile",
  "createCollection",
  "renameCollection",
  "deleteCollection",
  "addToCollection",
  "removeFromCollection",
  "getSettings",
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
  for (const name of names) library[name].mockReset().mockResolvedValue(undefined);
  writeText.mockResolvedValue(undefined);
  confirm.mockReturnValue(true);
  snapshot = {
    items: [
      item("AAAA2222", "A", { tags: ["deep"], collections: ["CCCC2222"] }),
      item("BBBB2222", "BB", { collections: ["CCCC2222"] }),
      item("DDDD2222", "CCC"),
      item("EEEE2222", "Old1", { deleted: true }),
      item("FFFF2222", "Old22", { deleted: true }),
    ],
    collections: [
      { id: "CCCC2222", name: "Thesis", parentId: null },
      { id: "GGGG2222", name: "Chapter", parentId: "CCCC2222" },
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

describe("finding references", () => {
  it("searches, sorts and filters by tag", async () => {
    await open();
    expect(shown()).toEqual(["A", "BB", "CCC"]);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "bb" } });
    expect(shown()).toEqual(["BB"]);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "zz" } });
    expect(screen.getByText("Nothing matches that search.")).toBeVisible();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Sort by" }), {
      target: { value: "title" },
    });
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
    expect(library.add).toHaveBeenCalledWith("10.1234/x", null);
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
    await click(/Export 2 selected/);
    await act(async () => {
      fireEvent.click(screen.getAllByRole("menuitem", { name: "Save…" })[3]);
    });
    expect(library.exportFile).toHaveBeenCalledWith(["AAAA2222", "BBBB2222"], "ris");
    expect(screen.getByRole("status")).toHaveTextContent("Saved /home/references.ris");
    await click("Move to trash");
    expect(library.trash).toHaveBeenCalledWith(["AAAA2222", "BBBB2222"]);
  });

  it("exports everything shown when nothing is chosen", async () => {
    await open();
    await click(/Export all shown/);
    await act(async () => {
      fireEvent.click(screen.getAllByRole("menuitem", { name: "Copy" })[0]);
    });
    expect(library.exportText.mock.lastCall![0]).toHaveLength(3);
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
    expect(library.add).toHaveBeenCalledWith("10.1234/x", null);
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
    expect(screen.getByText("Your library is empty")).toBeVisible();
    await click("Add the first item");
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
    expect(library.emptyTrash).toHaveBeenLastCalledWith(null);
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
    await click("New collection");
    let field = screen.getByLabelText("New collection name");
    fireEvent.change(field, { target: { value: " Course " } });
    await act(async () => {
      fireEvent.submit(field);
      fireEvent.blur(field);
    });
    expect(library.createCollection).toHaveBeenCalledExactlyOnceWith("Course", null);
    expect(screen.getByRole("heading", { name: "Chapter" })).toBeVisible();
    await click("New collection inside Chapter");
    field = screen.getByLabelText("New collection name");
    fireEvent.change(field, { target: { value: "Never" } });
    fireEvent.keyDown(field, { key: "Escape" });
    expect(library.createCollection).toHaveBeenCalledTimes(1);
    await click("Rename Chapter");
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
    await click("Delete Thesis");
    expect(library.deleteCollection).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    await click("Delete Thesis");
    expect(library.deleteCollection).toHaveBeenCalledWith("CCCC2222");
    expect(screen.getByRole("heading", { name: "My library" })).toBeVisible();
    expect(screen.getByRole("alert")).toHaveTextContent("It is gone.");
  });

  it("takes references dragged onto it", async () => {
    await open();
    const data = new Map<string, string>();
    const dataTransfer = {
      types: [itemsDragType],
      setData: (type: string, value: string) => data.set(type, value),
      getData: (type: string) => data.get(type) ?? "",
    };
    fireEvent.dragStart(row("CCC"), { dataTransfer });
    const target = screen.getByRole("button", { name: "Thesis" }).parentElement!;
    fireEvent.dragOver(target, { dataTransfer });
    expect(target).toHaveClass("reflib-drop");
    fireEvent.dragLeave(target);
    expect(target).not.toHaveClass("reflib-drop");
    await act(async () => void fireEvent.drop(target, { dataTransfer }));
    expect(library.addToCollection).toHaveBeenCalledWith(["DDDD2222"], "CCCC2222");
  });

  it("opens the settings next to them", async () => {
    library.getSettings.mockRejectedValue(new Error("No settings."));
    await open();
    await click("Settings");
    expect(await screen.findByText("No settings.")).toBeVisible();
    await click("Unfiled");
    expect(shown()).toEqual(["CCC"]);
  });
});
