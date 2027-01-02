import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PdfDiffView } from "./PdfDiffView";

const loader = vi.hoisted(() => ({ loadPdfForDiff: vi.fn() }));
vi.mock("../features/pdfDiff/loadPdfForDiff", () => loader);

const observers: { near: (value: boolean) => void; stopped: boolean }[] = [];
const getPage = vi.fn();
beforeEach(() => {
  observers.length = 0;
  getPage.mockReset();
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      entry;
      constructor(report: (entries: { isIntersecting: boolean }[]) => void) {
        this.entry = {
          near: (value: boolean) => report([{ isIntersecting: value }]),
          stopped: false,
        };
        observers.push(this.entry);
      }
      observe() {}
      disconnect() {
        this.entry.stopped = true;
      }
    },
  );
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(500);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as never);
  loader.loadPdfForDiff.mockImplementation(async () => ({
    document: { numPages: 1, destroy: vi.fn(async () => undefined), getPage },
    words: [],
    pageSizes: [{ width: 600, height: 800 }],
  }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const open = () =>
  render(
    <PdfDiffView
      title="main.pdf"
      original={{ label: "HEAD", data: new Uint8Array([1]) }}
      modified={{ label: "Working Tree", data: new Uint8Array([2]) }}
      onClose={vi.fn()}
    />,
  );
const pageThat = (promise: () => Promise<void>) =>
  getPage.mockImplementation(async () => ({
    getViewport: ({ scale }: { scale: number }) => ({
      width: 600 * scale,
      height: 800 * scale,
    }),
    render: () => ({ promise: promise(), cancel: vi.fn() }),
  }));

it("draws a page only once it comes near the window", async () => {
  pageThat(async () => undefined);
  const view = open();
  await waitFor(() => expect(observers.length).toBeGreaterThan(0));
  expect(getPage).not.toHaveBeenCalled();
  act(() => observers.forEach((observer) => observer.near(true)));
  await waitFor(() => expect(getPage).toHaveBeenCalledWith(1));
  view.unmount();
  expect(observers.every((observer) => observer.stopped)).toBe(true);
});

it("stays open when one page cannot be drawn", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  pageThat(() => Promise.reject(new Error("bad font")));
  open();
  await waitFor(() => expect(observers.length).toBeGreaterThan(0));
  act(() => observers.forEach((observer) => observer.near(true)));
  await waitFor(() =>
    expect(warn).toHaveBeenCalledWith(
      "PDF compare: page render failed",
      expect.objectContaining({ message: "bad font" }),
    ),
  );
  expect(screen.getByText("Working Tree")).toBeInTheDocument();
});

it("says nothing about a drawing that was only cancelled", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const cancelled = Object.assign(new Error("stop"), {
    name: "RenderingCancelledException",
  });
  pageThat(() => Promise.reject(cancelled));
  open();
  await waitFor(() => expect(observers.length).toBeGreaterThan(0));
  act(() => observers.forEach((observer) => observer.near(true)));
  await waitFor(() => expect(getPage).toHaveBeenCalled());
  await act(async () => undefined);
  expect(warn).not.toHaveBeenCalled();
});
