/* eslint-disable @typescript-eslint/no-explicit-any */
// Review threads when the file, the project or the place is gone.
import { act, cleanup, renderHook } from "@testing-library/react";
import * as monaco from "monaco-editor";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultAiConfig } from "../features/ai/aiConfig";
import { defaultNextEditConfig } from "../features/editor/nextEdit/nextEditTypes";
import type { AppCtx13 } from "./appContext";
import { editorHarness } from "./__tests__/editorHarness";
import { useAppReviewActions } from "./useAppReviewActions";

const thread = {
  id: "thread",
  filePath: "main.tex",
  selection: {
    startLine: 1,
    startColumn: 1,
    endLine: 1,
    endColumn: 9,
    text: "Reviewed",
  },
  comments: [],
};
const point = { page: 1, x: 3, y: 4, word: "text" } as any;
const api = { readFile: vi.fn(), backwardSyncTex: vi.fn() };

function setup(overrides: Record<string, any> = {}) {
  const { editor, document } = editorHarness("Reviewed text here.\n\nMore.");
  const values: Record<string, any> = {
    activeBookmarkLines: [],
    aiConfig: defaultAiConfig,
    aiIsDesktop: false,
    allProjectEntries: [{ ...document, type: "file" }],
    nextEditConfig: defaultNextEditConfig,
    settings: { intelligentCompletion: false },
    mode: "author",
    reviewChats: [thread],
    rebuttalItems: [],
    compile: vi.fn(async () => undefined),
    openDocument: vi.fn(async () => undefined),
    activePathRef: { current: document.path },
    documentsRef: { current: [{ ...document, savedContent: document.content }] },
    editorRef: { current: editor },
    projectIdRef: { current: "p" },
    pdfPathRef: { current: "/p/main.pdf" },
    editorActionDisposablesRef: { current: [] },
    editorBlameDisposablesRef: { current: [] },
    blameHoverDisposablesRef: { current: [] },
    ...overrides,
    then: undefined,
  };
  const ctx: any = new Proxy(values, {
    get: (target, name: string) =>
      name in target
        ? target[name]
        : (target[name] = name.endsWith("Ref") ? { current: null } : vi.fn()),
  });
  return { ctx, ...renderHook(() => useAppReviewActions(ctx as AppCtx13)) };
}
/** Everything the person was told, in the status bar or a warning. */
const told = (ctx: any) =>
  JSON.stringify([
    ...ctx.setStatusMessage.mock.calls,
    ...vi.mocked(window.alert).mock.calls,
    ...(ctx.setSelectionWarning?.mock?.calls ?? []),
    ...(ctx.setNotice?.mock?.calls ?? []),
  ]);

beforeEach(() => {
  vi.spyOn(window, "alert").mockImplementation(() => undefined);
  vi.spyOn(window, "confirm").mockReturnValue(false);
  api.readFile.mockReset();
  api.backwardSyncTex
    .mockReset()
    .mockResolvedValue({ file: "main.tex", line: 1, column: 1 });
  window.latexdo = api as unknown as typeof window.latexdo;
});
afterEach(() => {
  cleanup();
  for (const model of monaco.editor.getModels()) model.dispose();
  vi.restoreAllMocks();
});

describe("a review from a click in the PDF", () => {
  const add = async (overrides = {}) => {
    const h = setup(overrides);
    await act(() => h.result.current.handleAddPdfReview(point));
    return h.ctx;
  };

  it("needs a compiled PDF", async () => {
    const ctx = await add({ pdfPathRef: { current: "" } });
    expect(told(ctx)).toContain("Compile the document before adding a PDF review");
    expect(ctx.setReviewChats).not.toHaveBeenCalled();
  });

  it("is not added to a file that left the project", async () => {
    const ctx = await add({ allProjectEntries: [] });
    expect(told(ctx)).toContain("no longer in the project");
    expect(ctx.setReviewChats).not.toHaveBeenCalled();
  });

  it("is not attached to an empty line", async () => {
    api.backwardSyncTex.mockResolvedValue({ file: "main.tex", line: 2, column: 1 });
    expect((await add()).setReviewChats).not.toHaveBeenCalled();
  });

  it("is dropped when another project was opened meanwhile", async () => {
    const h = setup();
    api.backwardSyncTex.mockImplementation(async () => {
      h.ctx.projectIdRef.current = "other";
      return { file: "main.tex", line: 1, column: 1 };
    });
    await act(() => h.result.current.handleAddPdfReview(point));
    expect(h.ctx.setReviewChats).not.toHaveBeenCalled();
  });

  it("does not throw when the lookup fails", async () => {
    api.backwardSyncTex.mockRejectedValue(new Error("broken"));
    expect((await add()).setReviewChats).not.toHaveBeenCalled();
  });
});

describe("deleting a thread that is written in the source", () => {
  const inserted = { ...thread, insertedInTex: true };
  const remove = async (overrides: Record<string, any>) => {
    vi.mocked(window.confirm).mockReturnValueOnce(true).mockReturnValueOnce(false);
    const h = setup({ reviewChats: [inserted], ...overrides });
    await act(() => h.result.current.handleDeleteReviewChat("thread"));
    return h.ctx;
  };

  it.each([
    [
      "no project is open",
      { projectIdRef: { current: "" } },
      "No project open. Could not remove review markup.",
    ],
    [
      "the file cannot be read",
      { documentsRef: { current: [] } },
      "Could not read the file for this review thread.",
    ],
  ])("keeps it when %s", async (_, overrides, reason) => {
    api.readFile.mockRejectedValue(new Error("gone"));
    const ctx = await remove(overrides);
    expect(told(ctx)).toContain(reason);
    expect(ctx.setReviewChats).not.toHaveBeenCalled();
  });

  it("does nothing for a thread that is already gone", async () => {
    vi.mocked(window.confirm).mockReturnValue(true);
    const h = setup({ reviewChats: [] });
    await act(() => h.result.current.handleDeleteReviewChat("thread"));
    expect(h.ctx.setReviewChats).not.toHaveBeenCalled();
  });
});

describe("without an editor or a project", () => {
  it("adds no answer block and inserts no comment", async () => {
    const h = setup({ editorRef: { current: null }, projectIdRef: { current: "" } });
    act(() => h.result.current.handleAddRebuttalToSource());
    expect(told(h.ctx)).toContain("Open a TeX file before adding a rebuttal block");
    await act(() => h.result.current.handleInsertReviewChatIntoTex(thread as any));
    expect(told(h.ctx)).toContain("No project open.");
    expect(h.ctx.setReviewChats).not.toHaveBeenCalled();
  });
});
