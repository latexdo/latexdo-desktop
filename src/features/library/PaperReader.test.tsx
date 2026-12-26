import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sanitizeItem } from "../../../electron/library/store";
import type { Item } from "../../../electron/library/types";

let overlays: Array<{ id: string; className?: string }> = [];
vi.mock("../../PdfPreview", () => ({
  default: (props: { scale: number; overlays: typeof overlays }) => {
    overlays = props.overlays;
    return [1, 2, 3].map((page) => (
      <div
        key={page}
        className="pdf-page"
        data-page-number={page}
        style={
          {
            "--scale-factor": String(props.scale / 100),
            height: 1000,
          } as React.CSSProperties
        }
      >
        <div className="textLayer">
          <span>{`Words of page ${page}`}</span>
        </div>
      </div>
    ));
  },
}));
import { PaperReader } from "./PaperReader";
import { secondsPerPage } from "./readingSignals";

const library = {
  readPdf: vi.fn(),
  saveReading: vi.fn(),
  setFinished: vi.fn(),
  saveAnnotation: vi.fn(),
  deleteAnnotation: vi.fn(),
  commentsText: vi.fn(),
  commentsFile: vi.fn(),
};
const onToast = vi.fn();
const onClose = vi.fn();
const onThemeChange = vi.fn();
const writeText = vi.fn();
const pageHeight = 1000;

const paper = (reading?: object, changes: object = {}): Item =>
  sanitizeItem({
    id: "AAAA2222",
    title: "Graphs",
    date: "2020",
    creators: [{ role: "author", family: "Doe", given: "Ada" }],
    attachments: [
      {
        id: "SSSS2222",
        kind: "stored",
        title: "PDF",
        path: "AAAA2222/a.pdf",
        contentType: "application/pdf",
        reading,
      },
    ],
    ...changes,
  })!;
const note = (id: string, page: number, changes: object = {}) => ({
  id,
  attachmentId: "SSSS2222",
  page,
  color: "yellow",
  quote: `Quote ${id[0]}`,
  comment: "",
  rects: [{ x: 0.1, y: 0.1, width: 0.5, height: 0.1 }],
  createdAt: "2026-01-01T00:00:00.000Z",
  modifiedAt: "2026-01-01T00:00:00.000Z",
  ...changes,
});
const wait = (ms: number) =>
  act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const click = (name: string | RegExp) =>
  act(async () => void fireEvent.click(button(name)));
const pdf = () => screen.getByLabelText("PDF");
const lastSaved = () => library.saveReading.mock.lastCall?.[2];
async function scrollTo(top: number) {
  pdf().scrollTop = top;
  await act(async () => void fireEvent.scroll(pdf()));
}
async function show(item = paper(), active = true) {
  const node = (value: Item) => (
    <PaperReader
      item={value}
      attachmentId="SSSS2222"
      active={active}
      theme="original"
      onThemeChange={onThemeChange}
      onClose={onClose}
      onToast={onToast}
    />
  );
  const view = render(node(item));
  await wait(0);
  await wait(200);
  return { ...view, update: (value: Item) => view.rerender(node(value)) };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  for (const mock of Object.values(library))
    mock.mockReset().mockResolvedValue(undefined);
  library.readPdf.mockResolvedValue(new Uint8Array([1]));
  library.saveAnnotation.mockImplementation(async (_id, value) => ({
    id: "NEWW2222",
    ...value,
  }));
  writeText.mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  // A window of one page's height over three pages, that stops at its ends.
  const tops = new WeakMap<Element, number>();
  vi.spyOn(Element.prototype, "scrollTop", "get").mockImplementation(function (
    this: Element,
  ) {
    return tops.get(this) ?? 0;
  });
  vi.spyOn(Element.prototype, "scrollTop", "set").mockImplementation(function (
    this: Element,
    value: number,
  ) {
    tops.set(this, Math.min(2 * pageHeight, Math.max(0, value)));
  });
  vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(pageHeight);
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
    this: Element,
  ) {
    const page = this.closest<HTMLElement>(".pdf-page");
    const top = page
      ? (Number(page.dataset.pageNumber) - 1) * pageHeight - pdf().scrollTop
      : 0;
    return new DOMRect(0, top, 800, pageHeight);
  });
  window.latexdo = { library } as unknown as typeof window.latexdo;
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("the place in a paper", () => {
  it("opens where the person stopped, and saves where they get to", async () => {
    const view = await show(paper({ page: 2, offset: 0.6, pages: 3, seen: [1] }));
    expect(library.readPdf).toHaveBeenCalledWith("AAAA2222", "SSSS2222");
    // 60% down page 2 stands on the reading line, a third down the window.
    expect(pdf().scrollTop).toBeCloseTo(1000 + 600 - 350);
    expect(screen.getByLabelText("Page")).toHaveValue("2");
    expect(button(/^Page 1, read/)).toBeVisible();
    await scrollTo(2000);
    await wait(1100);
    expect(library.saveReading).toHaveBeenLastCalledWith("AAAA2222", "SSSS2222", {
      page: 3,
      offset: 0.35,
      pages: 3,
      seen: [1],
    });
    // The last move is not lost when the reader closes at once.
    await scrollTo(0);
    view.unmount();
    expect(lastSaved()).toMatchObject({ page: 1 });
  });

  it("does not count time while nobody is there", async () => {
    await show(paper({ page: 1, offset: 0, pages: 3, seen: [1] }));
    await wait(130_000);
    await scrollTo(1000);
    await wait(8000);
    expect(screen.getByText("33% read")).toBeVisible();
    fireEvent.wheel(window);
    await wait(secondsPerPage * 1000 + 100);
    expect(screen.getByText("67% read")).toBeVisible();
  });

  it("says when it marked the paper as read, and can take it back", async () => {
    const reading = { page: 3, offset: 0, pages: 3, seen: [1, 2, 3] };
    const view = await show(paper(reading));
    view.update({ ...paper(reading), finishedAt: "2026-01-02T00:00:00.000Z" });
    await wait(0);
    expect(onToast).toHaveBeenCalledWith(
      expect.stringContaining("marked as read"),
      expect.any(Function),
    );
    await act(async () => void onToast.mock.lastCall![1]());
    expect(library.setFinished).toHaveBeenCalledWith(["AAAA2222"], false);
    onToast.mockClear();
    // Asked for by hand: nothing to announce.
    view.update(paper(reading));
    await wait(0);
    await click("Mark as read");
    view.update({ ...paper(reading), finishedAt: "2026-01-02T00:00:00.000Z" });
    await wait(0);
    expect(onToast).not.toHaveBeenCalled();
  });

  it("counts a page as read only after a while on the screen", async () => {
    await show();
    expect(screen.getByText("0% read")).toBeVisible();
    await wait(secondsPerPage * 1000 + 100);
    expect(screen.getByText("33% read")).toBeVisible();
    // Flying over page 2 does not count.
    await scrollTo(1000);
    await wait(1000);
    await scrollTo(2000);
    await wait(secondsPerPage * 1000 + 100);
    expect(screen.getByText("67% read")).toBeVisible();
    await wait(1100);
    expect(lastSaved()).toMatchObject({ seen: [1, 3] });
  });

  it("does not count time while another page of the app is shown", async () => {
    await show(paper(), false);
    await wait(10_000);
    expect(screen.getByText("0% read")).toBeVisible();
  });

  it("opens as wide as there is room for", async () => {
    // Pages are 800 wide at 110%.
    const width = vi
      .spyOn(Element.prototype, "clientWidth", "get")
      .mockReturnValue(600);
    await show();
    await wait(200);
    expect(
      document
        .querySelector<HTMLElement>(".pdf-page")!
        .style.getPropertyValue("--scale-factor"),
    ).toBe("0.7");
    width.mockReturnValue(5000);
    // Only once: a zoom chosen later is kept.
    await click("Larger");
    await wait(200);
    expect(
      document
        .querySelector<HTMLElement>(".pdf-page")!
        .style.getPropertyValue("--scale-factor"),
    ).toBe("0.8");
  });

  it("goes to a page from the trail or by number, and zooms without losing it", async () => {
    await show();
    await click("Page 3");
    expect(pdf().scrollTop).toBe(2000 - 12);
    const field = screen.getByLabelText("Page");
    fireEvent.change(field, { target: { value: "2" } });
    fireEvent.submit(field);
    expect(pdf().scrollTop).toBe(1000 - 12);
    fireEvent.change(field, { target: { value: "99" } });
    fireEvent.submit(field);
    expect(pdf().scrollTop).toBe(1000 - 12);
    await act(async () => void fireEvent.scroll(pdf()));
    await click("Larger");
    await wait(200);
    expect(pdf().scrollTop).toBeCloseTo(1000 - 12);
    await click("Smaller");
    await wait(200);
    expect(screen.getByLabelText("Page")).toHaveValue("2");
  });

  it("is marked as read, and started over", async () => {
    const view = await show();
    await click("Mark as read");
    expect(library.setFinished).toHaveBeenLastCalledWith(["AAAA2222"], true);
    view.update(paper(undefined, { finishedAt: "2026-01-02T00:00:00.000Z" }));
    expect(screen.getByText("Read")).toBeVisible();
    await click("Read again");
    expect(library.setFinished).toHaveBeenLastCalledWith(["AAAA2222"], false);
  });

  it("changes the background, closes, and says when the file is missing", async () => {
    library.readPdf.mockRejectedValue(new Error("The file is missing."));
    await show();
    expect(screen.getByRole("alert")).toHaveTextContent("The file is missing.");
    await click("Dismiss");
    expect(screen.queryByRole("alert")).toBeNull();
    await click("Back to the library");
    expect(onClose).toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("PDF reading theme"), {
      target: { value: "dark" },
    });
    expect(onThemeChange).toHaveBeenCalledWith("dark");
  });
});

describe("highlights and comments", () => {
  async function selectText() {
    const text = screen.getByText("Words of page 1").firstChild!;
    const range = document.createRange();
    range.selectNodeContents(text);
    const rects = [new DOMRect(80, 100, 400, 50)];
    range.getClientRects = () => rects as unknown as DOMRectList;
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    fireEvent.mouseUp(pdf());
    await wait(10);
  }

  it("highlights the selected text in a color", async () => {
    await show();
    await selectText();
    await click("Highlight in green");
    expect(library.saveAnnotation).toHaveBeenCalledWith(
      "AAAA2222",
      expect.objectContaining({
        attachmentId: "SSSS2222",
        page: 1,
        color: "green",
        quote: "Words of page 1",
        comment: "",
        rects: [expect.objectContaining({ x: 0.1, y: 0.1, width: 0.5, height: 0.05 })],
      }),
    );
    expect(screen.queryByRole("toolbar")).toBeNull();
  });

  it("comments on the selected text, or copies it", async () => {
    await show();
    await selectText();
    await click("Copy");
    expect(writeText).toHaveBeenCalledWith("Words of page 1");
    await selectText();
    await click("Comment");
    fireEvent.click(button("Pink"));
    const field = screen.getByLabelText("Comment");
    fireEvent.change(field, { target: { value: " Is it so? " } });
    await act(
      async () => void fireEvent.keyDown(field, { key: "Enter", ctrlKey: true }),
    );
    expect(library.saveAnnotation).toHaveBeenCalledWith(
      "AAAA2222",
      expect.objectContaining({ comment: "Is it so?", color: "pink" }),
    );
    await selectText();
    window.getSelection()!.removeAllRanges();
    fireEvent.keyUp(pdf(), { key: "Shift" });
    await wait(10);
    expect(screen.queryByRole("toolbar")).toBeNull();
  });

  it("comments on a page without a selection", async () => {
    await show();
    await click(/Comment on page 1/);
    expect(button("Save")).toBeDisabled();
    const field = screen.getByLabelText("Comment");
    fireEvent.keyDown(field, { key: "Escape" });
    expect(screen.queryByLabelText("Comment")).toBeNull();
    await click(/Comment on page 1/);
    fireEvent.change(screen.getByLabelText("Comment"), { target: { value: "Good" } });
    library.saveAnnotation.mockRejectedValueOnce(new Error("Disk full."));
    await click("Save");
    // What was typed is still there.
    expect(screen.getByRole("alert")).toHaveTextContent("Disk full.");
    expect(screen.getByLabelText("Comment")).toHaveValue("Good");
    await click("Save");
    expect(library.saveAnnotation).toHaveBeenLastCalledWith(
      "AAAA2222",
      expect.objectContaining({ page: 1, quote: "", comment: "Good", rects: [] }),
    );
  });

  it("lists them in reading order, edits, deletes and brings back", async () => {
    const first = note("AAAA3333", 1, { comment: "Why?" });
    await show(
      paper(undefined, {
        annotations: [
          note("BBBB3333", 2, { rects: [] }),
          first,
          note("CCCC3333", 3, { attachmentId: "SSSS2222" }),
        ],
      }),
    );
    expect(overlays.map(({ id }) => id)).toEqual(["AAAA3333", "BBBB3333", "CCCC3333"]);
    expect(button(/^Page 2, has comments/)).toBeVisible();
    await click(/^Go to page 2/);
    expect(pdf().scrollTop).toBe(1000 - 12);
    // A highlight is brought to the reading line, in this paper and no other.
    await click(/^Go to page 3/);
    expect(pdf().scrollTop).toBe(2000 + 100 - 350);
    await click("Edit comment");
    fireEvent.change(screen.getByLabelText("Comment"), {
      target: { value: "Because" },
    });
    await click("Save");
    expect(library.saveAnnotation).toHaveBeenLastCalledWith(
      "AAAA2222",
      expect.objectContaining({ id: "AAAA3333", comment: "Because" }),
    );
    await act(
      async () =>
        void fireEvent.click(screen.getAllByRole("button", { name: "Delete" })[0]),
    );
    expect(library.deleteAnnotation).toHaveBeenCalledWith("AAAA2222", "AAAA3333");
    const [message, undo] = onToast.mock.lastCall!;
    expect(message).toBe("Comment deleted.");
    await undo();
    expect(library.saveAnnotation).toHaveBeenLastCalledWith(
      "AAAA2222",
      expect.objectContaining(first),
    );
  });

  it("shows the one that is clicked in the paper", async () => {
    await show(paper(undefined, { annotations: [note("AAAA3333", 1)] }));
    window.getSelection()!.removeAllRanges();
    await click(/^Comments/);
    expect(screen.queryByRole("complementary", { name: "Comments" })).toBeNull();
    const page = screen.getByText("Words of page 1");
    fireEvent.click(page, { clientX: 200, clientY: 150 });
    expect(screen.getByRole("complementary", { name: "Comments" })).toBeVisible();
    expect(overlays[0].className).toContain("pdf-annotation-focus");
    fireEvent.click(page, { clientX: 700, clientY: 900 });
    expect(overlays[0].className).not.toContain("pdf-annotation-focus");
  });

  it("extracts them to the clipboard or a file", async () => {
    library.commentsText.mockResolvedValue("# Graphs");
    library.commentsFile.mockResolvedValue("/home/Graphs.md");
    await show(paper(undefined, { annotations: [note("AAAA3333", 1)] }));
    const choose = async (name: RegExp) => {
      await click(/Extract comments/);
      await act(
        async () => void fireEvent.click(screen.getByRole("menuitem", { name })),
      );
    };
    await choose(/Copy comments as Markdown/);
    expect(writeText).toHaveBeenCalledWith("# Graphs");
    expect(onToast).toHaveBeenLastCalledWith("Copied 1 comment.");
    await choose(/Save comments as Plain/);
    expect(library.commentsFile).toHaveBeenCalledWith(
      ["AAAA2222"],
      "text",
      "Graphs - comments",
    );
    expect(onToast).toHaveBeenLastCalledWith("Saved /home/Graphs.md");
    library.commentsText.mockRejectedValue(new Error("Nothing there."));
    await choose(/Copy comments as Markdown/);
    expect(onToast).toHaveBeenLastCalledWith("Nothing there.");
  });
});
