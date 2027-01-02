/* eslint-disable @typescript-eslint/no-explicit-any */
// Drawing only the pages in view, and pages that cannot be drawn.
import { act, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PdfPreview from "./PdfPreview";

const pdf = vi.hoisted(() => ({ page: null as any }));
vi.mock("pdfjs-dist", () => ({
  GlobalWorkerOptions: {},
  TextLayer: class {
    render = async () => undefined;
    cancel = () => undefined;
  },
  getDocument: () => ({
    promise: Promise.resolve({
      numPages: 2,
      destroy: async () => undefined,
      getPage: async () => pdf.page,
    }),
    destroy: async () => undefined,
  }),
}));
vi.mock("pdfjs-dist/build/pdf.worker.min.mjs?url", () => ({ default: "worker.js" }));

let watchers: {
  element?: Element;
  report: (near: boolean) => void;
  stopped: boolean;
}[];
const draw = vi.fn();
beforeEach(() => {
  watchers = [];
  draw.mockReset().mockReturnValue({ promise: Promise.resolve(), cancel: vi.fn() });
  pdf.page = {
    getViewport: () => ({ width: 100, height: 200 }),
    getTextContent: async () => ({ items: [] }),
    render: draw,
  };
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      watcher: (typeof watchers)[number];
      constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
        this.watcher = {
          report: (near) => callback([{ isIntersecting: near }]),
          stopped: false,
        };
        watchers.push(this.watcher);
      }
      observe(element: Element) {
        this.watcher.element = element;
      }
      disconnect() {
        this.watcher.stopped = true;
      }
    },
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as never);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
const open = () =>
  render(
    <PdfPreview
      data={new Uint8Array([1])}
      scale={100}
      target={null}
      onNavigate={vi.fn()}
    />,
  );
const pages = async () => {
  await waitFor(() => expect(watchers.length).toBeGreaterThanOrEqual(2));
  return watchers;
};

describe("a long PDF", () => {
  it("draws the page in view, and frees it once it is far away", async () => {
    const view = open();
    const [first] = await pages();
    await act(async () => undefined);
    expect(draw).not.toHaveBeenCalled();
    act(() => first.report(true));
    await waitFor(() => expect(draw).toHaveBeenCalledTimes(1));
    const canvas = first.element!.querySelector("canvas")!;
    await waitFor(() => expect(canvas.width).toBe(100));
    act(() => first.report(false));
    await waitFor(() => expect(canvas.width).toBe(0));
    expect((first.element as HTMLElement).style.height).toBe("200px");
    view.unmount();
    expect(watchers.every((watcher) => watcher.stopped)).toBe(true);
  });
});

describe("a page that cannot be drawn", () => {
  const show = async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const view = open();
    const [first] = await pages();
    act(() => first.report(true));
    return { errors, view };
  };

  it("leaves the other pages on screen", async () => {
    draw.mockImplementation(() => ({
      promise: Promise.reject(new Error("bad image")),
      cancel: vi.fn(),
    }));
    const { errors, view } = await show();
    await waitFor(() =>
      expect(errors).toHaveBeenCalledWith(
        "Could not render PDF page 1",
        expect.objectContaining({ message: "bad image" }),
      ),
    );
    expect(view.container.querySelectorAll(".pdf-page")).toHaveLength(2);
  });

  it("reports a missing drawing surface", async () => {
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(null);
    const { errors } = await show();
    await waitFor(() =>
      expect(errors).toHaveBeenCalledWith(
        "Could not render PDF page 1",
        expect.objectContaining({
          message: "Could not create the PDF canvas context.",
        }),
      ),
    );
  });

  it("does not call zooming away an error", async () => {
    draw.mockImplementation(() => ({
      promise: Promise.reject(
        Object.assign(new Error("x"), { name: "RenderingCancelledException" }),
      ),
      cancel: vi.fn(),
    }));
    const { errors } = await show();
    await waitFor(() => expect(draw).toHaveBeenCalled());
    await act(async () => undefined);
    expect(errors).not.toHaveBeenCalledWith(
      expect.stringContaining("Could not render"),
      expect.anything(),
    );
  });
});
