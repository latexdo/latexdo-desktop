import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppCtx } from "../appContext";

type Props = Record<string, (...args: unknown[]) => unknown>;
const captured = vi.hoisted(() => ({
  tree: null as unknown,
  share: null as unknown,
}));
vi.mock("../../FileTree", async (original) => ({
  ...(await original<object>()),
  default: (props: unknown) => {
    captured.tree = props;
    return null;
  },
}));
vi.mock("../../components/ShareProjectDialog", () => ({
  ShareProjectDialog: (props: unknown) => {
    captured.share = props;
    return null;
  },
}));

import { renderWelcomePage } from "./editorPaneView";
import { renderShareProjectDialog } from "./mainAreaAndAiSettingsView";
import { renderFileTree, renderReviewFiles } from "./titlebarAndSidebarView";

/** A context whose unspecified members are spies. */
function makeCtx(values: Record<string, unknown> = {}) {
  const spies = new Map<string, ReturnType<typeof vi.fn>>();
  return new Proxy(values, {
    get(target, key: string) {
      if (key in target) return target[key];
      if (!spies.has(key))
        spies.set(
          key,
          vi.fn(async () => undefined),
        );
      return spies.get(key);
    },
  }) as unknown as AppCtx & Record<string, ReturnType<typeof vi.fn>>;
}

const writeText = vi.fn();
beforeEach(() => {
  writeText.mockReset().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { platform: "test", clipboard: { writeText } });
  window.latexdo = { runtime: "desktop" } as unknown as typeof window.latexdo;
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("the welcome page", () => {
  it("starts everything it offers", () => {
    const template = { id: "t", name: "Article", summary: "Plain", files: "1 file" };
    const ctx = makeCtx({
      availableWelcomeTemplates: [template],
      renderTemplateIcon: () => null,
      hasVisibleProject: true,
      templateCreating: null,
      docxImporting: false,
      markdownImporting: false,
      paperReviewImporting: false,
      pdfImporting: false,
    });
    render(renderWelcomePage(ctx));
    for (const [name, method, args] of [
      [/My projects/, "setOnlineProjectsOpen", [true]],
      [/Review Paper/, "reviewPaper", []],
      [/New Research Space/, "createResearchSpace", []],
      [/New File/, "openCreateDialog", ["file"]],
      [/Import DOCX/, "importDocx", []],
      [/Import Markdown/, "importMarkdown", []],
      [/Convert PDF/, "importPdf", []],
      [/Article/, "createProjectFromTemplate", [template]],
    ] as const) {
      fireEvent.click(screen.getByRole("button", { name }));
      expect(ctx[method], method).toHaveBeenCalledWith(...args);
    }
    fireEvent.click(screen.getByRole("button", { name: /Open Folder/ }));
    expect(ctx.openProject).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Support it" }));
    expect(ctx.openExternalLink).toHaveBeenCalledOnce();
  });

  it("offers local projects and new files only where they exist", () => {
    window.latexdo = { runtime: "browser" } as unknown as typeof window.latexdo;
    render(
      renderWelcomePage(
        makeCtx({ availableWelcomeTemplates: [], hasVisibleProject: false }),
      ),
    );
    expect(screen.queryByRole("button", { name: /My projects/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /New File/ })).toBeNull();
  });
});

describe.each([
  ["the file tree", renderFileTree],
  ["the files beside a review", renderReviewFiles],
])("%s", (_name, view) => {
  const folder = { type: "directory", relativePath: "ch", path: "/p/ch", children: [] };
  const file = { type: "file", relativePath: "ch/a.tex", path: "/p/ch/a.tex" };

  it("passes each action on", async () => {
    const rootFileRef = { current: "main.tex" };
    const ctx = makeCtx({
      projectId: "p",
      activePath: null,
      projectEntries: [folder, { ...file, relativePath: "main.tex", path: "/p/m" }],
      rootFileRef,
    });
    render(view(ctx));
    const tree = captured.tree as Props;
    tree.onSetRootFile(file);
    expect(rootFileRef.current).toBe("ch/a.tex");
    expect(ctx.setRootFile).toHaveBeenCalledWith("ch/a.tex");
    for (const [prop, args, method, expected] of [
      ["onCompileFile", [file], "compileEntry", [file]],
      [
        "onImportExternalFiles",
        [["x"], folder],
        "importExternalFiles",
        [["x"], folder],
      ],
      [
        "onCreateFileInDirectory",
        [folder],
        "openCreateDialogInDirectory",
        ["file", folder],
      ],
      [
        "onCreateFolderInDirectory",
        [folder],
        "openCreateDialogInDirectory",
        ["folder", folder],
      ],
      ["onCopyRelativePath", [file], "copyRelativePath", [file]],
      ["onRevealFile", [file], "revealGitFile", ["ch/a.tex"]],
      ["onRenameEntry", [file, "b.tex"], "moveEntry", ["/p/ch/a.tex", null, "b.tex"]],
      ["onDeleteEntry", [file], "deleteEntry", [file]],
      ["onDuplicateEntry", [file], "copyEntry", ["/p/ch/a.tex", folder]],
      ["onPasteEntry", ["/p/m", "cut", folder], "moveEntry", ["/p/m", folder]],
      ["onPasteEntry", ["/p/m", "copy", folder], "copyEntry", ["/p/m", folder]],
    ] as const) {
      tree[prop](...args);
      expect(ctx[method], prop).toHaveBeenLastCalledWith(...expected);
    }
    // At the top of the project there is no parent folder.
    tree.onDuplicateEntry({ ...file, relativePath: "main.tex", path: "/p/m" });
    expect(ctx.copyEntry).toHaveBeenLastCalledWith("/p/m", null);

    await act(async () => void tree.onCopyPath(file));
    expect(writeText).toHaveBeenCalledWith("/p/ch/a.tex");
    expect(ctx.setStatusMessage).toHaveBeenLastCalledWith(
      expect.stringContaining("Copied"),
    );
    writeText.mockRejectedValue(new Error("denied"));
    await act(async () => void tree.onCopyPath(file));
    expect(ctx.setStatusMessage).toHaveBeenLastCalledWith("Could not copy the path.");
  });
});

describe("the Share window", () => {
  function open(values: Record<string, unknown> = {}) {
    const adminOffers = {
      withdraw: vi.fn(),
      offer: null,
      answering: false,
      answer: vi.fn(async () => undefined),
    };
    const ctx = makeCtx({
      projectId: "p",
      projectIdRef: { current: "p" },
      collaborationState: { enabled: true, hosted: true, shareUrl: "https://s" },
      joinWaitingMessage: "Waiting",
      joinCollaborationError: "Refused",
      adminOffers,
      ...values,
    });
    render(renderShareProjectDialog(ctx));
    return { ctx, adminOffers, dialog: captured.share as Props };
  }

  it("passes each action on", async () => {
    const { ctx, adminOffers, dialog } = open();
    for (const [prop, args, method, expected] of [
      ["onGoToCollaborator", ["bob"], "goToCollaborator", ["bob"]],
      ["onStartSharing", ["internet"], "createCollaborationLink", ["internet"]],
      ["onStopSharing", [], "stopCollaboration", []],
      ["onSaveToFolder", [], "saveSharedProjectToFolder", []],
      ["onReturnToFolder", [], "returnToOwnFolder", []],
      ["onRequireApprovalChange", [true], "changeCollaborationApproval", [true]],
      [
        "onResolveRequest",
        ["bob", false],
        "resolveCollaborationRequest",
        ["bob", false],
      ],
      ["onEditName", [], "setProfileOpen", [true]],
      ["onJoin", [], "joinCollaborationFromDialog", []],
      ["onRegenerate", [], "regenerateCollaborationLink", []],
      ["onRefreshPermissions", [], "loadCollaborationPermissions", ["p"]],
    ] as const) {
      await act(async () => void dialog[prop](...args));
      expect(ctx[method], prop).toHaveBeenLastCalledWith(...expected);
    }
    dialog.onAnswerAdminOffer(true);
    expect(adminOffers.answer).toHaveBeenCalledWith(true);
  });

  it("stops waiting when the invitation changes or the window closes", () => {
    const { ctx, dialog } = open();
    dialog.onJoinTokenChange("new");
    expect(ctx.setJoinTokenDraft).toHaveBeenCalledWith("new");
    expect(ctx.setJoinCollaborationError).toHaveBeenCalledWith("");
    dialog.onClose();
    expect(ctx.cancelJoinCollaboration).toHaveBeenCalledTimes(2);
    expect(ctx.setShareDialogOpen).toHaveBeenLastCalledWith(false);
  });

  it("offers folders only for a project shared from this computer", () => {
    const { dialog } = open({ collaborationState: { enabled: true, hosted: false } });
    expect(dialog.onSaveToFolder).toBeUndefined();
    expect(dialog.onReturnToFolder).toBeUndefined();
  });

  it("says what was copied, for a moment", async () => {
    vi.useFakeTimers();
    const { ctx, dialog } = open();
    for (const [text, message] of [
      ["https://x/join#abc", "Link copied"],
      ["https://s", "Collaboration link copied"],
      ["secret", "Collaboration token copied"],
    ]) {
      await act(async () => void dialog.onCopy(text));
      expect(ctx.setStatusMessage).toHaveBeenLastCalledWith(message);
    }
    expect(ctx.setCollaborationCopied).toHaveBeenLastCalledWith(true);
    vi.advanceTimersByTime(2000);
    expect(ctx.setCollaborationCopied).toHaveBeenLastCalledWith(false);
  });
});
