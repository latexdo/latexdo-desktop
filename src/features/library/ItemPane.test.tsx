import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sanitizeItem } from "../../../electron/library/store";
import type { Collection, Item } from "../../../electron/library/types";
import { ItemPane } from "./ItemPane";

const names = [
  "update",
  "trash",
  "regenerateKey",
  "exportText",
  "findPdf",
  "keepPdfCopy",
  "addPdfLink",
  "attachFiles",
  "removeAttachment",
  "openAttachment",
  "revealAttachment",
  "setFinished",
  "writePdfInfo",
  "commentsText",
] as const;
const library = Object.fromEntries(names.map((name) => [name, vi.fn()])) as Record<
  (typeof names)[number],
  ReturnType<typeof vi.fn>
>;
const openExternalUrl = vi.fn();
const writeText = vi.fn();
const onProblem = vi.fn();
const onToast = vi.fn();

const collections = [
  { id: "CCCC2222", name: "Thesis", parentId: null, libraryId: "MAIN2222" },
  { id: "DDDD2222", name: "Course", parentId: null, libraryId: "MAIN2222" },
] as Collection[];
const base = {
  id: "AAAA2222",
  type: "article-journal",
  title: "Deep learning",
  citationKey: "lecun2015",
  date: "2015",
  doi: "10.1038/nature14539",
  creators: [
    { role: "author", family: "LeCun", given: "Yann" },
    { role: "author", family: "", given: "", literal: "The Lab" },
  ],
  tags: ["deep"],
  collections: ["CCCC2222"],
};
const link = {
  id: "LLLL2222",
  kind: "link",
  title: "PDF online",
  url: "https://example.org/a.pdf",
  source: "oa",
  version: "acceptedVersion",
  addedAt: "2026-01-01T00:00:00.000Z",
};
const stored = {
  id: "SSSS2222",
  kind: "stored",
  title: "PDF kept",
  path: "AAAA2222/a.pdf",
  size: 2048,
  source: "user",
  addedAt: "2026-01-01T00:00:00.000Z",
};

const onRead = vi.fn();
const onCheck = vi.fn();
const onMoveTo = vi.fn();
const shared = {
  libraries: [
    { id: "MAIN2222", name: "My library" },
    { id: "WWWW2222", name: "Work" },
  ],
  onRead,
  onCheck,
  onMoveTo,
};

function show(
  changes: object = {},
  props: Partial<React.ComponentProps<typeof ItemPane>> = {},
) {
  const item = sanitizeItem({ ...base, ...changes })!;
  const view = render(
    <ItemPane
      item={item}
      collections={collections}
      {...shared}
      inTrash={false}
      onProblem={onProblem}
      onToast={onToast}
      {...props}
    />,
  );
  return { item, ...view };
}
const click = (name: string | RegExp) =>
  act(async () => void fireEvent.click(screen.getByRole("button", { name })));
const edit = (element: Element, value: string) =>
  act(async () => {
    fireEvent.change(element, { target: { value } });
    fireEvent.blur(element);
  });
const saved = () => library.update.mock.lastCall?.[1];

beforeEach(() => {
  vi.clearAllMocks();
  for (const name of names) library[name].mockReset().mockResolvedValue(undefined);
  writeText.mockResolvedValue(undefined);
  openExternalUrl.mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  window.latexdo = { library, openExternalUrl } as unknown as typeof window.latexdo;
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the details of a reference", () => {
  it("keeps a part folded for the next item", async () => {
    const { unmount } = show();
    const files = () =>
      screen
        .getByRole("heading", { name: "PDF and files", hidden: true })
        .closest("details")!;
    expect(files().open).toBe(true);
    await act(async () => {
      files().open = false;
      fireEvent(files(), new Event("toggle"));
    });
    unmount();
    show();
    expect(files().open).toBe(false);
    localStorage.clear();
  });

  it("saves a field when it is left, and only when it changed", async () => {
    show();
    const title = screen.getByLabelText("Title");
    fireEvent.blur(title);
    expect(library.update).not.toHaveBeenCalled();
    fireEvent.change(title, { target: { value: "Deeper learning" } });
    await act(async () => void fireEvent.keyDown(title, { key: "Enter" }));
    expect(library.update).toHaveBeenLastCalledWith("AAAA2222", {
      title: "Deeper learning",
    });
    const journal = screen.getByLabelText("Journal");
    fireEvent.change(journal, { target: { value: "Nature" } });
    fireEvent.keyDown(journal, { key: "Escape" });
    expect(journal).toHaveValue("");
    fireEvent.change(journal, { target: { value: "Nature" } });
    await act(async () => void fireEvent.keyDown(journal, { key: "Enter" }));
    expect(saved()).toEqual({ containerTitle: "Nature" });
    await act(async () => {
      fireEvent.change(screen.getByLabelText("Item type"), {
        target: { value: "book" },
      });
    });
    expect(saved()).toEqual({ type: "book" });
  });

  it("shows a value that changed elsewhere", () => {
    const { item, rerender } = show();
    rerender(
      <ItemPane
        item={{ ...item, title: "Renamed", citationKey: "new2015" }}
        collections={collections}
        {...shared}
        inTrash={false}
        onProblem={onProblem}
        onToast={onToast}
      />,
    );
    expect(screen.getByLabelText("Title")).toHaveValue("Renamed");
    expect(screen.getByLabelText("Citation key")).toHaveValue("new2015");
  });

  it.each([
    ["book", ["Series", "Edition", "ISBN"]],
    ["thesis", ["University", "Place"]],
    ["report", ["Institution", "Number"]],
    ["webpage", ["Website"]],
  ])("offers the fields of a %s", (type, labels) => {
    show({ type });
    for (const label of labels) expect(screen.getByLabelText(label)).toBeVisible();
    expect(screen.queryByLabelText("ISSN")).toBeNull();
  });

  it("keeps what is being typed when the name beside it was just saved", () => {
    const { item, rerender } = show();
    const given = screen.getByLabelText("Given name");
    given.focus();
    fireEvent.change(given, { target: { value: "Yann A." } });
    const [first, ...rest] = item.creators;
    rerender(
      <ItemPane
        item={{ ...item, creators: [{ ...first, family: "Le Cun" }, ...rest] }}
        collections={collections}
        {...shared}
        inTrash={false}
        onProblem={onProblem}
        onToast={onToast}
      />,
    );
    expect(screen.getByLabelText("Family name")).toHaveValue("Le Cun");
    expect(screen.getByLabelText("Given name")).toHaveValue("Yann A.");
    expect(screen.getByLabelText("Given name")).toHaveFocus();
  });

  it("edits the people behind it", async () => {
    show();
    await edit(screen.getByLabelText("Family name"), "Le Cun");
    expect(saved().creators[0].family).toBe("Le Cun");
    await edit(screen.getByLabelText("Given name"), "Y.");
    expect(saved().creators[0].given).toBe("Y.");
    await edit(screen.getByLabelText("Name"), "The Other Lab");
    expect(saved().creators[1].literal).toBe("The Other Lab");
    await act(async () => {
      fireEvent.change(screen.getAllByLabelText("Role")[0], {
        target: { value: "editor" },
      });
    });
    expect(saved().creators[0].role).toBe("editor");
    await click("Remove Yann LeCun");
    expect(saved().creators).toHaveLength(1);
    await click("Add a person");
    expect(saved().creators).toHaveLength(3);
    await click("Add an organisation");
    expect(saved().creators[2].literal).toBe("Organisation");
  });

  it("changes the key, copies the reference and cites it", async () => {
    const onCite = vi.fn().mockResolvedValue(undefined);
    library.exportText.mockResolvedValue("@article{lecun2015}");
    const { item } = show({}, { onCite });
    const key = screen.getByLabelText("Citation key");
    fireEvent.change(key, { target: { value: "x" } });
    fireEvent.keyDown(key, { key: "Escape" });
    expect(key).toHaveValue("lecun2015");
    await edit(key, "deep2015");
    expect(saved()).toEqual({ citationKey: "deep2015" });
    await click("Regenerate the citation key");
    expect(library.regenerateKey).toHaveBeenCalledWith("AAAA2222");
    await click("\\cite");
    expect(writeText).toHaveBeenLastCalledWith("\\cite{lecun2015}");
    await click("BibTeX");
    expect(writeText).toHaveBeenLastCalledWith("@article{lecun2015}");
    await click("Reference");
    expect(writeText.mock.lastCall![0]).toContain("Deep learning.");
    expect(onToast).toHaveBeenLastCalledWith("Copied the reference.");
    await click("Cite in paper");
    expect(onCite).toHaveBeenCalledWith([item]);
    onCite.mockRejectedValue(new Error("Open a .tex file first."));
    await click("Cite in paper");
    expect(onProblem).toHaveBeenLastCalledWith("Open a .tex file first.");
  });

  it("opens, keeps, shows and removes its PDFs", async () => {
    show({ attachments: [link, stored] });
    expect(screen.getByText(/accepted manuscript/)).toBeVisible();
    expect(screen.getByText(/2\.0 KB/)).toBeVisible();
    await click("PDF online");
    expect(library.openAttachment).toHaveBeenCalledWith("AAAA2222", "LLLL2222");
    await click("Download a copy into the library");
    expect(library.keepPdfCopy).toHaveBeenCalledWith("AAAA2222", "LLLL2222");
    expect(onToast).toHaveBeenCalledWith("The PDF is now kept in the library.");
    await click("Show the file in its folder");
    expect(library.revealAttachment).toHaveBeenCalledWith("AAAA2222", "SSSS2222");
    await click("Remove PDF online");
    expect(library.removeAttachment).toHaveBeenCalledWith("AAAA2222", "LLLL2222");
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    await click("Remove PDF kept");
    expect(library.removeAttachment).toHaveBeenCalledTimes(1);
    confirm.mockReturnValue(true);
    await click("Remove PDF kept");
    expect(library.removeAttachment).toHaveBeenLastCalledWith("AAAA2222", "SSSS2222");
  });

  it("looks for a PDF and says where it looked", async () => {
    show();
    library.findPdf.mockResolvedValueOnce({ found: true, tried: [] });
    await click("Find PDF");
    expect(onToast).toHaveBeenCalledWith("PDF found and attached.");
    library.findPdf.mockResolvedValueOnce({ found: false, tried: ["https://a.org"] });
    await click("Find PDF");
    expect(screen.getByText("Tried 1 place")).toBeVisible();
    library.findPdf.mockResolvedValueOnce({ found: false, tried: [] });
    await click("Find PDF");
    expect(screen.getByText(/has no DOI, arXiv ID or address/)).toBeVisible();
  });

  it("takes a link, a chosen file or a dropped one", async () => {
    const { container } = show();
    await click("Add a link");
    const address = screen.getByLabelText("Address of the PDF");
    fireEvent.change(address, { target: { value: "example.org" } });
    expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();
    fireEvent.change(address, { target: { value: "https://example.org/b.pdf" } });
    await click("Add");
    expect(library.addPdfLink).toHaveBeenCalledWith(
      "AAAA2222",
      "https://example.org/b.pdf",
    );
    expect(screen.queryByLabelText("Address of the PDF")).toBeNull();
    await click("Save my PDF here");
    expect(library.attachFiles).toHaveBeenLastCalledWith("AAAA2222", "stored");
    await click("Link a file");
    expect(library.attachFiles).toHaveBeenLastCalledWith("AAAA2222", "file");

    const pane = container.firstElementChild!;
    const files = [new File(["%PDF"], "a.pdf")];
    const dataTransfer = { types: ["Files"], files, dropEffect: "" };
    fireEvent.dragOver(pane, { dataTransfer });
    expect(pane).toHaveClass("reflib-dragging");
    fireEvent.dragLeave(pane);
    expect(pane).not.toHaveClass("reflib-dragging");
    library.attachFiles.mockResolvedValue(1);
    await act(async () => void fireEvent.drop(pane, { dataTransfer }));
    expect(library.attachFiles).toHaveBeenLastCalledWith("AAAA2222", "stored", files);
    expect(onToast).toHaveBeenLastCalledWith("Kept 1 file in the library.");
  });

  it("changes tags and collections, and opens the publisher's page", async () => {
    show();
    const tag = screen.getByLabelText("Add a tag");
    fireEvent.change(tag, { target: { value: "vision, , nets" } });
    await act(async () => void fireEvent.submit(tag));
    expect(saved()).toEqual({ tags: ["deep", "vision", "nets"] });
    await click("Remove the tag deep");
    expect(saved()).toEqual({ tags: [] });
    await act(async () => {
      fireEvent.change(screen.getByLabelText("Add to a collection"), {
        target: { value: "DDDD2222" },
      });
    });
    expect(saved()).toEqual({ collections: ["CCCC2222", "DDDD2222"] });
    await click("Remove from Thesis");
    expect(saved()).toEqual({ collections: [] });
    await click(/Publisher's page/);
    expect(openExternalUrl).toHaveBeenCalledWith("https://doi.org/10.1038/nature14539");
  });

  it("goes to the trash, where it can only be restored", async () => {
    const { unmount } = show();
    await click("Move to trash");
    expect(library.trash).toHaveBeenLastCalledWith(["AAAA2222"]);
    unmount();
    const { container } = show({ deleted: true }, { inTrash: true, onCite: vi.fn() });
    expect(screen.getByLabelText("Title")).toBeDisabled();
    expect(
      within(container).queryByRole("button", { name: "Cite in paper" }),
    ).toBeNull();
    fireEvent.drop(container.firstElementChild!, { dataTransfer: { files: [{}] } });
    expect(library.attachFiles).not.toHaveBeenCalled();
    await click("Restore");
    expect(library.trash).toHaveBeenLastCalledWith(["AAAA2222"], false);
  });
});

describe("reading and checking a reference", () => {
  const pdf = { ...stored, contentType: "application/pdf" };
  const button = (name: string | RegExp) => screen.getByRole("button", { name });
  const press = (name: string | RegExp) =>
    act(async () => void fireEvent.click(button(name)));

  it("reads, marks, checks online and writes into the PDF", async () => {
    const { item } = show({ attachments: [pdf] });
    await press("Read");
    expect(onRead).toHaveBeenLastCalledWith(item);
    await press("Read PDF kept");
    expect(onRead).toHaveBeenLastCalledWith(item, "SSSS2222");
    await press("Mark as read");
    expect(library.setFinished).toHaveBeenLastCalledWith(["AAAA2222"], true);
    await press("Check online");
    expect(onCheck).toHaveBeenLastCalledWith(item, "SSSS2222");
    await press("Write the details into the PDF");
    expect(library.writePdfInfo).toHaveBeenLastCalledWith("AAAA2222", "SSSS2222");
    expect(onToast).toHaveBeenLastCalledWith(
      expect.stringMatching(/title and authors/),
    );
    await act(
      async () =>
        void fireEvent.change(screen.getByLabelText("Move to another library"), {
          target: { value: "WWWW2222" },
        }),
    );
    expect(onMoveTo).toHaveBeenCalledWith("WWWW2222");
  });

  it("warns that comments go with the PDF", async () => {
    const confirm = vi.fn().mockReturnValue(false);
    vi.stubGlobal("confirm", confirm);
    show({
      attachments: [pdf],
      annotations: [
        { id: "NNNN2222", attachmentId: "SSSS2222", comment: "Good", page: 1 },
      ],
    });
    expect(screen.getByRole("heading", { name: /1 comment and/ })).toBeVisible();
    await press(/^Remove .*PDF|^Remove$/);
    expect(confirm).toHaveBeenCalledWith(
      expect.stringContaining("Your 1 comment on it is deleted too."),
    );
    expect(library.removeAttachment).not.toHaveBeenCalled();
  });
});
