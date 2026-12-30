import { getDocument, GlobalWorkerOptions } from "pdfjs-dist";
import { beforeEach, expect, it, vi } from "vitest";
import { readPdfText } from "./pdfText";

vi.mock("pdfjs-dist", () => ({
  GlobalWorkerOptions: { workerSrc: "" },
  getDocument: vi.fn(),
}));
vi.mock("pdfjs-dist/build/pdf.worker.min.mjs?url", () => ({ default: "worker.mjs" }));

const destroy = vi.fn(async () => undefined);
const getPage = vi.fn(async (number: number) => ({
  getViewport: () => ({ width: 612, height: 792 }),
  getAnnotations: async () => [{ url: "https://github.com/a/b" }, {}],
  getTextContent: async () => ({
    items: [
      { str: `Page ${number}`, hasEOL: true },
      { type: "beginMarkedContent" },
      { str: "text", hasEOL: false },
    ],
  }),
}));
const open = (changes: object) =>
  vi.mocked(getDocument).mockReturnValue({
    promise: Promise.resolve({
      numPages: 2,
      getPage,
      getMetadata: async () => ({ info: {} }),
      destroy,
      ...changes,
    }),
  } as never);

beforeEach(() => {
  vi.clearAllMocks();
});

it("reads each page, the paper size and what the file says about itself", async () => {
  open({
    getMetadata: async () => ({
      info: { Author: " Ada ", Title: "  ", IsAcroFormPresent: false },
    }),
  });
  const data = new Uint8Array([1, 2]);
  expect(await readPdfText(data)).toEqual({
    pages: ["Page 1\ntext", "Page 2\ntext"],
    links: ["https://github.com/a/b", "https://github.com/a/b"],
    info: { Author: "Ada" },
    size: { width: 216, height: 279 },
  });
  expect(GlobalWorkerOptions.workerSrc).toBe("worker.mjs");
  // The worker takes its buffer away, so it must not get the caller's.
  const given = vi.mocked(getDocument).mock.lastCall![0] as { data: Uint8Array };
  expect(given.data).toEqual(data);
  expect(given.data).not.toBe(data);
  expect(destroy).toHaveBeenCalledOnce();
});

it("counts the pages of a very long PDF without reading them all", async () => {
  open({
    numPages: 203,
    getMetadata: async () => {
      throw new Error("damaged");
    },
  });
  const { pages, info } = await readPdfText(new Uint8Array([1]));
  expect(pages).toHaveLength(203);
  expect(pages[200]).toBe("");
  expect(getPage).toHaveBeenCalledTimes(200);
  expect(info).toEqual({});
});

it("closes the PDF when a page cannot be read", async () => {
  getPage.mockRejectedValueOnce(new Error("broken page"));
  open({});
  await expect(readPdfText(new Uint8Array([1]))).rejects.toThrow("broken page");
  expect(destroy).toHaveBeenCalledOnce();
});
