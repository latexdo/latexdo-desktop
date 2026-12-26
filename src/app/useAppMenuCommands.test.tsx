import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { figureToTikzExtensionId } from "../extensions";
import { toolTabIds } from "../features/workspace/toolTabs";
import { closePdfDiff, getPdfDiffRequest } from "../features/pdfDiff/pdfDiffStore";
import type { AppCtx20 } from "./appContext";
import { useAppMenuCommands } from "./useAppMenuCommands";

type Listener = (command: string) => void;

let listener: Listener | null = null;
const unsubscribe = vi.fn();
const latexdo = {
  onMenuCommand: vi.fn((callback: Listener) => {
    listener = callback;
    return unsubscribe;
  }),
  saveResearchSpaceAs: vi.fn(),
  addFolderToResearchSpace: vi.fn(),
  getLinkedResults: vi.fn(),
  recordLinkedResults: vi.fn(),
  inspectPdfResults: vi.fn(),
  addBaselines: vi.fn(),
};

function makeEditor(hasFocus = false) {
  const run = vi.fn();
  return {
    focus: vi.fn(),
    hasTextFocus: vi.fn(() => hasFocus),
    getAction: vi.fn((id: string) =>
      id === "missing"
        ? null
        : { run, id, isSupported: () => !id.startsWith("unsupported") },
    ),
    run,
  };
}

function makeCtx(overrides: Partial<Record<string, unknown>> = {}) {
  const editor = makeEditor();
  const ctx = {
    editorRef: { current: editor },
    setStatusMessage: vi.fn(),
    askQuickPick: vi.fn(),
    projectEntries: [] as unknown[],
    hideProjectEntries: false,
    openDocument: vi.fn(),
    workspaceTabs: [] as Array<{ active: boolean; onSelect: () => void }>,
    documentsRef: { current: [] as unknown[] },
    saveDocument: vi.fn(),
    projectId: "p1",
    projectName: "Paper",
    loadProject: vi.fn(),
    requireLegalAcceptance: vi.fn(() => false),
    openSidebar: vi.fn(),
    openPanel: vi.fn(),
    applyLayoutPreset: vi.fn(),
    setLayoutMode: vi.fn(),
    toggleFocusMode: vi.fn(),
    resetPaneSizes: vi.fn(),
    applyLatexToolbarCommand: vi.fn(),
    extensionToolAvailability: { tikzConverter: true },
    extensionToolInstallation: { tikzConverter: false },
    openExtensionDetails: vi.fn(),
    openToolTab: vi.fn(),
    setSettingsOpen: vi.fn(),
    createProject: vi.fn(),
    createResearchSpace: vi.fn(),
    saveActiveAndCompile: vi.fn(),
    reloadOpenDocumentsFromDisk: vi.fn(),
    openShareDialog: vi.fn(),
    setOnlineProjectsOpen: vi.fn(),
    exportSharedProject: vi.fn(),
    toggleSidebar: vi.fn(),
    togglePanel: vi.fn(),
    togglePreview: vi.fn(),
    setSettings: vi.fn(),
    handleEditorCursorToPdf: vi.fn(),
    compile: vi.fn(),
    cancelCompile: vi.fn(),
    downloadPdf: vi.fn(),
    reviewPaperWithAi: vi.fn(),
    reviewPaper: vi.fn(),
    runProofreading: vi.fn(async () => "No writing issues found."),
    openAiSettings: vi.fn(),
    showWelcomePage: vi.fn(),
    rootFile: "main.tex",
    recheckLinkedResults: vi.fn(),
    ...overrides,
  };
  return { ctx, editor };
}

function mount(ctx: ReturnType<typeof makeCtx>["ctx"]) {
  return renderHook(({ c }) => useAppMenuCommands(c as unknown as AppCtx20), {
    initialProps: { c: ctx },
  });
}

async function send(command: string) {
  await act(async () => {
    listener?.(command);
    await Promise.resolve();
  });
}

beforeEach(() => {
  listener = null;
  vi.clearAllMocks();
  Object.defineProperty(window, "latexdo", {
    configurable: true,
    writable: true,
    value: latexdo,
  });
});

afterEach(() => {
  delete (window as { latexdo?: unknown }).latexdo;
});

describe("useAppMenuCommands", () => {
  it("subscribes once and unsubscribes on unmount", () => {
    const { ctx } = makeCtx();
    const hook = mount(ctx);
    hook.rerender({ c: { ...ctx } });
    expect(latexdo.onMenuCommand).toHaveBeenCalledTimes(1);
    hook.unmount();
    expect(unsubscribe).toHaveBeenCalled();
  });

  it("does nothing until the legal terms are accepted", async () => {
    const { ctx } = makeCtx({ requireLegalAcceptance: vi.fn(() => true) });
    mount(ctx);
    await send("build.compile");
    expect(ctx.compile).not.toHaveBeenCalled();
  });

  it("runs editor actions, or asks to open a file first", async () => {
    const { ctx, editor } = makeCtx();
    mount(ctx);
    await send("editor:editor.action.formatDocument");
    expect(editor.focus).toHaveBeenCalled();
    expect(editor.getAction).toHaveBeenCalledWith("editor.action.formatDocument");
    expect(editor.run).toHaveBeenCalled();
    await send("editor:missing");
    expect(editor.run).toHaveBeenCalledTimes(1);

    ctx.editorRef.current = null as never;
    await send("editor:anything");
    expect(ctx.setStatusMessage).toHaveBeenCalledWith(
      "Open a file in the editor first.",
    );
  });

  it.each([
    ["view.explorer", "openSidebar", "explorer"],
    ["view.sourceControl", "openSidebar", "sourceControl"],
    ["view.extensions", "openSidebar", "extensions"],
    ["view.ai", "openSidebar", "ai"],
    ["view.problems", "openPanel", "problems"],
    ["view.output", "openPanel", "output"],
    ["view.terminal", "openPanel", "terminal"],
    ["view.layout.focus", "applyLayoutPreset", "focus"],
    ["view.layout.balanced", "applyLayoutPreset", "balanced"],
    ["view.layout.power", "applyLayoutPreset", "power"],
    ["view.mode.split", "setLayoutMode", "split"],
    ["view.mode.editor", "setLayoutMode", "editor"],
    ["view.mode.pdf", "setLayoutMode", "pdf"],
    ["insert.section", "applyLatexToolbarCommand", "section"],
    ["insert.formatTable", "applyLatexToolbarCommand", "formatTable"],
    ["view.tool.tableGenerator", "openToolTab", toolTabIds.tableGenerator],
    ["view.tool.tikzConverter", "openToolTab", toolTabIds.tikzConverter],
  ])("routes %s to %s", async (command, method, argument) => {
    const { ctx } = makeCtx();
    mount(ctx);
    await send(command);
    expect(ctx[method as keyof typeof ctx]).toHaveBeenCalledWith(argument);
  });

  it("opens online recovery from the File menu", async () => {
    const { ctx } = makeCtx();
    mount(ctx);
    await send("file.onlineProjects");
    expect(ctx.showWelcomePage).not.toHaveBeenCalled();
    expect(ctx.setOnlineProjectsOpen).toHaveBeenCalledWith(true);
  });

  it("toggles focus mode and resets pane sizes", async () => {
    const { ctx } = makeCtx();
    mount(ctx);
    await send("view.toggleFocusMode");
    expect(ctx.toggleFocusMode).toHaveBeenCalled();
    await send("view.resetPaneSizes");
    expect(ctx.resetPaneSizes).toHaveBeenCalled();
  });

  it("says why an editor command cannot run", async () => {
    const { ctx } = makeCtx();
    mount(ctx);
    await send("editor:unsupported.reformulateSelection");
    expect(ctx.setStatusMessage).toHaveBeenLastCalledWith("Select some text first.");
    await send("editor:missing");
    expect(ctx.setStatusMessage).toHaveBeenLastCalledWith(
      "Open a LaTeX file to use this command.",
    );
  });

  it("asks before the first grammar check, because the text is sent away", async () => {
    const proofreadingSettings = {
      enabled: false,
      serverUrl: "https://api.languagetool.org/v2/check",
    };
    const saveProofreadingSettings = vi.fn(async () => undefined);
    const { ctx } = makeCtx({ proofreadingSettings, saveProofreadingSettings });
    mount(ctx);
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    await send("tools.proofread");
    expect(confirm).toHaveBeenCalledWith(
      expect.stringContaining("api.languagetool.org"),
    );
    expect(ctx.runProofreading).not.toHaveBeenCalled();
    expect(saveProofreadingSettings).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    await send("tools.proofread");
    expect(saveProofreadingSettings).toHaveBeenCalledWith({
      ...proofreadingSettings,
      enabled: true,
    });
    expect(ctx.runProofreading).toHaveBeenCalledTimes(1);
    confirm.mockRestore();
  });

  it("focuses the editor before inserting, and tolerates a missing editor", async () => {
    const { ctx, editor } = makeCtx();
    mount(ctx);
    await send("insert.math");
    expect(editor.focus).toHaveBeenCalled();
    ctx.editorRef.current = null as never;
    await send("insert.cite");
    expect(ctx.applyLatexToolbarCommand).toHaveBeenLastCalledWith("cite");
  });

  it("ignores unknown tool tabs and unknown commands", async () => {
    const { ctx } = makeCtx();
    mount(ctx);
    await send("view.tool.nope");
    await send("totally.unknown");
    expect(ctx.openToolTab).not.toHaveBeenCalled();
    expect(ctx.setStatusMessage).not.toHaveBeenCalled();
  });

  it("points to the TikZ converter extension when it is not available", async () => {
    const { ctx } = makeCtx({ extensionToolAvailability: { tikzConverter: false } });
    mount(ctx);
    await send("view.tool.tikzConverter");
    expect(ctx.openExtensionDetails).toHaveBeenCalledWith(figureToTikzExtensionId);
    expect(ctx.setStatusMessage).toHaveBeenCalledWith(
      "The Figure → TikZ Converter is an extension. Install it to use it.",
    );
    ctx.extensionToolInstallation = { tikzConverter: true };
    await send("view.tool.tikzConverter");
    expect(ctx.setStatusMessage).toHaveBeenLastCalledWith(
      "Turn on the Figure → TikZ Converter in Settings to use it.",
    );
    expect(ctx.openToolTab).not.toHaveBeenCalled();
  });

  it.each([
    ["file.newProject", "createProject"],
    ["file.newResearchSpace", "createResearchSpace"],
    ["file.save", "saveActiveAndCompile"],
    ["file.share", "openShareDialog"],
    ["file.exportSharedProject", "exportSharedProject"],
    ["view.toggleSidebar", "toggleSidebar"],
    ["view.togglePanel", "togglePanel"],
    ["view.togglePreview", "togglePreview"],
    ["go.syncPdf", "handleEditorCursorToPdf"],
    ["build.compile", "compile"],
    ["build.stop", "cancelCompile"],
    ["build.downloadPdf", "downloadPdf"],
    ["tools.reviewPaper", "reviewPaperWithAi"],
    ["tools.reviewPdf", "reviewPaper"],
    ["tools.proofread", "runProofreading"],
    ["tools.aiSettings", "openAiSettings"],
    ["help.welcome", "showWelcomePage"],
  ])("runs %s", async (command, method) => {
    const { ctx } = makeCtx();
    mount(ctx);
    await send(command);
    expect(ctx[method as keyof typeof ctx]).toHaveBeenCalled();
  });

  it("makes Cmd+B bold while writing in the visual editor", async () => {
    const { ctx } = makeCtx();
    mount(ctx);
    const execCommand = vi.fn();
    Object.defineProperty(document, "execCommand", {
      configurable: true,
      value: execCommand,
    });
    const page = document.createElement("div");
    page.dataset.visualEditor = "true";
    page.tabIndex = 0;
    document.body.append(page);
    page.focus();
    await send("view.toggleSidebar");
    expect(execCommand).toHaveBeenCalledWith("bold");
    expect(ctx.toggleSidebar).not.toHaveBeenCalled();
    page.blur();
    page.remove();
    await send("view.toggleSidebar");
    expect(ctx.toggleSidebar).toHaveBeenCalled();
  });

  describe("recording linked results", () => {
    const result = (name: string, status: string) => ({
      name,
      value: "1",
      inputs: ["eval.py"],
      status,
      affectedInputs: [],
    });
    const report = (...results: unknown[]) => ({ exists: true, problems: [], results });

    it("records every result that is not up to date", async () => {
      latexdo.getLinkedResults.mockResolvedValue(
        report(result("a", "outdated"), result("b", "current"), result("c", "changed")),
      );
      latexdo.recordLinkedResults.mockResolvedValue({
        ...report(),
        embedding: "on",
        repository: "https://example.org/code",
      });
      const { ctx } = makeCtx({
        askQuickPick: vi.fn(async ({ items }) => ({ item: items.at(-1) })),
      });
      mount(ctx);
      await send("tools.recordResults");
      await waitFor(() => expect(ctx.recheckLinkedResults).toHaveBeenCalled());
      expect(latexdo.recordLinkedResults).toHaveBeenCalledWith("p1", "main.tex", [
        "a",
        "c",
      ]);
      expect(ctx.setStatusMessage).toHaveBeenLastCalledWith(
        expect.stringMatching(
          /^Recorded 2 results\. The PDF now carries .*example\.org/,
        ),
      );
    });

    it("does not overwrite unsaved changes to latexdo-results.json", async () => {
      latexdo.getLinkedResults.mockResolvedValue(report(result("a", "outdated")));
      const { ctx } = makeCtx({
        askQuickPick: vi.fn(async ({ items }) => ({ item: items[0] })),
        documentsRef: {
          current: [
            {
              kind: "text",
              relativePath: "latexdo-results.json",
              content: "new",
              savedContent: "old",
            },
          ],
        },
      });
      mount(ctx);
      await send("tools.recordResults");
      await waitFor(() =>
        expect(ctx.setStatusMessage).toHaveBeenCalledWith(
          "Save latexdo-results.json first.",
        ),
      );
      expect(latexdo.recordLinkedResults).not.toHaveBeenCalled();
    });

    it("offers results with a command, then refreshes the paper once accepted", async () => {
      const runnable = { ...result("a", "outdated"), command: "python3 eval.py" };
      latexdo.getLinkedResults.mockResolvedValue(
        report(runnable, result("manual", "outdated")),
      );
      const { ctx } = makeCtx();
      const hook = mount(ctx);
      await send("tools.updateResults");
      await waitFor(() =>
        expect(hook.result.current.linkedResultsUpdate?.results).toEqual([runnable]),
      );
      await act(() => hook.result.current.linkedResultsAccepted());
      expect(hook.result.current.linkedResultsUpdate).toBeNull();
      expect(ctx.recheckLinkedResults).toHaveBeenCalled();
      expect(ctx.compile).toHaveBeenCalled();
    });

    it("updates the date in the editor, then every result, then the PDF", async () => {
      const runnable = { ...result("a", "current"), command: "python3 eval.py" };
      latexdo.getLinkedResults.mockResolvedValue(report(runnable));
      const text = "\\date{March 3, 2020}";
      const editor = {
        ...makeEditor(),
        pushUndoStop: vi.fn(),
        executeEdits: vi.fn(),
        getModel: () => ({
          getValue: () => text,
          getPositionAt: (offset: number) => ({ lineNumber: 1, column: offset + 1 }),
        }),
      };
      const { ctx } = makeCtx({
        editorRef: { current: editor },
        readPaperFile: vi.fn(async () => text),
        activePathRef: { current: "/p/main.tex" },
        documentsRef: {
          current: [{ kind: "text", path: "/p/main.tex", relativePath: "main.tex" }],
        },
      });
      const hook = mount(ctx);
      await send("tools.updatePaper");
      await waitFor(() => expect(hook.result.current.paperUpdate?.results).toBe(1));
      await act(() => hook.result.current.updatePaper({ dates: true, results: true }));
      const [, edits] = editor.executeEdits.mock.calls[0]!;
      expect(edits).toHaveLength(1);
      expect(edits[0].range).toMatchObject({ startColumn: 7, endColumn: 20 });
      expect(edits[0].text).toContain(String(new Date().getFullYear()));
      // Results that look up to date are run too: this is the whole paper.
      expect(hook.result.current.linkedResultsUpdate).toMatchObject({
        results: [runnable],
        wholePaper: true,
      });
      expect(ctx.compile).not.toHaveBeenCalled();
      // Even without the new numbers, the PDF gets its new date.
      act(() => hook.result.current.closeLinkedResults());
      expect(ctx.compile).toHaveBeenCalledOnce();
    });

    it("does not change a shared paper behind the co-authors' backs", async () => {
      const { ctx } = makeCtx({
        collaborationState: { enabled: true },
        activePathRef: { current: "/p/refs.bib" },
        editorRef: { current: { ...makeEditor(), getModel: () => null } },
      });
      const hook = mount(ctx);
      await expect(
        hook.result.current.updatePaper({ dates: true, results: false }),
      ).rejects.toThrow("Open main.tex first");
    });

    it("shows the results found in a chosen PDF", async () => {
      const { ctx } = makeCtx();
      const hook = mount(ctx);
      latexdo.inspectPdfResults.mockResolvedValueOnce(null);
      await send("tools.inspectPdfResults");
      expect(hook.result.current.pdfResults).toBeNull();
      const found = { fileName: "a.pdf", inspectionId: "i", results: [], problems: [] };
      latexdo.inspectPdfResults.mockResolvedValueOnce(found);
      await send("tools.inspectPdfResults");
      await waitFor(() => expect(hook.result.current.pdfResults).toBe(found));
      expect(latexdo.inspectPdfResults).toHaveBeenCalledWith("p1", "main.tex");

      const choices = [{ result: "acc", compareWith: "ours" }];
      ctx.documentsRef.current = [
        {
          kind: "text",
          relativePath: "latexdo-results.json",
          content: "new",
          savedContent: "old",
        },
      ];
      await expect(hook.result.current.savePdfBaselines(choices)).rejects.toThrow(
        "Save",
      );
      ctx.documentsRef.current = [];
      await act(() => hook.result.current.savePdfBaselines(choices));
      expect(latexdo.addBaselines).toHaveBeenCalledWith("p1", "main.tex", "i", choices);
      expect(ctx.recheckLinkedResults).toHaveBeenCalled();
      expect(hook.result.current.pdfResults).toBeNull();
    });

    it("switches to a downloaded paper after saving the open one", async () => {
      const unsaved = {
        kind: "text",
        relativePath: "a.tex",
        content: "b",
        savedContent: "a",
      };
      const { ctx } = makeCtx({
        projectId: "",
        documentsRef: { current: [unsaved] },
        setWelcomeOpen: vi.fn(),
        loadCollaborationPermissions: vi.fn(),
      });
      const hook = mount(ctx);
      latexdo.inspectPdfResults.mockResolvedValueOnce(null);
      await send("tools.inspectPdfResults");
      expect(latexdo.inspectPdfResults).toHaveBeenLastCalledWith(null, null);
      const project = { id: "p2" } as never;
      await act(() => hook.result.current.openedPaperFromPdf({ project, found: true }));
      expect(ctx.saveDocument).toHaveBeenCalledWith(unsaved);
      expect(ctx.loadProject).toHaveBeenCalledWith(project, true, false);
      expect(ctx.setStatusMessage).toHaveBeenLastCalledWith(
        expect.stringContaining("your own copy"),
      );
    });

    it("asks to save an edited script before running it", async () => {
      const { ctx } = makeCtx({
        documentsRef: {
          current: [
            { kind: "text", relativePath: "eval.py", content: "b", savedContent: "a" },
          ],
        },
      });
      mount(ctx);
      await send("tools.updateResults");
      expect(ctx.setStatusMessage).toHaveBeenLastCalledWith("Save eval.py first.");
      expect(latexdo.getLinkedResults).not.toHaveBeenCalled();
    });

    it("explains when there is nothing to record", async () => {
      const { ctx } = makeCtx();
      mount(ctx);
      latexdo.getLinkedResults.mockResolvedValue({
        exists: false,
        problems: [],
        results: [],
      });
      await send("tools.recordResults");
      expect(ctx.setStatusMessage).toHaveBeenLastCalledWith(
        expect.stringContaining("Add a latexdo-results.json"),
      );
      latexdo.getLinkedResults.mockResolvedValue(report(result("a", "current")));
      await send("tools.recordResults");
      expect(ctx.setStatusMessage).toHaveBeenLastCalledWith(
        "All linked results are up to date.",
      );
      expect(ctx.askQuickPick).not.toHaveBeenCalled();
    });
  });

  it("opens the PDF version picker", async () => {
    const { ctx } = makeCtx();
    mount(ctx);
    await send("build.comparePdf");
    expect(getPdfDiffRequest()).toEqual({ kind: "picker" });
    closePdfDiff();
  });

  it("opens settings, reloads from disk and opens the shortcuts dialog", async () => {
    const { ctx } = makeCtx();
    const hook = mount(ctx);
    await send("app.settings");
    expect(ctx.setSettingsOpen).toHaveBeenCalledWith(true);
    await send("file.reloadFromDisk");
    expect(ctx.reloadOpenDocumentsFromDisk).toHaveBeenCalledWith({
      includeUnsaved: true,
    });
    expect(hook.result.current.shortcutsOpen).toBe(false);
    await send("help.shortcuts");
    expect(hook.result.current.shortcutsOpen).toBe(true);
  });

  it("toggles word wrap and the minimap", async () => {
    const { ctx } = makeCtx();
    mount(ctx);
    await send("view.toggleWordWrap");
    await send("view.toggleMinimap");
    const [wrap, minimap] = ctx.setSettings.mock.calls.map(([update]) => update);
    expect(wrap({ wordWrap: false, minimap: true })).toEqual({
      wordWrap: true,
      minimap: true,
    });
    expect(minimap({ wordWrap: false, minimap: true })).toEqual({
      wordWrap: false,
      minimap: false,
    });
  });

  it("saves every dirty text document", async () => {
    const dirty = { kind: "text", content: "a", savedContent: "b" };
    const dirtyDefaultKind = { content: "x", savedContent: "y" };
    const clean = { kind: "text", content: "a", savedContent: "a" };
    const pdf = { kind: "pdf", content: "a", savedContent: "b" };
    const { ctx } = makeCtx({
      documentsRef: { current: [dirty, clean, pdf, dirtyDefaultKind] },
    });
    mount(ctx);
    await send("file.saveAll");
    await waitFor(() =>
      expect(ctx.setStatusMessage).toHaveBeenCalledWith("Saved 2 files"),
    );
    expect(ctx.saveDocument.mock.calls.map(([d]) => d)).toEqual([
      dirty,
      dirtyDefaultKind,
    ]);

    ctx.documentsRef.current = [dirty];
    await send("file.saveAll");
    await waitFor(() =>
      expect(ctx.setStatusMessage).toHaveBeenCalledWith("Saved 1 file"),
    );
    ctx.documentsRef.current = [clean];
    await send("file.saveAll");
    await waitFor(() =>
      expect(ctx.setStatusMessage).toHaveBeenCalledWith("All files are saved."),
    );
  });

  it("saves and extends a Research Space", async () => {
    const project = { id: "p2" };
    latexdo.saveResearchSpaceAs.mockResolvedValue(project);
    latexdo.addFolderToResearchSpace.mockResolvedValue(null);
    const { ctx } = makeCtx();
    mount(ctx);
    await send("file.saveResearchSpaceAs");
    await waitFor(() =>
      expect(ctx.setStatusMessage).toHaveBeenCalledWith("Research Space saved"),
    );
    expect(latexdo.saveResearchSpaceAs).toHaveBeenCalledWith("p1", "Paper");
    expect(ctx.loadProject).toHaveBeenCalledWith(project, false, false);

    await send("file.addFolderToResearchSpace");
    await waitFor(() => expect(latexdo.addFolderToResearchSpace).toHaveBeenCalled());
    expect(ctx.loadProject).toHaveBeenCalledTimes(1);
  });

  it("asks for a project before changing a Research Space", async () => {
    const { ctx } = makeCtx({ projectId: null });
    mount(ctx);
    await send("file.saveResearchSpaceAs");
    expect(ctx.setStatusMessage).toHaveBeenCalledWith("Open a project first.");
    ctx.projectId = "p1";
    ctx.hideProjectEntries = true;
    await send("file.addFolderToResearchSpace");
    expect(ctx.setStatusMessage).toHaveBeenCalledTimes(2);
    expect(latexdo.addFolderToResearchSpace).not.toHaveBeenCalled();
  });

  it("finds in the editor when it has focus, otherwise opens the find panel", async () => {
    const focused = makeEditor(true);
    const { ctx } = makeCtx();
    ctx.editorRef.current = focused;
    mount(ctx);
    await send("edit.find");
    expect(focused.getAction).toHaveBeenCalledWith("latexdo.find");
    await send("edit.findInFiles");
    expect(focused.getAction).toHaveBeenCalledWith("latexdo.findInFiles");

    const events: unknown[] = [];
    const record = (event: Event) => events.push((event as CustomEvent).detail);
    window.addEventListener("latexdo:open-find", record);
    ctx.editorRef.current = makeEditor(false);
    await send("edit.find");
    ctx.editorRef.current = null as never;
    await send("edit.findInFiles");
    window.removeEventListener("latexdo:open-find", record);
    expect(events).toEqual([{ scope: "file" }, { scope: "project" }]);
  });

  it("goes to a project file through the quick pick", async () => {
    const main = {
      type: "file",
      path: "/p/main.tex",
      name: "main.tex",
      relativePath: "main.tex",
    };
    const sub = {
      type: "file",
      path: "/p/s/a.tex",
      name: "a.tex",
      relativePath: "s/a.tex",
    };
    const folder = { type: "directory", path: "/p/s", name: "s", children: [sub] };
    const askQuickPick = vi.fn().mockResolvedValue({ item: { id: sub.path } });
    const { ctx } = makeCtx({ projectEntries: [main, folder], askQuickPick });
    mount(ctx);
    await send("go.file");
    await waitFor(() => expect(ctx.openDocument).toHaveBeenCalledWith(sub));
    const request = askQuickPick.mock.calls[0][0];
    expect(request.title).toBe("Go to File");
    expect(request.items.map((item: { id: string }) => item.id)).toEqual([
      main.path,
      sub.path,
    ]);

    askQuickPick.mockResolvedValue(null);
    await send("go.file");
    await waitFor(() => expect(askQuickPick).toHaveBeenCalledTimes(2));
    expect(ctx.openDocument).toHaveBeenCalledTimes(1);
  });

  it("asks for a project before going to a file", async () => {
    const { ctx } = makeCtx({
      projectEntries: [{ type: "file", path: "/a", name: "a", relativePath: "a" }],
      hideProjectEntries: true,
    });
    mount(ctx);
    await send("go.file");
    expect(ctx.setStatusMessage).toHaveBeenCalledWith(
      "Open a project to go to its files.",
    );
    expect(ctx.askQuickPick).not.toHaveBeenCalled();
  });

  it("steps through tabs in both directions, wrapping around", async () => {
    const select = [vi.fn(), vi.fn(), vi.fn()];
    const { ctx } = makeCtx({
      workspaceTabs: select.map((onSelect, index) => ({
        active: index === 0,
        onSelect,
      })),
    });
    mount(ctx);
    await send("go.nextTab");
    expect(select[1]).toHaveBeenCalled();
    await send("go.previousTab");
    expect(select[2]).toHaveBeenCalled();

    ctx.workspaceTabs = select.map((onSelect) => ({ active: false, onSelect }));
    await send("go.nextTab");
    expect(select[1]).toHaveBeenCalledTimes(2);

    ctx.workspaceTabs = [{ active: true, onSelect: select[0] }];
    await send("go.nextTab");
    expect(select[0]).not.toHaveBeenCalled();
  });

  it("reports a failed command in the status bar", async () => {
    const { ctx } = makeCtx({
      compile: vi.fn().mockRejectedValue(new Error("TeX missing")),
      downloadPdf: vi.fn().mockRejectedValue("nope"),
    });
    mount(ctx);
    await send("build.compile");
    await waitFor(() =>
      expect(ctx.setStatusMessage).toHaveBeenCalledWith("TeX missing"),
    );
    await send("build.downloadPdf");
    await waitFor(() =>
      expect(ctx.setStatusMessage).toHaveBeenCalledWith(
        "That command did not complete.",
      ),
    );
  });

  it("opens the paper checks on the chosen tab, for an open project only", async () => {
    const open = mount(makeCtx().ctx);
    await send("tools.paperVersions");
    expect(open.result.current.paperAgentTab).toBe("versions");
    open.unmount();
    const { ctx } = makeCtx({ projectId: null });
    const closed = mount(ctx);
    await send("tools.checkClaims");
    expect(closed.result.current.paperAgentTab).toBeNull();
    expect(ctx.setStatusMessage).toHaveBeenCalledWith("Open a project first.");
  });
});
