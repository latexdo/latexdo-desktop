// The library page with several libraries, papers being read, PDFs from the
// computer and duplicates.
import {
  act,
  createEvent,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sanitizeItem } from "../../../electron/library/store";
import type { LibrarySnapshot } from "../../../electron/library/types";

const facts = vi.hoisted(() => vi.fn());
vi.mock("./pdfFacts", () => ({ pdfFacts: facts }));
vi.mock("./PaperReader", () => ({
  PaperReader: (props: {
    item: { title: string };
    attachmentId: string;
    onClose: () => void;
  }) => (
    <section aria-label={`Reading ${props.item.title}`}>
      {props.attachmentId}
      <button type="button" onClick={props.onClose}>
        Close reader
      </button>
    </section>
  ),
}));
import { ReferenceLibrary } from "./ReferenceLibrary";

const library = new Proxy({} as Record<string, ReturnType<typeof vi.fn>>, {
  get: (all, name: string) => (all[name] ??= vi.fn().mockResolvedValue(undefined)),
});
const confirm = vi.fn();
let mocks: string[] = [];
let snapshot: LibrarySnapshot;

const main = "MAIN2222";
const work = "WWWW2222";
const stored = (id: string, reading?: object) => ({
  id,
  kind: "stored",
  title: "PDF",
  path: `x/${id}.pdf`,
  contentType: "application/pdf",
  reading,
});
const item = (id: string, title: string, changes: object = {}) =>
  sanitizeItem({
    id,
    title,
    libraryId: main,
    addedAt: "2026-01-01T00:00:00.000Z",
    ...changes,
  })!;
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const click = (name: string | RegExp) =>
  act(async () => void fireEvent.click(button(name)));
const region = (name: string) => within(screen.getByRole("region", { name }));
const row = (title: string) =>
  screen
    .getByText(title, { selector: "[role=option] .reflib-item-title" })
    .closest<HTMLElement>("[role=option]")!;
const shown = () =>
  screen.queryAllByRole("option").flatMap((option) => {
    const title = option.querySelector(".reflib-item-title");
    return title ? [title.textContent] : [];
  });
const change = (label: string, value: string) =>
  act(
    async () =>
      void fireEvent.change(screen.getByLabelText(label), { target: { value } }),
  );
async function open() {
  render(<ReferenceLibrary active />);
  await waitFor(() => expect(library.snapshot).toHaveBeenCalled());
  await act(async () => undefined);
}
async function refresh(next: Partial<LibrarySnapshot>) {
  snapshot = { ...snapshot, ...next };
  await act(async () => void changed());
}
let changed: () => void;

beforeEach(() => {
  localStorage.clear();
  mocks = Object.keys(library);
  for (const name of mocks) library[name].mockReset().mockResolvedValue(undefined);
  facts.mockReset().mockResolvedValue({ titles: [], text: "" });
  confirm.mockReset().mockReturnValue(true);
  vi.stubGlobal("confirm", confirm);
  vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn() } });
  snapshot = {
    libraries: [
      { id: main, name: "My library" },
      { id: work, name: "Work" },
    ],
    items: [
      item("AAAA2222", "Begun", {
        collections: ["CCCC2222"],
        tags: ["mine"],
        attachments: [
          stored("PPPP2222", {
            page: 5,
            offset: 0,
            pages: 10,
            seen: [1, 2, 3, 4],
            openedAt: "2026-02-01T00:00:00.000Z",
          }),
        ],
      }),
      item("BBBB2222", "Finished", { finishedAt: "2026-01-05T00:00:00.000Z" }),
      item("DDDD2222", "Fresh", {
        attachments: [
          {
            id: "LLLL2222",
            kind: "link",
            title: "PDF online",
            url: "https://example.org/a.pdf",
            contentType: "application/pdf",
          },
        ],
      }),
      item("EEEE2222", "At work", {
        libraryId: work,
        collections: ["GGGG2222"],
        tags: ["job"],
      }),
      item("FFFF2222", "Old work", { libraryId: work, deleted: true }),
    ],
    collections: [
      { id: "CCCC2222", libraryId: main, name: "Thesis", parentId: null },
      { id: "GGGG2222", libraryId: work, name: "Reports", parentId: null },
    ] as LibrarySnapshot["collections"],
    storagePath: "/library/storage",
  };
  library.snapshot.mockImplementation(async () => snapshot);
  window.latexdo = {
    library: new Proxy(library, {
      get: (all, name: string) =>
        name === "onChanged"
          ? (listener: () => void) => {
              changed = listener;
              return () => undefined;
            }
          : all[name],
    }),
  } as unknown as typeof window.latexdo;
});
afterEach(() => vi.unstubAllGlobals());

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

describe("several libraries", () => {
  it("shows each one's own items, tags and trash", async () => {
    await open();
    expect(shown()).toEqual(["Begun", "Finished", "Fresh"]);
    await click(/^Work/);
    expect(screen.getByRole("heading", { name: "Work" })).toBeVisible();
    expect(shown()).toEqual(["At work"]);
    expect(screen.queryByRole("button", { name: /^mine/ })).toBeNull();
    await act(
      async () =>
        void fireEvent.click(region("Work").getByRole("button", { name: /^Trash/ })),
    );
    expect(shown()).toEqual(["Old work"]);
    await click("Empty trash");
    expect(library.emptyTrash).toHaveBeenCalledWith(["FFFF2222"]);
  });

  it("creates, renames and deletes one, but not the first", async () => {
    library.createLibrary.mockResolvedValue({ id: work, name: "Work" });
    await open();
    await click("More for My library");
    expect(screen.queryByRole("menuitem", { name: /^Delete/ })).toBeNull();
    await choose("Rename");
    fireEvent.keyDown(screen.getByLabelText("Library name"), { key: "Escape" });
    await click("New library");
    const field = screen.getByLabelText("New library name");
    const preview = document.querySelector(".reflib-preview")!;
    expect(preview.querySelector("[data-new]")).toHaveTextContent("New library");
    fireEvent.change(field, { target: { value: "Work" } });
    expect(preview.querySelector("[data-new]")).toHaveTextContent("Work");
    await act(async () => void fireEvent.submit(field));
    expect(library.createLibrary).toHaveBeenCalledWith("Work");
    expect(screen.getByRole("heading", { name: "Work" })).toBeVisible();
    await pick("Work", "Rename");
    const name = screen.getByLabelText("Library name");
    fireEvent.change(name, { target: { value: "Lab" } });
    await act(async () => void fireEvent.submit(name));
    expect(library.renameLibrary).toHaveBeenCalledWith(work, "Lab");
    confirm.mockReturnValueOnce(false);
    await pick("Work", /^Delete/);
    expect(library.deleteLibrary).not.toHaveBeenCalled();
    await pick("Work", /^Delete/);
    expect(library.deleteLibrary).toHaveBeenCalledWith(work);
    expect(screen.getByRole("heading", { name: "My library" })).toBeVisible();
  });

  it("adds collections and items to the one that is open", async () => {
    await open();
    await click(/^Work/);
    await click("New collection in Work");
    const field = screen.getByLabelText("New collection name");
    fireEvent.change(field, { target: { value: "2024" } });
    await act(async () => void fireEvent.submit(field));
    expect(library.createCollection).toHaveBeenCalledWith("2024", null, work);
    await click("New item");
    expect(library.create).toHaveBeenCalledWith(null, work);
    await click("Import");
    expect(library.importFile).toHaveBeenCalledWith(null, work);
  });

  it("folds one away", async () => {
    await open();
    await click("Collapse Work");
    expect(screen.queryByRole("button", { name: "Reports" })).toBeNull();
    await click("Expand Work");
    expect(button("Reports")).toBeVisible();
  });

  async function drag(from: Element | null, to: Element, files: File[] = []) {
    const data = new Map<string, string>();
    const dataTransfer = {
      get types() {
        return files.length ? ["Files"] : [...data.keys()];
      },
      files,
      setData: (type: string, value: string) => data.set(type, value),
      getData: (type: string) => data.get(type) ?? "",
    };
    if (from) fireEvent.dragStart(from, { dataTransfer });
    fireEvent.dragOver(to, { dataTransfer });
    const accepted = to.hasAttribute("data-drop");
    const event = createEvent.drop(to, { dataTransfer });
    Object.assign(event, { altKey: false, ctrlKey: false });
    await act(async () => void fireEvent(to, event));
    return accepted;
  }
  const folder = (name: string) => button(name).closest(".reflib-collection-row")!;

  it("moves items to another library, and undoes it", async () => {
    await open();
    await drag(row("Begun"), button(/^Work/));
    expect(library.fileItems).toHaveBeenLastCalledWith(
      [{ ids: ["AAAA2222"], to: null, libraryId: work }],
      "all",
    );
    expect(screen.getByRole("status")).toHaveTextContent("Moved 1 item to Work.");
    await click("Undo");
    expect(library.fileItems).toHaveBeenLastCalledWith(
      [{ ids: ["AAAA2222"], to: "CCCC2222" }],
      "all",
    );
    await drag(row("Finished"), folder("Reports"));
    expect(library.fileItems).toHaveBeenLastCalledWith(
      [{ ids: ["BBBB2222"], to: "GGGG2222", libraryId: work }],
      "all",
    );
    expect(screen.getByRole("status")).toHaveTextContent("Work / Reports");
    // Its trash is only for what is in it.
    const trash = region("Work").getByRole("button", { name: /^Trash/ });
    expect(await drag(row("Finished"), trash)).toBe(false);
    expect(library.trash).not.toHaveBeenCalled();
  });

  it("moves a whole collection, by hand or from its page, and undoes it", async () => {
    await open();
    await drag(folder("Thesis"), button(/^Work/));
    expect(library.moveCollection).toHaveBeenLastCalledWith("CCCC2222", null, work);
    expect(screen.getByRole("status")).toHaveTextContent("Moved Thesis to Work.");
    await click("Undo");
    expect(library.moveCollection).toHaveBeenLastCalledWith("CCCC2222", null, main);
    expect(library.fileItems).toHaveBeenLastCalledWith(
      [{ ids: ["AAAA2222"], to: "CCCC2222" }],
      "all",
    );
    await drag(folder("Thesis"), folder("Reports"));
    expect(library.moveCollection).toHaveBeenLastCalledWith(
      "CCCC2222",
      "GGGG2222",
      work,
    );
    await click("Thesis");
    await change("Move this collection to another library", work);
    expect(library.moveCollection).toHaveBeenLastCalledWith("CCCC2222", null, work);
  });

  it("moves without dragging", async () => {
    await open();
    fireEvent.click(row("Finished"));
    await change("Move to another library", work);
    expect(library.fileItems).toHaveBeenLastCalledWith(
      [{ ids: ["BBBB2222"], to: null, libraryId: work }],
      "all",
    );
    fireEvent.click(row("Fresh"), { shiftKey: true });
    await change("Move to a collection", work);
    expect(library.fileItems.mock.lastCall![0][0].libraryId).toBe(work);
    await change("Move to a collection", "CCCC2222");
    expect(library.fileItems).toHaveBeenLastCalledWith(
      [{ ids: ["BBBB2222", "DDDD2222"], to: "CCCC2222", libraryId: main }],
      null,
    );
    await click("Mark as read");
    expect(library.setFinished).toHaveBeenCalledWith(["BBBB2222", "DDDD2222"], true);
  });

  it("imports PDFs dropped on a collection or on the page", async () => {
    library.importPdfs.mockResolvedValue([
      { file: "a.pdf", status: "added", itemId: "DDDD2222", attachmentId: "PPPP2222" },
      { file: "b.pdf", status: "duplicate" },
      { file: "c.pdf", status: "failed", error: "It is not a PDF." },
    ]);
    await open();
    const pdf = new File(["x"], "a.PDF");
    await drag(null, folder("Reports"), [pdf, new File(["x"], "notes.txt")]);
    expect(library.importPdfs).toHaveBeenLastCalledWith([pdf], "GGGG2222", work);
    expect(screen.getByText(/Added 1 PDF, 1 already in the library/)).toBeVisible();
    expect(screen.getByRole("alert")).toHaveTextContent("c.pdf: It is not a PDF.");
    const page = document.querySelector(".reflib-library")!;
    await drag(null, page, [pdf]);
    expect(library.importPdfs).toHaveBeenLastCalledWith([pdf], null, main);
    // Items dragged over the page itself stay where they are.
    expect(await drag(row("Fresh"), page)).toBe(false);
    await drag(null, page, [new File(["x"], "notes.txt")]);
    expect(library.importPdfs).toHaveBeenCalledTimes(2);
  });
});

describe("reading", () => {
  it("continues a paper from the shelf, a double click or its details", async () => {
    await open();
    expect(screen.getByRole("region", { name: "Continue reading" })).toHaveTextContent(
      "Page 5 of 10 · 40%",
    );
    await click("Continue reading Begun");
    expect(screen.getByRole("region", { name: "Reading Begun" })).toHaveTextContent(
      "PPPP2222",
    );
    await click("Close reader");
    fireEvent.doubleClick(row("Begun"));
    await click("Close reader");
    fireEvent.click(row("Begun"));
    await click(/Continue at page 5/);
    expect(screen.getByRole("region", { name: "Reading Begun" })).toBeVisible();
    await click(/^Work/);
    expect(screen.queryByRole("region", { name: "Reading Begun" })).toBeNull();
  });

  it("downloads a PDF that is only a link, then opens it", async () => {
    await open();
    library.keepPdfCopy.mockImplementation(async () => {
      snapshot = {
        ...snapshot,
        items: snapshot.items.map((entry) =>
          entry.id === "DDDD2222"
            ? item("DDDD2222", "Fresh", { attachments: [stored("KKKK2222")] })
            : entry,
        ),
      };
      return "KKKK2222";
    });
    fireEvent.click(row("Fresh"));
    await click("Read");
    expect(library.keepPdfCopy).toHaveBeenCalledWith("DDDD2222", "LLLL2222");
    expect(screen.getByRole("region", { name: "Reading Fresh" })).toHaveTextContent(
      "KKKK2222",
    );
  });

  it("shows what is read by itself, and sorts by when", async () => {
    await open();
    expect(within(row("Begun")).getByRole("img", { name: "40% read" })).toBeVisible();
    expect(within(row("Finished")).getByRole("img", { name: "Read" })).toBeVisible();
    // The app knows; nobody has to pick it.
    expect(screen.queryByLabelText("Reading status")).toBeNull();
    await click("Sort by last read");
    expect(shown()).toEqual(["Begun", "Finished", "Fresh"]);
  });
});

describe("a bibliography and comments of a collection", () => {
  it("are named after it", async () => {
    snapshot.items[0].annotations = [
      {
        id: "NNNN2222",
        attachmentId: "PPPP2222",
        page: 1,
        color: "yellow",
        quote: "q",
        comment: "",
        rects: [],
        createdAt: "",
        modifiedAt: "",
      },
    ];
    await open();
    await click("Thesis");
    await click(/Bibliography: Thesis/);
    await act(
      async () =>
        void fireEvent.click(screen.getByRole("menuitem", { name: /^Save as BibTeX/ })),
    );
    expect(library.exportFile).toHaveBeenCalledWith(["AAAA2222"], "bibtex", "Thesis");
    await click(/Bibliography: Thesis/);
    await act(
      async () =>
        void fireEvent.click(
          screen.getByRole("menuitem", { name: /^Save comments as Markdown/ }),
        ),
    );
    expect(library.commentsFile).toHaveBeenCalledWith(
      ["AAAA2222"],
      "markdown",
      "Thesis - comments",
    );
  });
});

describe("duplicates", () => {
  it("are shown and merged into the chosen one", async () => {
    snapshot.items.push(
      item("HHHH2222", "Twice the same paper", {
        doi: "10.1234/x",
        containerTitle: "Journal",
      }),
      item("JJJJ2222", "Twice the same paper", { note: "Mine", tags: ["x"] }),
    );
    await open();
    await click(/^Duplicates/);
    expect(screen.getByRole("heading", { name: "Duplicates" })).toBeVisible();
    expect(screen.queryByRole("button", { name: /Bibliography/ })).toBeNull();
    // The more complete one is proposed.
    const choices = screen.getAllByRole("radio");
    expect(choices.filter((entry) => (entry as HTMLInputElement).checked)).toHaveLength(
      1,
    );
    await click(/Merge into the chosen one/);
    expect(library.mergeItems).toHaveBeenLastCalledWith("HHHH2222", ["JJJJ2222"]);
    fireEvent.click(choices.find((entry) => !(entry as HTMLInputElement).checked)!);
    await click(/Merge into the chosen one/);
    expect(library.mergeItems).toHaveBeenLastCalledWith("JJJJ2222", ["HHHH2222"]);
    await refresh({ items: snapshot.items.slice(0, 5) });
    expect(screen.getByText(/No duplicates/)).toBeVisible();
  });

  it("are pointed at when several of them are chosen", async () => {
    snapshot.items.push(
      item("HHHH2222", "Twice the same paper"),
      item("JJJJ2222", "Twice the same paper"),
    );
    await open();
    const rows = screen
      .getAllByRole("option")
      .filter((entry) => entry.textContent?.includes("Twice"));
    fireEvent.click(rows[0]);
    fireEvent.click(rows[1], { ctrlKey: true });
    await click("Some of these are the same paper");
    expect(screen.getByRole("heading", { name: "Duplicates" })).toBeVisible();
  });
});

describe("PDFs from the computer, checked online", () => {
  const match = (changes: object = {}) => ({
    service: "Crossref",
    duplicateId: null,
    details: { title: "The real title", doi: "10.1234/x", date: "2020", creators: [] },
    ...changes,
  });
  const added = (itemId: string, file = "scan.pdf") => ({
    file,
    status: "added",
    itemId,
    attachmentId: "PPPP2222",
  });
  const panel = () => region("Papers checked online");

  it("proposes the details, and writes them only when accepted", async () => {
    library.importPdfs.mockResolvedValue([added("AAAA2222")]);
    library.matchOnline.mockResolvedValue(match());
    facts.mockResolvedValue({ titles: ["The real title"], text: "words" });
    await open();
    await click("Add PDFs");
    expect(library.importPdfs).toHaveBeenCalledWith(null, null, main);
    expect(library.readPdf).toHaveBeenCalledWith("AAAA2222", "PPPP2222");
    expect(library.matchOnline).toHaveBeenCalledWith("AAAA2222", {
      titles: ["The real title"],
      text: "words",
    });
    expect(panel().getByText("The real title")).toBeVisible();
    expect(library.update).not.toHaveBeenCalled();
    library.writePdfInfo.mockRejectedValue(new Error("This PDF is signed."));
    await click("Use these details");
    expect(library.update).toHaveBeenCalledWith("AAAA2222", match().details);
    expect(library.regenerateKey).toHaveBeenCalledWith("AAAA2222");
    expect(library.writePdfInfo).toHaveBeenCalledWith("AAAA2222", "PPPP2222");
    // The item has its details even when the file could not take them.
    expect(
      screen.getByText(/One PDF kept as it was: This PDF is signed/),
    ).toBeVisible();
    expect(screen.queryByRole("region", { name: "Papers checked online" })).toBeNull();
  });

  it("keeps the key of a paper that was in the library already", async () => {
    library.matchOnline.mockResolvedValue(match());
    await open();
    fireEvent.click(row("Begun"));
    await click("Check online");
    await click("Use these details");
    expect(library.update).toHaveBeenCalledWith(expect.any(String), match().details);
    expect(library.regenerateKey).not.toHaveBeenCalled();
    // Nor when only the printed title is taken over.
    library.matchOnline.mockResolvedValue(null);
    facts.mockResolvedValue({ titles: ["Printed title"], text: "" });
    await click("Check online");
    await click("Use that title");
    expect(library.regenerateKey).not.toHaveBeenCalled();
  });

  it("accepts all at once, without touching the files when asked", async () => {
    library.importPdfs.mockResolvedValue([added("AAAA2222"), added("DDDD2222")]);
    library.matchOnline.mockResolvedValue(match());
    await open();
    await click("Add PDFs");
    fireEvent.click(screen.getByRole("checkbox", { name: /write the details into/ }));
    await click("Accept all 2");
    expect(library.update).toHaveBeenCalledTimes(2);
    expect(library.writePdfInfo).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent("Updated 2 papers.");
  });

  it("puts the PDF with the paper that was there already", async () => {
    library.importPdfs.mockResolvedValue([added("AAAA2222")]);
    library.matchOnline.mockResolvedValue(match({ duplicateId: "DDDD2222" }));
    await open();
    await click("Add PDFs");
    expect(panel().getByText(/You already have this paper/)).toBeVisible();
    await click("Add the PDF to it");
    expect(library.mergeItems).toHaveBeenCalledWith("DDDD2222", ["AAAA2222"]);
  });

  it("says when nothing was found, and tries again after a failure", async () => {
    library.importPdfs.mockResolvedValue([added("AAAA2222", "Begun.pdf")]);
    library.matchOnline.mockRejectedValueOnce(new Error("You are offline."));
    facts.mockResolvedValue({ titles: ["Printed title"], text: "" });
    await open();
    await click("Add PDFs");
    expect(panel().getByText("You are offline.")).toBeVisible();
    library.matchOnline.mockResolvedValue(null);
    await click("Try again");
    expect(panel().getByText(/Not found online/)).toHaveTextContent("Printed title");
    await click("Use that title");
    expect(library.update).toHaveBeenCalledWith("AAAA2222", { title: "Printed title" });
    fireEvent.click(row("Finished"));
    await click("Check online");
    await click("Close");
    expect(library.regenerateKey).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("region", { name: "Papers checked online" })).toBeNull();
  });
});
