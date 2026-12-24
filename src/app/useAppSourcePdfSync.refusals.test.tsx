/* eslint-disable @typescript-eslint/no-explicit-any */
// Jumping between source and PDF when one side is not there.
import { act, cleanup, renderHook } from "@testing-library/react";
import * as monaco from "monaco-editor";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultSettings } from "../features/settings/settings";
import type { AppCtx04 } from "./appContext";
import { setMonaco } from "./appShared";
import { useAppSourcePdfSync } from "./useAppSourcePdfSync";

const doc = (name = "main.tex", content = "hello world") => ({
  name,
  path: `/p/${name}`,
  relativePath: name,
  type: "file",
  kind: "text",
  content,
  savedContent: content,
});
const api = {
  readFile: vi.fn(),
  getLinkedResults: vi.fn(),
  forwardSyncTex: vi.fn(),
  backwardSyncTex: vi.fn(),
};
const point = { page: 1, x: 5, y: 5 } as any;

function setup(overrides: Record<string, any> = {}) {
  const model = {
    uri: monaco.Uri.file("/p/main.tex"),
    getValue: () => "hello world",
    getLineCount: () => 1,
    getLineMaxColumn: () => 12,
    getLineContent: () => "hello world",
    getWordAtPosition: () => ({ word: "hello", startColumn: 1, endColumn: 6 }),
  };
  const editor = {
    getModel: () => model,
    getPosition: vi.fn((): any => ({ lineNumber: 1, column: 2 })),
    getVisibleRanges: vi.fn((): any => [{ startLineNumber: 1, endLineNumber: 1 }]),
    setSelection: vi.fn(),
    revealRangeInCenter: vi.fn(),
    focus: vi.fn(),
    deltaDecorations: vi.fn((_old: string[], next: unknown[]) =>
      next.length ? ["mark"] : [],
    ),
  };
  const values: Record<string, any> = {
    activeDocument: null,
    allProjectEntries: [doc()],
    assistantDiagnostics: [],
    compile: vi.fn(async () => ({ ok: true, pdfPath: "/p/main.pdf" })),
    compileResult: null,
    lastPdfLocation: null,
    openDocument: vi.fn(async () => undefined),
    pdfTarget: null,
    projectEntries: [doc()],
    rootFile: "main.tex",
    settings: { ...defaultSettings },
    activePathRef: { current: "/p/main.tex" },
    backwardSyncRunIdRef: { current: 0 },
    documentsRef: { current: [doc()] },
    editorRef: { current: editor },
    editorScrollSyncRunIdRef: { current: 0 },
    lastEditorScrollSyncKeyRef: { current: "" },
    lastPdfScrollSyncKeyRef: { current: "" },
    pdfDataRef: { current: new Uint8Array([1]) },
    pdfPathRef: { current: "/p/main.pdf" },
    pdfScaleRef: { current: 100 },
    pdfScrollSyncRunIdRef: { current: 0 },
    projectEntriesRef: { current: [doc()] },
    projectIdRef: { current: "p" },
    rootFileRef: { current: "main.tex" },
    sourceSyncDecorationsRef: { current: [] },
    suppressEditorScrollSyncUntilRef: { current: 0 },
    suppressPdfScrollSyncUntilRef: { current: 0 },
    ...overrides,
    then: undefined,
  };
  const ctx: any = new Proxy(values, {
    get: (target, name: string) =>
      name in target
        ? target[name]
        : (target[name] = name.endsWith("Ref") ? { current: null } : vi.fn()),
  });
  const { result } = renderHook(() => useAppSourcePdfSync(ctx as AppCtx04));
  return { ctx, editor, model, result };
}
const flush = () => act(async () => void (await vi.advanceTimersByTimeAsync(1000)));

beforeEach(() => {
  setMonaco(monaco);
  vi.useFakeTimers();
  api.readFile.mockReset().mockResolvedValue("");
  api.getLinkedResults.mockReset().mockResolvedValue(null);
  api.forwardSyncTex.mockReset().mockResolvedValue({ page: 1, x: 1, y: 2 });
  api.backwardSyncTex
    .mockReset()
    .mockResolvedValue({ file: "main.tex", line: 1, column: 2 });
  window.latexdo = api as unknown as typeof window.latexdo;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("showing the cursor in the PDF", () => {
  it("asks for a TeX file when another kind is open", async () => {
    const { ctx, result } = setup({
      activePathRef: { current: "/p/refs.bib" },
      documentsRef: { current: [doc("refs.bib")] },
    });
    await act(() => result.current.handleEditorCursorToPdf());
    expect(ctx.setStatusMessage).toHaveBeenCalledWith(
      "Place the cursor in a TeX file before synchronizing the PDF",
    );
    expect(api.forwardSyncTex).not.toHaveBeenCalled();
  });

  it("shows no old PDF when the paper does not compile", async () => {
    const { ctx, result } = setup({
      compile: vi.fn(async () => ({ ok: false })),
      documentsRef: { current: [{ ...doc(), content: "changed" }] },
    });
    await act(() => result.current.handleEditorCursorToPdf());
    expect(ctx.setStatusMessage).toHaveBeenCalledWith(
      "Compile successfully before synchronizing the PDF",
    );
    expect(ctx.setPdfTarget).not.toHaveBeenCalled();
  });
});

describe("showing a PDF point in the source", () => {
  it("asks for a point first", async () => {
    const { ctx, result } = setup();
    await act(() => result.current.handlePdfPointToSource());
    expect(ctx.setStatusMessage).toHaveBeenCalledWith(
      "Show the editor cursor in the PDF or click a PDF point first",
    );
  });

  it("uses the last clicked point", async () => {
    const { ctx, result } = setup({ lastPdfLocation: point });
    await act(() => result.current.handlePdfPointToSource());
    expect(api.backwardSyncTex).toHaveBeenCalledWith("p", "/p/main.pdf", 1, 5, 5);
    expect(ctx.openDocument).toHaveBeenCalled();
  });

  it("removes the highlight after a moment, also when the editor was closed", async () => {
    const { ctx, editor, result } = setup({
      lastPdfLocation: point,
      sourceSyncClearTimerRef: { current: 99 },
    });
    await act(() => result.current.handlePdfPointToSource());
    await act(async () => void (await vi.advanceTimersByTimeAsync(100)));
    expect(ctx.sourceSyncDecorationsRef.current).toEqual(["mark"]);
    expect(editor.focus).toHaveBeenCalled();
    ctx.editorRef.current = null;
    await act(async () => void (await vi.advanceTimersByTimeAsync(2000)));
    expect(ctx.sourceSyncDecorationsRef.current).toEqual([]);
  });
});

describe("scrolling both sides together", () => {
  it.each([
    ["just after a jump", { suppressEditorScrollSyncUntilRef: { current: Infinity } }],
    ["without a PDF", { pdfPathRef: { current: "" } }],
    [
      "in a bibliography",
      {
        activePathRef: { current: "/p/refs.bib" },
        documentsRef: { current: [doc("refs.bib")] },
      },
    ],
  ])("leaves the PDF alone %s", async (_, overrides) => {
    const { result } = setup(overrides);
    act(() => result.current.scheduleEditorScrollSync());
    await flush();
    expect(api.forwardSyncTex).not.toHaveBeenCalled();
  });

  it("leaves the PDF alone when no line is visible or none matches", async () => {
    const hidden = setup();
    hidden.editor.getVisibleRanges.mockReturnValue([]);
    hidden.editor.getPosition.mockReturnValue(null);
    act(() => hidden.result.current.scheduleEditorScrollSync());
    await flush();
    expect(api.forwardSyncTex).not.toHaveBeenCalled();

    api.forwardSyncTex.mockResolvedValue(null);
    const unmatched = setup();
    act(() => unmatched.result.current.scheduleEditorScrollSync());
    await flush();
    expect(api.forwardSyncTex).toHaveBeenCalledTimes(1);
    expect(unmatched.ctx.setPdfTarget).not.toHaveBeenCalled();
  });

  it("stays quiet when the PDF has no sync data", async () => {
    api.forwardSyncTex.mockRejectedValue(new Error("no synctex"));
    const { ctx, result } = setup();
    act(() => result.current.scheduleEditorScrollSync());
    await flush();
    expect(ctx.setStatusMessage).not.toHaveBeenCalled();
  });
});

describe("the paper checks", () => {
  it("check a lone open file when the main file is empty", async () => {
    const loneText =
      "\\begin{thebibliography}{9}\\bibitem{twice} One.\n\\bibitem{twice} Two.\n\\end{thebibliography}";
    const { ctx } = setup({
      activeDocument: doc("lone.tex", loneText),
      documentsRef: { current: [doc("lone.tex", loneText)] },
      rootFileRef: { current: "gone.tex" },
    });
    await act(async () => void (await vi.advanceTimersByTimeAsync(5000)));
    const found = ctx.setAssistantDiagnostics.mock.lastCall[0];
    expect(found.length).toBeGreaterThan(0);
    for (const item of found) expect(JSON.stringify(item)).toContain("lone.tex");
  });

  it("read a .bib again only after it changed", async () => {
    const files: Record<string, string> = {
      "main.tex": "\\cite{a,b}\\bibliography{refs}",
      "refs.bib":
        "@article{a, title={The Same Study of Print}, author={Smith, J.}, year={2024}}",
    };
    api.readFile.mockImplementation(async (_id: string, name: string) => files[name]);
    const { ctx, result } = setup({ documentsRef: { current: [] } });
    const settings = { ...defaultSettings, citationAssistantEnabled: true };
    const check = async () => {
      let found: any;
      await act(async () => {
        found = await result.current.checkPaper(settings);
      });
      return JSON.stringify(found);
    };
    expect(ctx.projectIdRef.current).toBe("p");
    const first = await check();
    expect(await check()).toBe(first);
    files["refs.bib"] =
      "@article{a, title={The Same Study of Print}, author={Smith, J.}, year={2024}}\n@article{b, title={The Same Study of Print}, author={Smith, J.}, year={2024}}";
    expect(await check()).not.toBe(first);
    expect(await check()).toMatch(/same|twice/);
  });
});
