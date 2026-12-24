/* eslint-disable @typescript-eslint/no-explicit-any */
// Live editing with others: cursors, the change history, join requests, the visual view.
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultSettings } from "../features/settings/settings";
import type { AppCtx08 } from "./appContext";
import { useAppCollaboration } from "./useAppCollaboration";

const bindings = vi.hoisted(() => ({ created: [] as any[] }));
vi.mock("../collaboration/MonacoCollaborationBinding", () => ({
  MonacoCollaborationBinding: class {
    destroy = vi.fn();
    replaceText = vi.fn();
    revealCollaborator = vi.fn(() => true);
    live = true;
    relativePath: string;
    key: string;
    constructor(public options: any) {
      this.relativePath = options.relativePath;
      this.key = `${options.projectId}:${options.relativePath}:${options.shareToken}:${options.clientName}:${options.apiBaseUrl}`;
      bindings.created.push(this);
    }
  },
}));

const api: Record<string, any> = {};
const shared = { enabled: true, users: [], projectId: "p", token: "token" };
const file = {
  path: "/p/main.tex",
  relativePath: "main.tex",
  name: "main.tex",
  kind: "text",
  content: "One\nTwo\nThree",
  savedContent: "One\nTwo\nThree",
};

/** The app around the hook: setters keep their value, everything else is a spy. */
function setup(values: Record<string, any> = {}) {
  const lines = file.content.split("\n");
  const model = {
    uri: { fsPath: file.path, path: file.path },
    getValue: () => file.content,
    getPositionAt: (index: number) => ({
      lineNumber: file.content.slice(0, index).split("\n").length,
    }),
    getLineCount: () => lines.length,
  };
  const noop = { dispose: vi.fn() };
  const editor = new Proxy({ getModel: () => model } as Record<string, any>, {
    get: (own, name: string) =>
      (own[name] ??= vi.fn(() => (name.startsWith("on") ? noop : null))),
  });
  const known: Record<string, any> = {
    activeDocument: file,
    activeTextDocument: file,
    activePath: file.path,
    activePathRef: { current: file.path },
    documentsRef: { current: [file] },
    documents: [file],
    editorRef: { current: editor },
    projectId: "p",
    projectIdRef: { current: "p" },
    projectPathRef: { current: "/p" },
    projectName: "Paper",
    collaborationAvailable: true,
    collaboration: { apiBaseUrl: "http://local", color: "red", emoji: "A" },
    collaborationDisplayName: "Ada",
    collaborationState: shared,
    collaborationBindingRequestIdRef: { current: 0 },
    editorBlameFetchSeqRef: { current: 0 },
    editorBlameLines: [],
    editorBlameStateRef: { current: {} },
    editorMutationOriginRef: {
      current: { run: (_: string, run: () => void) => run() },
    },
    realtimeBlockedDocumentsRef: { current: {} },
    realtimeReadyDocumentsRef: { current: new Set() },
    realtimeBlockedDocuments: {},
    realtimeReadyDocuments: new Set(),
    joinAttemptRef: { current: 0 },
    joinTokenDraft: "",
    latexEditorView: "code",
    settings: defaultSettings,
    resolvedAppearance: "light",
    bookmarkStore: {},
    fileBlameEnabled: false,
    ...values,
  };
  const state: Record<string, any> = { ...known };
  const ctx = new Proxy(known, {
    get: (own, name: string) => {
      if (name in own) return own[name];
      if (/DecorationsRef$|DisposablesRef$/.test(name))
        return (own[name] = { current: [] });
      if (name.endsWith("Ref")) return (own[name] = { current: null });
      const key = name.replace(/^set(.)/, (_, letter: string) => letter.toLowerCase());
      return (own[name] = vi.fn((update: any) => {
        if (key !== name)
          state[key] = typeof update === "function" ? update(state[key]) : update;
      }));
    },
  });
  return {
    ...renderHook(() => useAppCollaboration(ctx as unknown as AppCtx08)),
    ctx,
    state,
  };
}
async function connected(values?: Record<string, any>) {
  const app = setup(values);
  await act(async () => {});
  await vi.waitFor(() => expect(bindings.created).toHaveLength(1));
  return { ...app, binding: bindings.created[0] };
}

beforeEach(() => {
  bindings.created.length = 0;
  for (const name of Object.keys(api)) delete api[name];
  Object.assign(api, {
    getGitBlame: vi.fn(async () => []),
    readFile: vi.fn(async () => ""),
    getCollaborationState: vi.fn(async () => shared),
    getCollaborationPermissions: vi.fn(async () => ({
      permissions: [{ clientId: "a", role: "admin" }],
      isAdmin: true,
      pending: [],
    })),
    rotateCollaborationLink: vi.fn(async () => ({ enabled: true, users: [] })),
    createCollaborationLink: vi.fn(async () => ({ enabled: true, users: [] })),
    deleteOnlineProject: vi.fn(async () => true),
    exportSharedProject: vi.fn(),
    sendProjectHistory: vi.fn(async () => undefined),
    onGitChanged: () => () => undefined,
    onOpenRequested: () => () => undefined,
  });
  window.latexdo = api as unknown as typeof window.latexdo;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("other people's cursors", () => {
  const grace = (index: number) => [{ clientId: "grace", index }, { index: 0 }];

  it("knows the line everyone is on", async () => {
    const { result, binding } = await connected();
    act(() => binding.options.onRemoteCursorsChange(grace(5)));
    expect(result.current.collaboratorLines).toEqual({ grace: 2 });
    const before = result.current.collaboratorLines;
    // Moving within the line is no change for the list of people.
    act(() => binding.options.onRemoteCursorsChange(grace(6)));
    expect(result.current.collaboratorLines).toBe(before);
    act(() => binding.options.onRemoteCursorsChange(grace(9)));
    expect(result.current.collaboratorLines).toEqual({ grace: 3 });
  });

  it("goes to someone, now or when their cursor shows up", async () => {
    const { result, binding } = await connected();
    expect(result.current.revealCollaborator("grace")).toBe(true);
    binding.revealCollaborator.mockClear();
    act(() => result.current.followCollaboratorOnOpen("grace"));
    act(() => binding.options.onRemoteCursorsChange([{ clientId: "bob", index: 0 }]));
    expect(binding.revealCollaborator).not.toHaveBeenCalled();
    act(() => binding.options.onRemoteCursorsChange(grace(5)));
    act(() => binding.options.onRemoteCursorsChange(grace(9)));
    expect(binding.revealCollaborator).toHaveBeenCalledExactlyOnceWith("grace");
  });

  it("stops waiting for someone after a while", async () => {
    const { result, binding } = await connected();
    act(() => result.current.followCollaboratorOnOpen("grace"));
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 3_600_000);
    act(() => binding.options.onRemoteCursorsChange(grace(5)));
    expect(binding.revealCollaborator).not.toHaveBeenCalled();
  });

  it("has nobody to go to in a file that is not shared", () => {
    const { result } = setup({ collaborationState: { enabled: false, users: [] } });
    expect(result.current.revealCollaborator("grace")).toBe(false);
  });
});

describe("the change history", () => {
  const typed = { kind: "local", before: "One", after: "One two", start: 3 };

  it("sends what I changed when the window is hidden, not when it is shown", async () => {
    api.hasDiscussion = () => true;
    const { binding } = await connected();
    binding.options.onTextTransaction(typed);
    const visibility = vi.spyOn(document, "visibilityState", "get");
    visibility.mockReturnValue("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    expect(api.sendProjectHistory).not.toHaveBeenCalled();
    visibility.mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.waitFor(() => expect(api.sendProjectHistory).toHaveBeenCalledOnce());
    const [projectId, changes] = api.sendProjectHistory.mock.lastCall;
    expect(projectId).toBe("p");
    expect(changes).toHaveLength(1);
    expect(changes[0].path).toBe("main.tex");
  });

  it("is not recorded where the server keeps none", async () => {
    api.hasDiscussion = () => false;
    const { binding } = await connected();
    expect(binding.options.onTextTransaction).toBeUndefined();
  });
});

describe("the visual view", () => {
  it("shares edits without a code editor, both ways", async () => {
    const { result, binding, state, ctx } = await connected({
      latexEditorView: "visual",
    });
    expect(binding.options.editor).toBeNull();
    act(() => binding.options.onTextChange("From Grace"));
    expect(ctx.documentsRef.current[0].content).toBe("From Grace");
    act(() => result.current.handleVisualEditorChange(file.path, "From me"));
    expect(binding.replaceText).toHaveBeenCalledExactlyOnceWith("From me");
    expect(state.documents[0].content).toBe("From me");
  });

  it("does not send another file's edit into this one", async () => {
    const other = { ...file, path: "/p/b.tex", relativePath: "b.tex" };
    const { result, binding } = await connected({
      latexEditorView: "visual",
      documents: [file, other],
      documentsRef: { current: [file, other] },
    });
    act(() => result.current.handleVisualEditorChange(other.path, "Elsewhere"));
    expect(binding.replaceText).not.toHaveBeenCalled();
  });
});

describe("people who want to join", () => {
  const ask = [
    { clientId: "g", name: "Grace" },
    { clientId: "b", name: "" },
  ];

  it("tells me outside the app too, when I am elsewhere", async () => {
    const shown = vi.fn();
    vi.stubGlobal("Notification", function (...args: unknown[]) {
      shown(...args);
    });
    vi.spyOn(document, "hasFocus").mockReturnValue(false);
    const { binding, state } = await connected();
    act(() => binding.options.onJoinRequests(ask));
    expect(state.statusMessage).toBe("Grace, Someone want to join your project.");
    expect(state.shareDialogOpen).toBe(true);
    expect(shown).toHaveBeenCalledExactlyOnceWith("LatexDo", {
      body: expect.stringContaining("Open LatexDo to allow it."),
    });
  });

  it.each(["do-not-disturb", "reading"])(
    "sends no system popup in %s",
    async (mode) => {
      const shown = vi.fn();
      vi.stubGlobal("Notification", function () {
        shown();
      });
      localStorage.setItem("latexdo.notificationMode", mode);
      vi.spyOn(document, "hasFocus").mockReturnValue(false);
      const { binding, state } = await connected();
      act(() => binding.options.onJoinRequests(ask));
      localStorage.removeItem("latexdo.notificationMode");
      expect(shown).not.toHaveBeenCalled();
      expect(state.shareDialogOpen).toBe(true);
    },
  );

  it("still shows them when notifications are turned off", async () => {
    vi.stubGlobal("Notification", function () {
      throw new Error("blocked");
    });
    vi.spyOn(document, "hasFocus").mockReturnValue(false);
    const { binding, state } = await connected();
    act(() => binding.options.onJoinRequests(ask));
    expect(state.shareDialogOpen).toBe(true);
  });

  it("stops asking the server once it says I am not the owner", async () => {
    vi.useFakeTimers();
    api.getCollaborationPermissions.mockResolvedValue({
      permissions: [],
      isAdmin: false,
    });
    setup();
    await act(() => vi.advanceTimersByTimeAsync(0));
    const asked = api.getCollaborationPermissions.mock.calls.length;
    await act(() => vi.advanceTimersByTimeAsync(120_000));
    expect(api.getCollaborationPermissions).toHaveBeenCalledTimes(asked);
  });

  it("keeps asking after one failed check", async () => {
    vi.useFakeTimers();
    api.getCollaborationPermissions.mockRejectedValue(new Error("offline"));
    setup();
    await act(() => vi.advanceTimersByTimeAsync(0));
    const asked = api.getCollaborationPermissions.mock.calls.length;
    await act(() => vi.advanceTimersByTimeAsync(31_000));
    expect(api.getCollaborationPermissions.mock.calls.length).toBeGreaterThan(asked);
  });
});

it("tells the discussion when there is something new", async () => {
  const { result, binding } = await connected();
  expect(() => binding.options.onDiscussionChanged(1)).not.toThrow();
  const refetch = vi.fn();
  result.current.discussionSignalRef.current = refetch;
  binding.options.onDiscussionChanged(7);
  expect(refetch).toHaveBeenCalledExactlyOnceWith(7);
});

it("marks a file as out of step when it is left before its edits were sent", async () => {
  const { binding, state, unmount } = await connected();
  act(() => binding.options.onSynced());
  expect([...state.realtimeReadyDocuments]).toEqual(["main.tex"]);
  binding.live = false;
  unmount();
  expect(binding.destroy).toHaveBeenCalledOnce();
  expect([...state.realtimeReadyDocuments]).toEqual([]);
});

describe("sharing without a link to copy", () => {
  it("says the link was renewed", async () => {
    const { result, state } = setup();
    await act(() => result.current.regenerateCollaborationLink());
    expect(state.statusMessage).toBe("Collaboration link regenerated.");
  });

  it("asks for a shared project before exporting one", async () => {
    const { result, state } = setup({
      projectIdRef: { current: "" },
      projectId: "",
      collaborationState: { enabled: false, users: [] },
    });
    await act(() => result.current.exportSharedProject());
    expect(state.statusMessage).toBe("Open a shared project to export it.");
    expect(api.exportSharedProject).not.toHaveBeenCalled();
  });
});
