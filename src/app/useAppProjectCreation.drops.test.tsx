/* eslint-disable @typescript-eslint/no-explicit-any */
// Dropping files into the editor, and templates that cannot be created.
import { act, cleanup, render, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { welcomeTemplates } from "../features/settings/settings";
import type { AppCtx09 } from "./appContext";
import { useAppProjectCreation } from "./useAppProjectCreation";

const api = {
  createProject: vi.fn(),
  writeFile: vi.fn(),
  createFolder: vi.fn(),
  getDroppedFilePaths: vi.fn(),
  importExternalFiles: vi.fn(),
  onHostSharingChanged: vi.fn(() => () => undefined),
};
function setup(overrides: Record<string, any> = {}) {
  const values: Record<string, any> = {
    activeDocumentIsLatex: true,
    collaborationAvailable: false,
    collaborationState: { enabled: false, users: [] },
    hostingAvailable: false,
    hideProjectEntries: false,
    projectId: "p",
    templateCreating: null,
    refreshProject: vi.fn(async () => []),
    loadProject: vi.fn(async () => undefined),
    documentsRef: { current: [] },
    projectEntriesRef: { current: [] },
    projectIdRef: { current: "p" },
    ...overrides,
    then: undefined,
  };
  const ctx: any = new Proxy(values, {
    get: (target, name: string) =>
      name in target
        ? target[name]
        : (target[name] = name.endsWith("Ref") ? { current: null } : vi.fn()),
  });
  return { ctx, ...renderHook(() => useAppProjectCreation(ctx as AppCtx09)) };
}
const drop = (names: string[]) => {
  api.getDroppedFilePaths.mockReturnValue(names.map((name) => `/desk/${name}`));
  return {
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
    clientX: 1,
    clientY: 1,
    dataTransfer: { files: names.map((name) => new File(["x"], name)), types: [] },
  } as any;
};

beforeEach(() => {
  for (const mock of Object.values(api)) mock.mockReset();
  api.onHostSharingChanged.mockReturnValue(() => undefined);
  api.createFolder.mockResolvedValue(undefined);
  window.latexdo = api as unknown as typeof window.latexdo;
});
afterEach(cleanup);

describe("dropping files into the editor", () => {
  it.each([
    [
      "an image into a bibliography",
      "plot.png",
      { activeDocumentIsLatex: false },
      "Drop images into a LaTeX file to insert image code.",
    ],
    [
      "an image without a project",
      "plot.png",
      { projectIdRef: { current: "" } },
      "Open a project before importing images.",
    ],
    [
      "a file without a project",
      "notes.txt",
      { projectIdRef: { current: "" } },
      "Open a project before dropping files into the editor.",
    ],
  ])("explains why it cannot take %s", async (_, name, overrides, reason) => {
    const { ctx, result } = setup(overrides);
    await act(() => result.current.handleEditorFileDrop(drop([name])));
    expect(ctx.setStatusMessage).toHaveBeenLastCalledWith(reason);
    expect(api.importExternalFiles).not.toHaveBeenCalled();
  });

  it("inserts no code for an image that could not be copied", async () => {
    api.importExternalFiles.mockRejectedValue(new Error("Disk full"));
    const { ctx, result } = setup();
    await act(() => result.current.handleEditorFileDrop(drop(["plot.png"])));
    expect(ctx.setStatusMessage).toHaveBeenLastCalledWith("Disk full");
    expect(ctx.insertLatexBlockAtEditorPosition).not.toHaveBeenCalled();
  });
});

describe("templates", () => {
  it("shows an icon for every template on the start page", () => {
    const { result } = setup();
    for (const template of welcomeTemplates) {
      const { container, unmount } = render(
        <>{result.current.renderTemplateIcon(template)}</>,
      );
      expect(container.querySelector("svg"), template.id).not.toBeNull();
      unmount();
    }
  });

  it("does nothing when the folder choice is cancelled", async () => {
    api.createProject.mockResolvedValue(null);
    const { ctx, result } = setup();
    await act(() => result.current.createProjectFromTemplate(welcomeTemplates[0]));
    expect(api.writeFile).not.toHaveBeenCalled();
    expect(ctx.loadProject).not.toHaveBeenCalled();
    expect(ctx.setTemplateCreating).toHaveBeenLastCalledWith(null);
  });

  it("says why a template could not be created, and can be tried again", async () => {
    api.createProject.mockRejectedValue("denied");
    const { ctx, result } = setup();
    await act(() => result.current.createProjectFromTemplate(welcomeTemplates[0]));
    expect(ctx.setStatusMessage).toHaveBeenLastCalledWith(
      `Could not create ${welcomeTemplates[0].name} project`,
    );
    expect(ctx.setTemplateCreating).toHaveBeenLastCalledWith(null);
  });
});
