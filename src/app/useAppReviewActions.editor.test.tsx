/* eslint-disable @typescript-eslint/no-explicit-any */
// What the keyboard, the mouse and hovering do in the source editor.
import { act, cleanup, renderHook } from "@testing-library/react";
import * as monaco from "monaco-editor";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultAiConfig } from "../features/ai/aiConfig";
import { defaultNextEditConfig } from "../features/editor/nextEdit/nextEditTypes";
import type { AppCtx13 } from "./appContext";
import { editorHarness } from "./__tests__/editorHarness";
import { useAppReviewActions } from "./useAppReviewActions";

const paper = [
  "\\documentclass{article}",
  "\\begin{document}",
  "\\begin{abstract}",
  "Four words are here.",
  "\\end{abstract}",
  "\\section{Intro}",
  "Reviewed text.",
  "\\end{document}",
].join("\n");
const thread = {
  id: "thread",
  filePath: "main.tex",
  selection: {
    startLine: 7,
    startColumn: 1,
    endLine: 7,
    endColumn: 9,
    text: "Reviewed",
  },
  comments: [],
};

const openFindEvent = "latexdo:open-find";
let hovers: Array<monaco.languages.HoverProvider["provideHover"]>;
let commands: Record<string, (...args: any[]) => unknown>;

/** A mounted editor whose events and actions the test can fire. */
function mount(overrides: Record<string, any> = {}) {
  const { editor: base, model, document } = editorHarness(paper);
  const listeners: Record<string, (event?: any) => void> = {};
  const actions: Record<string, any> = {};
  const editor: any = new Proxy(base, {
    get(target: any, name: string) {
      if (name in target) return target[name];
      if (name === "addAction")
        return (action: any) => {
          actions[action.id] = action;
          return { dispose: vi.fn() };
        };
      if (typeof name === "string" && /^on[A-Z]/.test(name))
        return (listener: any) => {
          listeners[name] = listener;
          return { dispose: vi.fn() };
        };
      return (target[name] = vi.fn(() => ({ dispose: vi.fn(), set: vi.fn() })));
    },
  });
  const values: Record<string, any> = {
    activeBookmarkLines: [],
    activeCollaborationReadOnlyMessage: null,
    aiConfig: defaultAiConfig,
    aiIsDesktop: false,
    allProjectEntries: [],
    nextEditConfig: defaultNextEditConfig,
    settings: { intelligentCompletion: false },
    mode: "reviewer",
    reviewChats: [thread],
    rebuttalItems: [],
    activePathRef: { current: document.path },
    documentsRef: { current: [document] },
    editorBlameStateRef: { current: { dirty: false, byLine: new Map() } },
    editorActionDisposablesRef: { current: [] },
    editorBlameDisposablesRef: { current: [] },
    ...overrides,
  };
  const ctx: any = new Proxy(values, {
    get: (target, name: string) =>
      (target[name] ??= name.endsWith("Ref") ? { current: null } : vi.fn()),
  });
  const hook = renderHook(() => useAppReviewActions(ctx as AppCtx13));
  act(() => hook.result.current.handleEditorMount(editor, monaco as any));
  const run = (id: string) => act(() => void actions[id].run(editor));
  const byLabel = (label: string) => {
    const action = Object.values(actions).find((item) => item.label === label);
    if (!action) throw new Error(`No action "${label}"`);
    return run(action.id);
  };
  return { ctx, editor, model, document, listeners, actions, byLabel, ...hook };
}

beforeEach(() => {
  hovers = [];
  commands = {};
  vi.spyOn(monaco.languages, "registerHoverProvider").mockImplementation(
    (_language, provider) => {
      hovers.push(provider.provideHover);
      return { dispose: vi.fn() };
    },
  );
  vi.spyOn(monaco.editor, "registerCommand").mockImplementation((id, run) => {
    commands[id] = run;
    return { dispose: vi.fn() };
  });
});
afterEach(() => {
  cleanup();
  for (const model of monaco.editor.getModels()) model.dispose();
  vi.restoreAllMocks();
});

describe("editor shortcuts", () => {
  it.each([
    ["Search Bibliography", "openCitationSearch", []],
    ["Bold", "applyLatexToolbarCommand", ["bold"]],
    ["Italic", "applyLatexToolbarCommand", ["italic"]],
    ["Go to Previous Bookmark", "jumpToBookmark", ["previous"]],
  ])("%s", (label, callback, args) => {
    const h = mount();
    const action = Object.values(h.actions).find((item) =>
      item.label.toLowerCase().includes(label.toLowerCase()),
    );
    h.byLabel(action.label);
    expect(h.ctx[callback]).toHaveBeenCalledWith(...args);
  });

  it("tidies the source and stops a rewrite", () => {
    const h = mount();
    for (const action of Object.values(h.actions)) {
      if (/prettier|format|tidy/i.test(`${action.id} ${action.label}`))
        h.byLabel(action.label);
      if (action.keybindings?.includes(monaco.KeyCode.Escape)) h.byLabel(action.label);
    }
    expect(h.ctx.applyLatexPrettier).toHaveBeenCalled();
    expect(h.ctx.cancelReformulation).toHaveBeenCalled();
  });

  it("switches blame for the whole file on and off", () => {
    const h = mount();
    h.byLabel("Git: Toggle File Blame Annotations");
    const update = h.ctx.setFileBlameEnabled.mock.calls[0][0];
    expect([update(true), update(false)]).toEqual([false, true]);
  });

  it("opens Find for the file or the project with the selected words", () => {
    const h = mount();
    h.editor.setSelection(new monaco.Range(7, 1, 7, 9));
    const requests: any[] = [];
    const listen = (event: Event) => requests.push((event as CustomEvent).detail);
    window.addEventListener(openFindEvent, listen);
    h.byLabel("Find");
    const keys = monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyF;
    h.byLabel(
      Object.values(h.actions).find((item) => item.keybindings?.includes(keys)).label,
    );
    window.removeEventListener(openFindEvent, listen);
    expect(requests.map(({ scope, query }) => [scope, query])).toEqual([
      ["file", "Reviewed"],
      ["project", "Reviewed"],
    ]);
  });

  it("opens the bibliography search from a citation's link", () => {
    const h = mount();
    commands["latexdo.citation.openSearch"]();
    expect(h.ctx.openCitationSearch).toHaveBeenCalledOnce();
  });
});

describe("hovering over the source", () => {
  it("says who last changed a line, unless there are unsaved changes", () => {
    const h = mount();
    h.ctx.editorBlameStateRef.current.byLine.set(4, {
      line: 4,
      hash: "abcdef1234",
      commit: "abcdef1234",
      shortHash: "abcdef1",
      author: "Ada Example",
      summary: "Explain the abstract",
      subject: "Explain the abstract",
      date: "2026-01-02T00:00:00Z",
    });
    const pointed: unknown[] = [];
    const listen = (event: Event) => pointed.push((event as CustomEvent).detail.target);
    window.addEventListener("latexdo:blame-card", listen);
    const text = document.createElement("span");
    const name = document.createElement("span");
    name.className = "git-inline-blame";
    const move = (element: Element, lineNumber: number) =>
      h.listeners.onMouseMove({ target: { element, position: { lineNumber } } });
    move(text, 4);
    move(name, 5);
    expect(pointed).toEqual([]);
    move(name, 4);
    move(name, 4);
    expect(pointed).toMatchObject([{ blame: { author: "Ada Example" } }]);
    move(text, 4);
    expect(pointed.at(-1)).toBeNull();
    h.ctx.editorBlameStateRef.current.dirty = true;
    move(name, 4);
    expect(pointed).toHaveLength(2);
    window.removeEventListener("latexdo:blame-card", listen);
  });

  it("counts the words of the section under the pointer", () => {
    const h = mount();
    const words = hovers.at(-1)!;
    const at = (line: number, column: number, model = h.model): any =>
      words(model, new monaco.Position(line, column), {} as any);
    expect(at(3, 2).contents[0].value).toBe("**Abstract: 4 words**");
    expect(at(4, 2)).toBeNull();
    expect(at(3, 2, monaco.editor.createModel("x", "latex"))).toBeNull();
  });
});

describe("the mouse", () => {
  const press = (h: ReturnType<typeof mount>, target: object, event: object = {}) => {
    const details = { leftButton: true, detail: 1, preventDefault: vi.fn(), ...event };
    act(() => h.listeners.onMouseDown({ target, event: details }));
    return details;
  };
  const text = monaco.editor.MouseTargetType.CONTENT_TEXT;
  const margin = monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN;

  it("selects the review thread of the clicked text", () => {
    const h = mount();
    press(h, { type: text, position: new monaco.Position(4, 2) });
    expect(h.ctx.setActiveReviewChatId).not.toHaveBeenCalled();
    press(h, { type: text, position: new monaco.Position(7, 3) });
    expect(h.ctx.setActiveReviewChatId).toHaveBeenCalledWith("thread");
  });

  it("opens a thread from its icon; elsewhere the margin toggles a bookmark", () => {
    const h = mount({
      reviewChats: [
        { ...thread, id: "elsewhere", filePath: "other.tex" },
        { ...thread, id: "gone", selection: { ...thread.selection, text: "Deleted" } },
        thread,
      ],
    });
    const icon = document.createElement("div");
    icon.className = "review-comment-glyph";
    const position = new monaco.Position(7, 1);
    press(h, { type: margin, position, element: icon });
    expect(h.ctx.setActiveReviewChatId).toHaveBeenCalledWith("thread");
    expect(h.ctx.openSidebar).toHaveBeenCalledWith("reviews");
    expect(h.ctx.toggleBookmarkAtCurrentLine).not.toHaveBeenCalled();
    press(h, { type: margin, position, element: document.createElement("div") });
    expect(h.ctx.toggleBookmarkAtCurrentLine).toHaveBeenCalledOnce();
  });

  it("finds no thread once the document is closed", () => {
    const h = mount();
    h.ctx.documentsRef.current = [];
    press(h, { type: text, position: new monaco.Position(7, 3) });
    expect(h.ctx.setActiveReviewChatId).not.toHaveBeenCalled();
  });

  it("shows a double-clicked place in the PDF", () => {
    const forward = vi.fn();
    const h = mount({ forwardSyncRef: { current: forward } });
    const position = new monaco.Position(4, 2);
    press(h, { type: text, position }, { detail: 2 });
    expect(forward).toHaveBeenCalledWith(position);
  });

  it("counts words from the right-clicked place, else from the cursor", () => {
    const h = mount();
    const count = Object.values(h.actions).find((item) =>
      /word count/i.test(item.label),
    );
    const position = new monaco.Position(4, 6);
    press(h, { type: text, position }, { leftButton: false, rightButton: true });
    h.byLabel(count.label);
    expect(h.ctx.setWordCountOffset).toHaveBeenLastCalledWith(
      h.model.getOffsetAt(position),
    );
    h.editor.setPosition({ lineNumber: 2, column: 1 });
    h.byLabel(count.label);
    expect(h.ctx.setWordCountOffset).toHaveBeenLastCalledWith(
      h.model.getOffsetAt({ lineNumber: 2, column: 1 }),
    );
    expect(h.ctx.setWordCountOpen).toHaveBeenCalledWith(true);
  });
});

describe("scrolling and focus", () => {
  it("moves the citation search along and scrolls the PDF only vertically", () => {
    const h = mount();
    h.listeners.onDidScrollChange({ scrollTopChanged: false });
    expect(h.ctx.syncCitationSearchAnchor).toHaveBeenCalledOnce();
    expect(h.ctx.scheduleEditorScrollSync).not.toHaveBeenCalled();
    h.listeners.onDidScrollChange({ scrollTopChanged: true });
    expect(h.ctx.scheduleEditorScrollSync).toHaveBeenCalledOnce();
  });

  it("closes the citation search when focus goes elsewhere, not into it", () => {
    vi.useFakeTimers();
    try {
      const popup = document.createElement("div");
      popup.innerHTML = "<input>";
      document.body.append(popup);
      const h = mount({ citationSearchPopupRef: { current: popup } });
      popup.querySelector("input")!.focus();
      h.listeners.onDidBlurEditorWidget();
      vi.runAllTimers();
      expect(h.ctx.setCitationSearchAnchor).not.toHaveBeenCalled();
      popup.querySelector("input")!.blur();
      h.listeners.onDidBlurEditorWidget();
      vi.runAllTimers();
      expect(h.ctx.setCitationSearchAnchor).toHaveBeenCalledWith(null);
      popup.remove();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("intelligent completion", () => {
  it("is installed for the open text file, with and without an AI provider", () => {
    for (const provider of ["off", "openai"]) {
      const h = mount({
        settings: { intelligentCompletion: true },
        nextEditConfig: { ...defaultNextEditConfig, semanticEnabled: true },
        aiConfig: { ...defaultAiConfig, provider },
      });
      expect(h.ctx.nextEditAdapterRef.current).toHaveProperty("dispose");
      cleanup();
    }
  });
});
