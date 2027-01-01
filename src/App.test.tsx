import { forgetEnvironment } from "./features/environments/environment";
import { forgetReviewedPapers } from "./features/reviewing/reviewedPapers";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { savePdfAnnotation } from "./features/pdfResearch/annotations/AnnotationStore";
import type { PdfAnnotation } from "./features/pdfResearch/domain/PdfAnnotation";
import {
  localPdfPath,
  researchDocumentId,
} from "./features/pdfResearch/domain/ResearchDocument";
import App from "./App";
import * as aiClient from "./features/ai/aiClient";
import { createEditorHarness } from "./__tests__/editorHarness";
import { fallbackExtensionCatalog, type LatexDoExtensionCatalog } from "./extensions";
import { aiConfigStorageKey, defaultAiConfig } from "./features/ai/aiConfig";
import { findLocalModel } from "./features/ai/aiModels";
import {
  bookmarkKey,
  bookmarksStorageKey,
  defaultSettings,
  installedExtensionsStorageKey,
  legalPolicyVersion,
  legalPrivacyUrl,
  legalTermsUrl,
  settingsStorageKey,
} from "./features/settings/settings";
import { saveTipsState, tipPacing } from "./features/onboarding/tips/featureTips";
import { tipTickMs } from "./features/onboarding/tips/useFeatureTips";
import type { AiSystemCapabilities } from "./features/ai/aiTypes";
import type {
  GitDiffSession,
  GitGraphCommit,
  GitStatusSummary,
  OpenProject,
  ProjectEntry,
  ProofreadingSettings,
  SpellCheckerSettings,
  UpdateAttemptResolution,
  UpdateCheckResult,
  UpdateDownloadProgress,
  UpdateInstallResult,
  WhatsNewResult,
} from "./types";

const editorChangeHandlers = vi.hoisted(
  () => new Map<string, (value: string) => void>(),
);
const editorLifecycle = vi.hoisted(() => ({
  beforeMount: null as null | ((instance: any) => void),
  onMount: null as null | ((editor: any) => void),
}));
vi.mock("./features/editor/nextEdit/monacoNextEditAdapter", () => ({
  installMonacoNextEdit: () => ({ dispose: vi.fn(), updateConfig: vi.fn() }),
}));

const editorOptionsByPath = vi.hoisted(() => new Map<string, unknown>());

vi.mock("@monaco-editor/react", async () => {
  const React = await vi.importActual<typeof import("react")>("react");

  return {
    default: ({
      defaultValue,
      value,
      onChange,
      path,
      options,
    }: {
      defaultValue?: string;
      value?: string;
      onChange?: (value: string) => void;
      path?: string;
      options?: unknown;
    }) => {
      if (path) {
        editorChangeHandlers.set(path, (nextValue) => onChange?.(nextValue));
        editorOptionsByPath.set(path, options);
      }
      return React.createElement("textarea", {
        "aria-label": "mock editor",
        value: value ?? defaultValue ?? "",
        onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) =>
          onChange?.(event.currentTarget.value),
      });
    },
    DiffEditor: () =>
      React.createElement("div", {
        "data-testid": "mock-diff-editor",
      }),
    loader: {
      config: vi.fn(),
    },
  };
});

vi.mock("./components/MonacoEditor", async () => {
  const React = await vi.importActual<typeof import("react")>("react");

  return {
    MonacoEditor: ({
      defaultValue,
      value,
      onChange,
      path,
      options,
      beforeMount,
      onMount,
    }: {
      defaultValue?: string;
      value?: string;
      onChange?: (value: string) => void;
      path?: string;
      options?: unknown;
      beforeMount?: (instance: any) => void;
      onMount?: (editor: any) => void;
    }) => {
      editorLifecycle.beforeMount = beforeMount ?? null;
      editorLifecycle.onMount = onMount ?? null;
      if (path) {
        editorChangeHandlers.set(path, (nextValue) => onChange?.(nextValue));
        editorOptionsByPath.set(path, options);
      }
      return React.createElement("textarea", {
        "aria-label": "mock editor",
        value: value ?? defaultValue ?? "",
        onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) =>
          onChange?.(event.currentTarget.value),
      });
    },
    MonacoDiffEditor: () =>
      React.createElement("div", {
        "data-testid": "mock-diff-editor",
      }),
  };
});

vi.mock("./monaco", () => ({
  monaco: {
    Range: class {
      constructor(
        readonly startLineNumber: number,
        readonly startColumn: number,
        readonly endLineNumber: number,
        readonly endColumn: number,
      ) {}
    },
    editor: {
      ScrollType: {
        Smooth: 1,
      },
    },
  },
}));

vi.mock("./collaboration/MonacoCollaborationBinding", () => ({
  MonacoCollaborationBinding: class {
    readonly key: string;

    constructor(options: {
      projectId: string;
      relativePath: string;
      shareToken?: string;
    }) {
      this.key = `${options.projectId}:${options.relativePath}:${options.shareToken ?? ""}`;
    }

    destroy() {
      // Collaboration transport is outside the App UI tests.
    }
  },
}));

vi.mock("./collaboration/CollaborationContext", () => ({
  useCollaborationContext: () => ({
    apiBaseUrl: "https://collab.example.org",
    clientName: "",
    color: "#2f6fdb",
  }),
}));

// jsdom has no database to keep the PDFs in.
const keptPdfs = vi.hoisted(() => new Map<string, Uint8Array>());
vi.mock("./features/reviewing/pdfStore", () => ({
  keepPdf: async (id: string, data: Uint8Array) => void keptPdfs.set(id, data),
  readKeptPdf: async (id: string) => keptPdfs.get(id) ?? null,
  dropPdf: async (id: string) => void keptPdfs.delete(id),
}));

vi.mock("./PdfPreview", () => ({
  default: ({
    data,
    onNavigate,
  }: {
    data?: Uint8Array;
    onNavigate?: (location: {
      page: number;
      x: number;
      y: number;
      word?: string;
    }) => void;
  }) => (
    <button
      type="button"
      data-testid="mock-pdf-preview"
      data-pdf-bytes={data?.byteLength ?? 0}
      onClick={() => onNavigate?.({ page: 2, x: 42, y: 84, word: "Text" })}
    >
      PDF preview
    </button>
  ),
}));

vi.mock("./TikzCanvas", () => ({
  default: () => <div data-testid="mock-tikz-canvas" />,
}));

vi.mock("./TableCanvas", () => ({
  default: () => <div data-testid="mock-table-canvas" />,
}));

const project: OpenProject = {
  id: "project-1",
  rootPath: "/Users/omar/project",
  name: "paper",
};

const researchSpaceProject: OpenProject = {
  id: "space:/Users/omar/research/research.latexdo-space",
  rootPath: "/Users/omar/research/research.latexdo-space",
  name: "Research Space",
  researchSpace: {
    schemaVersion: 1,
    name: "Research Space",
    filePath: "/Users/omar/research/research.latexdo-space",
    folders: [
      {
        name: "paper-a",
        path: "/Users/omar/research/paper-a",
        kind: "paper",
      },
      {
        name: "shared-bib",
        path: "/Users/omar/research/shared-bib",
        kind: "bibliography",
      },
    ],
  },
};

let menuCommandListener: ((command: string) => void) | null = null;

const entries: ProjectEntry[] = [
  {
    name: "main.tex",
    path: "/Users/omar/project/main.tex",
    relativePath: "main.tex",
    type: "file",
  },
];

const researchSpaceEntries: ProjectEntry[] = [
  {
    name: "paper-a",
    path: "/Users/omar/research/paper-a",
    relativePath: "paper-a",
    type: "directory",
    children: [
      {
        name: "main.tex",
        path: "/Users/omar/research/paper-a/main.tex",
        relativePath: "paper-a/main.tex",
        type: "file",
      },
    ],
  },
  {
    name: "shared-bib",
    path: "/Users/omar/research/shared-bib",
    relativePath: "shared-bib",
    type: "directory",
    children: [
      {
        name: "references.bib",
        path: "/Users/omar/research/shared-bib/references.bib",
        relativePath: "shared-bib/references.bib",
        type: "file",
      },
    ],
  },
];

const defaultSpellCheckerSettings: SpellCheckerSettings = {
  enabled: true,
  languages: ["en-US"],
  customWords: [],
  availableLanguages: ["en-US", "en-GB"],
  usesSystemLanguage: false,
};

const defaultProofreadingSettings: ProofreadingSettings = {
  enabled: true,
  serverUrl: "https://api.languagetool.org/v2/check",
  language: "auto",
  picky: false,
  motherTongue: "",
};

const defaultUpdateResult: UpdateCheckResult = {
  currentVersion: "0.1.0",
  latestVersion: "0.1.0",
  releaseUrl: null,
  updateAvailable: false,
};

const GB = 1024 ** 3;
const highRamCapabilities: AiSystemCapabilities = {
  totalRamBytes: 32 * GB,
  freeRamBytes: 16 * GB,
  totalStorageBytes: 256 * GB,
  freeStorageBytes: 128 * GB,
  modelStoragePath: "/Users/ada/Library/Application Support/LatexDo/models",
  platform: "darwin",
  arch: "arm64",
  cpuCount: 10,
  localAiAvailable: true,
};

const workingTreeDiffSession: GitDiffSession = {
  id: "main.tex:index:working-tree",
  relativePath: "main.tex",
  originalRef: { kind: "index" },
  modifiedRef: { kind: "working-tree" },
  originalContent: "old",
  modifiedContent: "new",
  originalLabel: "Index",
  modifiedLabel: "Working Tree",
  status: "modified",
  language: "latex",
};

const stagedDiffSession: GitDiffSession = {
  ...workingTreeDiffSession,
  id: "main.tex:head:index",
  originalRef: { kind: "commit", hash: "abcdef1234567890" },
  modifiedRef: { kind: "index" },
  originalLabel: "HEAD",
  modifiedLabel: "Index",
  originalShortHash: "abcdef1",
};

function installLatexDoMock(options?: {
  extensionCatalog?: LatexDoExtensionCatalog;
  gitStatus?: GitStatusSummary;
  proofreadingSettings?: ProofreadingSettings;
  updateResult?: UpdateCheckResult;
  updateNowResult?: UpdateInstallResult;
}) {
  const updateResult = options?.updateResult ?? defaultUpdateResult;
  const updateNowResult =
    options?.updateNowResult ??
    ({
      ...updateResult,
      installerPath: null,
      opened: false,
    } satisfies UpdateInstallResult);
  const api = {
    runtime: "desktop",
    library: {
      snapshot: vi.fn().mockResolvedValue({
        libraries: [{ id: "MAIN2222", name: "My library" }],
        items: [],
        collections: [],
        storagePath: "",
      }),
      onChanged: vi.fn(() => () => undefined),
    },
    openProject: vi.fn().mockResolvedValue(project),
    createProject: vi.fn().mockResolvedValue(project),
    createResearchSpace: vi.fn().mockResolvedValue(researchSpaceProject),
    saveResearchSpaceAs: vi.fn().mockResolvedValue(researchSpaceProject),
    addFolderToResearchSpace: vi.fn().mockResolvedValue(researchSpaceProject),
    getMenuShortcuts: vi.fn().mockResolvedValue([
      { menu: "File", label: "Save", keys: "⌘S", editorOnly: false },
      { menu: "Go", label: "Go to File", keys: "⌘P", editorOnly: false },
      { menu: "Go", label: "Go to Line", keys: "⌃G", editorOnly: true },
    ]),
    listProject: vi.fn(async (projectId: string) =>
      projectId === researchSpaceProject.id ? researchSpaceEntries : entries,
    ),
    readFile: vi
      .fn()
      .mockResolvedValue(
        "\\documentclass{article}\n\\begin{document}\nText\n\\end{document}\n",
      ),
    writeFile: vi.fn().mockResolvedValue(undefined),
    fileExists: vi.fn().mockResolvedValue(false),
    createFile: vi.fn().mockResolvedValue("chapter.tex"),
    createFolder: vi.fn().mockResolvedValue("chapters"),
    getDroppedFilePaths: vi.fn().mockReturnValue([]),
    importExternalFiles: vi.fn().mockResolvedValue([]),
    chooseImportExternalFiles: vi.fn().mockResolvedValue([]),
    importDocx: vi.fn().mockResolvedValue(null),
    importMarkdown: vi.fn().mockResolvedValue(null),
    importPdf: vi.fn().mockResolvedValue(null),
    pdfToProject: vi.fn().mockResolvedValue(null),
    // The panel with the output is a part of Developer Mode.
    getDeveloperState: vi.fn().mockResolvedValue({ enabled: true, borders: false }),
    onDeveloperChanged: vi.fn(() => () => undefined),
    moveEntry: vi.fn().mockResolvedValue("main.tex"),
    cancelCompile: vi.fn().mockResolvedValue(true),
    compileAsymptote: vi.fn().mockResolvedValue({
      ok: true,
      pdfPath: "drawing.pdf",
      durationMs: 10,
      output: "",
      diagnostics: [],
    }),
    getCollaborationState: vi.fn().mockResolvedValue({ enabled: false, users: [] }),
    createCollaborationLink: vi.fn().mockResolvedValue({
      enabled: true,
      users: [],
      token: "share-token",
      shareUrl: "https://latexdo.org/#share=share-token",
    }),
    rotateCollaborationLink: vi
      .fn()
      .mockResolvedValue({ enabled: true, users: [], token: "new-token" }),
    updateCollaborationPresence: vi
      .fn()
      .mockResolvedValue({ enabled: true, users: [], token: "share-token" }),
    joinCollaboration: vi.fn().mockResolvedValue({
      project,
      collaboration: { enabled: true, users: [], token: "joined-token" },
    }),
    getCollaborationPermissions: vi
      .fn()
      .mockResolvedValue({ permissions: [], isAdmin: true, currentUserRole: "admin" }),
    updateCollaborationPermission: vi.fn().mockResolvedValue(undefined),
    removeCollaborator: vi.fn().mockResolvedValue(undefined),
    hostsProjectsLocally: false,
    stopCollaboration: vi.fn().mockResolvedValue({ enabled: false, users: [] }),
    setCollaborationApproval: vi.fn(),
    resolveCollaborationRequest: vi.fn(),
    saveSharedProjectToFolder: vi.fn().mockResolvedValue({ saved: false }),
    deleteSharedProject: vi.fn().mockResolvedValue(undefined),
    openSharedProjectFolder: vi.fn().mockResolvedValue(null),
    onHostSharingChanged: vi.fn(() => () => undefined),
    getGitStatus: vi.fn().mockResolvedValue(
      options?.gitStatus ?? {
        isRepo: true,
        branch: "main",
        entries: [],
      },
    ),
    stageGitFile: vi.fn().mockResolvedValue(undefined),
    unstageGitFile: vi.fn().mockResolvedValue(undefined),
    commitGit: vi.fn().mockResolvedValue(undefined),
    getGitRepositoryInfo: vi.fn().mockResolvedValue({
      remotes: ["origin"],
      branches: [
        {
          name: "main",
          kind: "local",
          current: true,
          upstream: "origin/main",
          shortHash: "abc1234",
          subject: "Draft",
        },
      ],
      stashCount: 0,
      headSubject: "Draft",
      hasCommits: true,
    }),
    runGitAction: vi.fn().mockResolvedValue({ message: "Done." }),
    getGitGraph: vi.fn().mockResolvedValue({
      scope: "repo",
      target: null,
      commits: [],
      hasMore: false,
    }),
    getGitDiffForCommitMessage: vi.fn().mockResolvedValue(""),
    getGitDiff: vi.fn().mockResolvedValue({ path: "main.tex", diff: "" }),
    discardGitFile: vi.fn().mockResolvedValue({ discarded: false }),
    stageAllGit: vi.fn().mockResolvedValue(undefined),
    unstageAllGit: vi.fn().mockResolvedValue(undefined),
    discardAllGit: vi.fn().mockResolvedValue({ discarded: false }),
    getGitEditorDiff: vi.fn(
      async (_projectId: string, _path: string, area = "changes") =>
        area === "staged" ? stagedDiffSession : workingTreeDiffSession,
    ),
    getGitHistory: vi.fn().mockResolvedValue({
      scope: "repo",
      target: null,
      commits: [],
    }),
    getGitCommitDetails: vi.fn().mockResolvedValue({
      hash: "abcdef1",
      shortHash: "abcdef1",
      summary: "Commit",
      body: "Commit body",
      authorName: "Omar",
      authorEmail: "omar@example.com",
      authoredAt: "2026-07-10T10:00:00Z",
      committerName: "Omar",
      committerEmail: "omar@example.com",
      committedAt: "2026-07-10T10:00:00Z",
      parents: [],
      refs: [],
      changedFiles: [],
    }),
    getGitCommitFileDiff: vi.fn().mockResolvedValue({
      ...workingTreeDiffSession,
      id: "main.tex:parent:commit",
      originalRef: { kind: "empty" },
      modifiedRef: { kind: "commit", hash: "abcdef1234567890" },
      originalLabel: "Empty",
      modifiedLabel: "abcdef1",
    }),
    getGitBlame: vi.fn().mockResolvedValue([]),
    revealGitFile: vi.fn().mockResolvedValue(undefined),
    onGitChanged: vi.fn(() => vi.fn()),
    checkForUpdates: vi.fn().mockResolvedValue(updateResult),
    updateNow: vi.fn().mockResolvedValue(updateNowResult),
    lastUpdateStatus: vi.fn().mockResolvedValue({
      status: "none",
      currentVersion: "0.3.0",
      expectedVersion: null,
    } satisfies UpdateAttemptResolution),
    getWhatsNew: vi.fn().mockResolvedValue({
      fromVersion: null,
      toVersion: "0.3.0",
      releases: [],
      shouldPresent: false,
      notesAvailable: false,
    } satisfies WhatsNewResult),
    markWhatsNewPresented: vi.fn().mockResolvedValue({ ok: true }),
    openReleaseNotesPage: vi.fn().mockResolvedValue({ opened: true }),
    onWhatsNewOpen: vi.fn((_callback: () => void) => vi.fn()),
    onUpdateProgress: vi.fn((_callback: (progress: UpdateDownloadProgress) => void) =>
      vi.fn(),
    ),
    onCompileProgress: vi.fn(
      (_callback: (payload: { projectId: string; progress: number }) => void) =>
        vi.fn(),
    ),
    openReleasesPage: vi.fn().mockResolvedValue(undefined),
    openExternalUrl: vi.fn().mockResolvedValue(undefined),
    fetchScholarlyJson: vi.fn().mockResolvedValue({}),
    getSpellCheckerSettings: vi.fn().mockResolvedValue(defaultSpellCheckerSettings),
    fetchExtensionCatalog: vi
      .fn()
      .mockResolvedValue(options?.extensionCatalog ?? fallbackExtensionCatalog),
    updateSpellCheckerSettings: vi.fn(
      async (settings: SpellCheckerSettings) => settings,
    ),
    getProofreadingSettings: vi
      .fn()
      .mockResolvedValue(options?.proofreadingSettings ?? defaultProofreadingSettings),
    updateProofreadingSettings: vi.fn(
      async (settings: ProofreadingSettings) => settings,
    ),
    proofreadDocument: vi.fn().mockResolvedValue({
      diagnostics: [],
      output: "No issues found.",
      checkedTextLength: 12,
    }),
    compile: vi.fn().mockResolvedValue({
      ok: true,
      pdfPath: "main.pdf",
      durationMs: 12,
      output: "",
      diagnostics: [],
    }),
    readAsset: vi.fn().mockResolvedValue(new Uint8Array()),
    readPdf: vi.fn().mockResolvedValue(new Uint8Array()),
    getLinkedResults: vi
      .fn()
      .mockResolvedValue({ exists: false, results: [], problems: [] }),
    forwardSyncTex: vi.fn().mockResolvedValue(null),
    backwardSyncTex: vi.fn().mockResolvedValue(null),
    onOpenSpellCheckerSettings: vi.fn(() => vi.fn()),
    onSpellCheckerSettingsChanged: vi.fn(() => vi.fn()),
    onOpenProjectMenu: vi.fn(() => vi.fn()),
    onCreateFileMenu: vi.fn(() => vi.fn()),
    onCreateFolderMenu: vi.fn(() => vi.fn()),
    onImportDocxMenu: vi.fn((_callback: () => void) => vi.fn()),
    onImportMarkdownMenu: vi.fn(() => vi.fn()),
    onImportPdfMenu: vi.fn(() => vi.fn()),
    onCloseTabMenu: vi.fn(() => vi.fn()),
    onMenuCommand: vi.fn((callback: (command: string) => void) => {
      menuCommandListener = callback;
      return vi.fn();
    }),
  };

  Object.defineProperty(window, "latexdo", {
    configurable: true,
    value: api,
  });

  return api;
}

/** Account and settings are behind someone's picture. */
function openFromPicture(name: string | RegExp) {
  fireEvent.click(screen.getByRole("button", { name: "Account and settings" }));
  fireEvent.click(screen.getByRole("menuitem", { name }));
}

/** A tool of the Tools environment, once that is open. */
const toolButton = (name: string) =>
  within(screen.getByRole("navigation", { name: "Tools" })).queryByRole("button", {
    name,
  });
async function openTool(name: string) {
  fireEvent.click(screen.getByRole("button", { name: "Tools" }));
  await screen.findByRole("navigation", { name: "Tools" });
  fireEvent.click(toolButton(name)!);
}

/** A page of the paper being written, in the library. */
async function openPaperPage(name: "Citations" | "Graph") {
  fireEvent.click(screen.getByRole("button", { name: "Library" }));
  const paper = await screen.findByRole("region", { name: "This paper" });
  fireEvent.click(within(paper).getByRole("button", { name }));
  return paper;
}

async function openProjectFromWelcome({ showOutput = true } = {}) {
  fireEvent.click(screen.getByRole("button", { name: /open folder/i }));
  await waitFor(() => {
    expect(window.latexdo.openProject).toHaveBeenCalledTimes(1);
  });
  if (!showOutput) {
    await screen.findByLabelText("mock editor");
    return;
  }
  openOutputPanel();
  await waitFor(() => {
    expect(screen.getByText("Ready", { selector: ".status-message" })).toBeVisible();
  });
}

function openOutputPanel() {
  if (!screen.queryByRole("button", { name: "Close bottom panel" })) {
    act(() => menuCommandListener?.("view.togglePanel"));
  }
  fireEvent.click(screen.getByRole("button", { name: "Output" }));
}

function createReviewPdfFile(name = "attention.pdf") {
  const bytes = new Uint8Array([37, 80, 68, 70, 45]);
  const file = new File([bytes], name, {
    type: "application/pdf",
  });
  Object.defineProperty(file, "arrayBuffer", {
    configurable: true,
    value: async () => bytes.buffer,
  });
  return file;
}

function choosePdfForReview(file = createReviewPdfFile()) {
  const input = document.querySelector(
    'input[aria-label="Choose a PDF to review"]',
  ) as HTMLInputElement | null;
  expect(input).not.toBeNull();
  fireEvent.change(input as HTMLInputElement, { target: { files: [file] } });
}

function acceptedSettings(overrides: Partial<typeof defaultSettings> = {}) {
  return {
    ...defaultSettings,
    legalAccepted: true,
    legalAcceptedAt: "2026-08-28T00:00:00.000Z",
    legalPolicyVersion,
    ...overrides,
  };
}

function storeAcceptedSettings(overrides: Partial<typeof defaultSettings> = {}) {
  window.localStorage.setItem(
    settingsStorageKey,
    JSON.stringify(acceptedSettings(overrides)),
  );
}

function storeCompleteAiConfig(overrides: Partial<typeof defaultAiConfig> = {}) {
  window.localStorage.setItem(
    aiConfigStorageKey,
    JSON.stringify({
      ...defaultAiConfig,
      setupComplete: true,
      ...overrides,
    }),
  );
}

describe("App critical UI controls", () => {
  beforeEach(() => {
    editorChangeHandlers.clear();
    editorOptionsByPath.clear();
    window.localStorage.clear();
    forgetEnvironment();
    forgetReviewedPapers();
    storeAcceptedSettings();
    Object.defineProperty(window, "aiApi", {
      configurable: true,
      value: undefined,
    });
    Object.defineProperty(window, "requestAnimationFrame", {
      configurable: true,
      value: (callback: FrameRequestCallback) => {
        callback(0);
        return 1;
      },
    });
    Object.defineProperty(window, "confirm", {
      configurable: true,
      value: vi.fn(() => true),
    });
  });

  it("requires Terms and Privacy acceptance before starting", async () => {
    const api = installLatexDoMock();
    window.localStorage.setItem(settingsStorageKey, JSON.stringify(defaultSettings));
    window.localStorage.setItem(
      aiConfigStorageKey,
      JSON.stringify({ ...defaultAiConfig, setupComplete: true }),
    );

    render(<App />);

    const dialog = screen.getByRole("dialog", { name: /terms and privacy/i });
    expect(dialog).toBeVisible();
    expect(within(dialog).getByRole("button", { name: /continue/i })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: /open folder/i }));
    expect(api.openProject).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole("link", { name: /terms of use/i }));
    expect(api.openExternalUrl).toHaveBeenCalledWith(legalTermsUrl);
    fireEvent.click(within(dialog).getByRole("link", { name: /privacy policy/i }));
    expect(api.openExternalUrl).toHaveBeenCalledWith(legalPrivacyUrl);

    fireEvent.click(within(dialog).getByLabelText("Accept Terms of Use"));
    expect(within(dialog).getByRole("button", { name: /continue/i })).toBeDisabled();
    fireEvent.click(within(dialog).getByLabelText("Accept Privacy Policy"));
    fireEvent.click(within(dialog).getByRole("button", { name: /continue/i }));

    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: /terms and privacy/i }),
      ).not.toBeInTheDocument();
    });
    const saved = JSON.parse(
      window.localStorage.getItem(settingsStorageKey) ?? "{}",
    ) as Record<string, unknown>;
    expect(saved.legalAccepted).toBe(true);
    expect(saved.legalAcceptedAt).toEqual(expect.any(String));
    expect(saved.legalPolicyVersion).toBe(legalPolicyVersion);

    fireEvent.click(screen.getByRole("button", { name: /open folder/i }));
    await waitFor(() => {
      expect(api.openProject).toHaveBeenCalledTimes(1);
    });
  });

  it("creates a Research Space from the welcome screen", async () => {
    const api = installLatexDoMock();

    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Import and more" }));
    fireEvent.click(screen.getByRole("button", { name: /new research space/i }));

    await waitFor(() => {
      expect(api.createResearchSpace).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(
        screen.getByText("Research Space", { selector: ".title-project" }),
      ).toBeVisible();
    });
    expect(api.listProject).toHaveBeenCalledWith(
      researchSpaceProject.id,
      expect.any(Object),
    );
    expect(api.readFile).toHaveBeenCalledWith(
      researchSpaceProject.id,
      "paper-a/main.tex",
    );
    openOutputPanel();
    await waitFor(() => {
      expect(
        screen.getByText("Research Space ready", { selector: ".status-message" }),
      ).toBeVisible();
    });
  });

  it("reviews the open paper with the AI agent and the author's settings", async () => {
    installLatexDoMock({
      proofreadingSettings: {
        ...defaultProofreadingSettings,
        language: "en-GB",
        motherTongue: "fr",
        picky: true,
      },
    });
    storeCompleteAiConfig({
      provider: "cloud",
      cloud: { ...defaultAiConfig.cloud, credentialConfigured: true },
    });
    Object.defineProperty(HTMLElement.prototype, "scrollTo", {
      configurable: true,
      value: vi.fn(),
    });
    const generate = vi.spyOn(aiClient, "generateStep").mockResolvedValueOnce({
      type: "text",
      content: "## Review: Units\n\n### Summary\nA short paper.",
    });
    render(<App />);
    await openProjectFromWelcome({ showOutput: false });

    act(() => menuCommandListener?.("tools.reviewPaper"));

    expect(await screen.findByText("Review this paper")).toBeVisible();
    await screen.findByText(/A short paper\./);
    const messages = generate.mock.calls[0][0].messages;
    const request = String(
      messages.find((message: { role: string }) => message.role === "user")?.content,
    );
    expect(request).toContain("Review this paper as an expert peer reviewer");
    expect(request).toContain("root file `main.tex`");
    expect(request).toContain("British English (en-GB)");
    expect(request).toContain("native language is French (fr)");
    expect(request).toContain("picky checking");
    generate.mockRestore();
  });

  it("asks for an AI provider before reviewing the paper", async () => {
    installLatexDoMock();
    render(<App />);
    await openProjectFromWelcome();

    act(() => menuCommandListener?.("tools.reviewPaper"));

    expect(
      await screen.findByText("Choose an AI provider to review the paper.", {
        selector: ".status-message",
      }),
    ).toBeInTheDocument();
  });

  it("saves the open folder as a Research Space from the File menu", async () => {
    const api = installLatexDoMock();
    render(<App />);
    await openProjectFromWelcome({ showOutput: false });

    act(() => menuCommandListener?.("file.saveResearchSpaceAs"));

    await waitFor(() => {
      expect(api.saveResearchSpaceAs).toHaveBeenCalledWith(
        project.id,
        expect.any(String),
      );
    });
    await waitFor(() => {
      expect(
        screen.getByText("Research Space", { selector: ".title-project" }),
      ).toBeVisible();
    });
  });

  it("lists the menu shortcuts and closes the list with Escape", async () => {
    installLatexDoMock();
    render(<App />);

    act(() => menuCommandListener?.("help.shortcuts"));

    const dialog = await screen.findByRole("dialog", { name: "Keyboard Shortcuts" });
    expect(await within(dialog).findByText("Go to File")).toBeVisible();
    expect(within(dialog).getByText("⌘P")).toBeVisible();
    expect(within(dialog).getByText("in editor")).toBeVisible();

    fireEvent.change(within(dialog).getByLabelText("Search shortcuts"), {
      target: { value: "save" },
    });
    expect(within(dialog).queryByText("Go to File")).not.toBeInTheDocument();
    expect(within(dialog).getByText("Save")).toBeVisible();

    fireEvent.keyDown(within(dialog).getByLabelText("Search shortcuts"), {
      key: "Escape",
    });
    expect(
      screen.queryByRole("dialog", { name: "Keyboard Shortcuts" }),
    ).not.toBeInTheDocument();
  });

  it("goes to a project file from a quick pick", async () => {
    const api = installLatexDoMock();
    render(<App />);
    await openProjectFromWelcome({ showOutput: false });
    api.readFile.mockClear();

    act(() => menuCommandListener?.("go.file"));

    const option = await screen.findByText("main.tex", {
      selector: ".quick-pick-label",
    });
    fireEvent.click(option);
    await waitFor(() => {
      expect(
        screen.queryByPlaceholderText("Search files by name"),
      ).not.toBeInTheDocument();
    });
  });

  it("formats the open TeX document when the Prettier titlebar action is clicked", async () => {
    const api = installLatexDoMock();
    api.readFile.mockResolvedValue(
      [
        "\\subsection{Units}",
        "\\begin{itemize}",
        "\\item Use SI units.",
        "\\item Avoid mixing units.",
        "\\end{itemize}",
      ].join("\n"),
    );

    render(<App />);

    await openProjectFromWelcome();
    const editor = await screen.findByLabelText("mock editor");

    fireEvent.click(screen.getByRole("button", { name: /share, update/ }));
    const prettierButton = screen.getByRole("menuitem", { name: /^Tidy/ });
    expect(prettierButton).toBeEnabled();
    fireEvent.click(prettierButton);

    expect(editor).toHaveValue(
      [
        "\\subsection{Units}",
        "",
        "\\begin{itemize}",
        "    \\item Use SI units.",
        "    \\item Avoid mixing units.",
        "\\end{itemize}",
      ].join("\n"),
    );
    expect(
      screen.getByText("Prettier formatted LaTeX document layout.", {
        selector: ".status-message",
      }),
    ).toBeVisible();
  });

  it("edits an open TeX document through the visual editor view", async () => {
    const api = installLatexDoMock();
    api.readFile.mockResolvedValue("\\section{Intro}\nOriginal paragraph.\n");

    render(<App />);

    await openProjectFromWelcome();
    expect(await screen.findByLabelText("mock editor")).toHaveValue(
      "\\section{Intro}\nOriginal paragraph.\n",
    );

    fireEvent.click(screen.getByRole("button", { name: /^Visual$/i }));

    const page = await screen.findByRole("textbox", { name: "Document" });
    const paragraph = Array.from(page.children).find(
      (child) => child.textContent === "Original paragraph.",
    )!;
    paragraph.textContent = "Updated paragraph.";
    fireEvent.input(page);

    fireEvent.click(screen.getByRole("button", { name: /^Code$/i }));

    expect(await screen.findByLabelText("mock editor")).toHaveValue(
      "\\section{Intro}\nUpdated paragraph.\n",
    );
  });

  it("shows LatexDo setup before the standalone legal gate on first launch", async () => {
    const api = installLatexDoMock();
    window.localStorage.setItem(settingsStorageKey, JSON.stringify(defaultSettings));
    window.localStorage.setItem(
      aiConfigStorageKey,
      JSON.stringify({ ...defaultAiConfig, setupComplete: false }),
    );

    render(<App />);

    expect(screen.getByRole("dialog", { name: /welcome to latexdo/i })).toBeVisible();
    expect(screen.queryByRole("dialog", { name: /terms and privacy/i })).toBeNull();
    expect(screen.getByRole("button", { name: /^continue$/i })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: /open folder/i }));
    expect(api.openProject).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("link", { name: /terms of use/i }));
    expect(api.openExternalUrl).toHaveBeenCalledWith(legalTermsUrl);
    fireEvent.click(screen.getByRole("link", { name: /privacy policy/i }));
    expect(api.openExternalUrl).toHaveBeenCalledWith(legalPrivacyUrl);

    fireEvent.click(screen.getByLabelText("Accept Terms of Use and Privacy Policy"));
    fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));
    fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));

    await waitFor(() => {
      expect(screen.getByRole("textbox", { name: "First name" })).toBeVisible();
    });
    const saved = JSON.parse(
      window.localStorage.getItem(settingsStorageKey) ?? "{}",
    ) as Record<string, unknown>;
    expect(saved.legalAccepted).toBe(true);
    expect(saved.legalAcceptedAt).toEqual(expect.any(String));
    expect(saved.legalPolicyVersion).toBe(legalPolicyVersion);
  });

  it("requires re-acceptance when the stored legal policy version is old", () => {
    installLatexDoMock();
    window.localStorage.setItem(
      settingsStorageKey,
      JSON.stringify(
        acceptedSettings({
          legalPolicyVersion: "old-policy-version",
        }),
      ),
    );
    window.localStorage.setItem(
      aiConfigStorageKey,
      JSON.stringify({ ...defaultAiConfig, setupComplete: true }),
    );

    render(<App />);

    expect(screen.getByRole("dialog", { name: /terms and privacy/i })).toBeVisible();
  });

  it("shows disabled proofreading state and persists the proofreading toggle", async () => {
    const api = installLatexDoMock({
      proofreadingSettings: {
        ...defaultProofreadingSettings,
        enabled: false,
      },
    });

    render(<App />);

    openFromPicture(/^Settings/);
    fireEvent.click(screen.getByRole("button", { name: "Language" }));

    const grammarToggle = await screen.findByLabelText(/Grammar and style checking/i);
    await waitFor(() => expect(grammarToggle).toBeEnabled());
    expect(screen.queryByRole("button", { name: "Check now" })).toBeNull();
    expect(grammarToggle).not.toBeChecked();

    fireEvent.click(grammarToggle);

    await waitFor(() => {
      expect(api.updateProofreadingSettings).toHaveBeenCalledWith(
        expect.objectContaining({ enabled: true }),
      );
    });
  });

  it("limits proofreading requests to the current 20k character chunk", async () => {
    const api = installLatexDoMock();
    api.readFile.mockResolvedValue("A".repeat(25_000));

    render(<App />);
    await openProjectFromWelcome();

    openFromPicture(/^Settings/);
    fireEvent.click(screen.getByRole("button", { name: "Language" }));
    fireEvent.click(await screen.findByRole("button", { name: "Check now" }));

    await waitFor(() => {
      expect(api.proofreadDocument).toHaveBeenCalled();
    });
    const [, sentContent, options] = api.proofreadDocument.mock.calls.at(-1)!;
    expect(sentContent).toHaveLength(20_000);
    expect(options).toEqual(
      expect.objectContaining({
        baseLine: 1,
        baseColumn: 1,
        originalTextLength: 25_000,
        truncated: true,
      }),
    );
  });

  it("opens DOCX import from the welcome screen without an open project", async () => {
    const api = installLatexDoMock();

    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Import and more" }));
    const welcomeImport = screen.getByText("Import DOCX").closest("button");
    expect(welcomeImport).not.toBeNull();
    fireEvent.click(welcomeImport as HTMLButtonElement);

    await waitFor(() => {
      expect(api.importDocx).toHaveBeenCalledWith(undefined);
    });
  });

  it("opens PDF import from the welcome screen without an open project", async () => {
    const api = installLatexDoMock();

    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Import and more" }));
    // Adding to a project needs one. Without it, the PDF becomes a new project.
    expect(screen.queryByText("Add a PDF as LaTeX")).toBeNull();
    fireEvent.change(screen.getByLabelText("Choose a PDF to turn into LaTeX"), {
      target: { files: [createReviewPdfFile("1706.03762.pdf")] },
    });

    await waitFor(() => {
      expect(api.pdfToProject).toHaveBeenCalledWith(
        expect.objectContaining({ fileName: "1706.03762.pdf" }),
      );
    });
  });

  it("keeps the welcome page visible when DOCX import is launched from a blank workspace", async () => {
    const api = installLatexDoMock();
    api.importDocx.mockResolvedValue(null);

    render(<App />);

    const closeWelcome = screen.getByRole("button", { name: "Close Welcome" });
    expect(closeWelcome).not.toBeNull();
    fireEvent.click(closeWelcome as HTMLElement);

    expect(screen.getByText("No project is open")).toBeVisible();

    await waitFor(() => {
      expect(api.onImportDocxMenu).toHaveBeenCalled();
    });
    const importDocxCallback = api.onImportDocxMenu.mock.calls.at(-1)?.[0];
    expect(importDocxCallback).toEqual(expect.any(Function));

    await act(async () => {
      importDocxCallback?.();
    });

    await waitFor(() => {
      expect(api.importDocx).toHaveBeenCalledWith(undefined);
    });
    expect(screen.getByText("What are you writing?")).toBeVisible();
    expect(screen.queryByText("No project is open")).not.toBeInTheDocument();
  });

  it("centers the empty page state after closing the welcome tab", () => {
    installLatexDoMock();

    render(<App />);

    const closeWelcome = screen.getByRole("button", { name: "Close Welcome" });
    expect(closeWelcome).not.toBeNull();
    fireEvent.click(closeWelcome as HTMLElement);

    expect(screen.getByText("No project is open")).toBeVisible();
    expect(document.querySelector(".source-pane")).toHaveClass("empty-only");
    expect(document.querySelector(".source-toolbar")).not.toBeInTheDocument();
  });

  it("restores the active editor without losing unsaved text after showing welcome", async () => {
    installLatexDoMock();

    render(<App />);
    await openProjectFromWelcome();

    const editor = await screen.findByLabelText("mock editor");
    fireEvent.change(editor, {
      target: {
        value:
          "\\documentclass{article}\n\\begin{document}\nUnsaved draft\n\\end{document}\n",
      },
    });

    const welcomeTab = screen.getByRole("tab", { name: "Welcome" });
    expect(welcomeTab).not.toBeNull();
    fireEvent.click(welcomeTab as HTMLElement);
    expect(screen.getByText("What are you writing?")).toBeVisible();

    const closeWelcome = screen.getByRole("button", { name: "Close Welcome" });
    expect(closeWelcome).not.toBeNull();
    fireEvent.click(closeWelcome as HTMLElement);

    expect(
      ((await screen.findByLabelText("mock editor")) as HTMLTextAreaElement).value,
    ).toContain("Unsaved draft");
  });

  it("keeps late editor changes scoped to the tab that emitted them", async () => {
    const api = installLatexDoMock();
    const chapterEntry: ProjectEntry = {
      name: "chapter.tex",
      path: "/Users/omar/project/chapter.tex",
      relativePath: "chapter.tex",
      type: "file",
    };
    api.listProject.mockResolvedValue([entries[0], chapterEntry]);
    api.readFile.mockImplementation(async (_projectId: string, relativePath: string) =>
      relativePath === "chapter.tex" ? "Chapter original\n" : "Main original\n",
    );

    render(<App />);
    await openProjectFromWelcome();

    expect(await screen.findByLabelText("mock editor")).toHaveValue("Main original\n");

    const chapterRow = document.querySelector(
      '.tree-row[title="chapter.tex"]',
    ) as HTMLButtonElement | null;
    expect(chapterRow).not.toBeNull();
    fireEvent.click(chapterRow as HTMLButtonElement);

    await waitFor(() => {
      expect(screen.getByLabelText("mock editor")).toHaveValue("Chapter original\n");
    });

    act(() => {
      editorChangeHandlers.get(entries[0].path)?.("Late main edit\n");
    });

    expect(screen.getByLabelText("mock editor")).toHaveValue("Chapter original\n");

    const mainTab = within(document.querySelector(".document-tabs") as HTMLElement)
      .getAllByRole("tab")
      .find((button) => button.textContent?.includes("main.tex"));
    expect(mainTab).toBeDefined();
    fireEvent.click(mainTab as HTMLButtonElement);

    await waitFor(() => {
      expect(screen.getByLabelText("mock editor")).toHaveValue("Late main edit\n");
    });
  });

  it("remaps saved bookmarks when document lines change", async () => {
    const api = installLatexDoMock();
    const key = bookmarkKey(project.rootPath, entries[0].relativePath);
    window.localStorage.setItem(bookmarksStorageKey, JSON.stringify({ [key]: [3] }));
    api.readFile.mockResolvedValue("alpha\nbeta\ngamma\n");

    render(<App />);
    await openProjectFromWelcome();

    await screen.findByLabelText("mock editor");
    act(() => {
      editorChangeHandlers.get(entries[0].path)?.("intro\nalpha\nbeta\ngamma\n");
    });

    await waitFor(() => {
      const stored = JSON.parse(
        window.localStorage.getItem(bookmarksStorageKey) ?? "{}",
      ) as Record<string, number[]>;
      expect(stored[key]).toEqual([4]);
    });
  });

  it("keeps Monaco in stream selection mode so whole lines can be selected", async () => {
    installLatexDoMock();

    render(<App />);
    await openProjectFromWelcome();

    await screen.findByLabelText("mock editor");

    expect(editorOptionsByPath.get(entries[0].path)).toEqual(
      expect.objectContaining({
        columnSelection: false,
        multiCursorModifier: "alt",
      }),
    );
  });

  it("changes and remembers PDF reading themes from the preview toolbar", async () => {
    installLatexDoMock();
    const { container } = render(<App />);
    await openProjectFromWelcome();
    const picker = screen.getByRole("combobox", { name: "PDF reading theme" });
    expect(picker).toHaveValue("original");
    fireEvent.change(picker, { target: { value: "dark" } });
    expect(container.querySelector(".app-shell")).toHaveAttribute(
      "data-pdf-theme",
      "dark",
    );
    await waitFor(() =>
      expect(
        JSON.parse(localStorage.getItem("latexdo.settings") || "{}").pdfReadingTheme,
      ).toBe("dark"),
    );
    fireEvent.change(picker, { target: { value: "original" } });
    expect(container.querySelector(".app-shell")).toHaveAttribute(
      "data-pdf-theme",
      "original",
    );
  });

  it("accepts visible Monaco completions with Enter and Tab", async () => {
    installLatexDoMock();

    render(<App />);
    await openProjectFromWelcome();

    await screen.findByLabelText("mock editor");

    expect(editorOptionsByPath.get(entries[0].path)).toEqual(
      expect.objectContaining({
        acceptSuggestionOnEnter: "on",
        tabCompletion: "on",
        inlineSuggest: expect.objectContaining({ enabled: true }),
        suggest: expect.objectContaining({
          preview: false,
          showInlineDetails: true,
          showStatusBar: true,
        }),
      }),
    );
  });

  it("applies the saved workspace preset when the app starts", async () => {
    installLatexDoMock();
    storeCompleteAiConfig({ layoutPreset: "focus" });

    render(<App />);

    expect(document.querySelector(".workbench")).toHaveAttribute(
      "data-layout-preset",
      "focus",
    );
    expect(document.querySelector(".sidebar")).not.toBeInTheDocument();

    await openProjectFromWelcome({ showOutput: false });

    expect(document.querySelector(".preview-pane")).toBeInTheDocument();
    expect(document.querySelector(".bottom-panel")).not.toBeInTheDocument();
  });

  it("changes the live workspace layout from settings", async () => {
    installLatexDoMock();
    storeCompleteAiConfig({ layoutPreset: "balanced" });

    render(<App />);
    await openProjectFromWelcome();
    await screen.findByLabelText("mock editor");

    openFromPicture(/^Settings/);
    const dialog = await screen.findByRole("dialog", { name: /settings/i });

    fireEvent.click(within(dialog).getByRole("radio", { name: /Editor only/i }));
    await waitFor(() =>
      expect(document.querySelector(".preview-pane")).not.toBeInTheDocument(),
    );
    expect(within(dialog).getByRole("radio", { name: /Editor only/i })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    fireEvent.click(within(dialog).getByRole("radio", { name: /Split view/i }));
    await waitFor(() =>
      expect(document.querySelector(".preview-pane")).toBeInTheDocument(),
    );
    fireEvent.click(within(dialog).getByRole("checkbox", { name: /Focus mode/i }));
    await waitFor(() => {
      expect(document.querySelector(".sidebar")).not.toBeInTheDocument();
      expect(document.querySelector(".bottom-panel")).not.toBeInTheDocument();
    });
    expect(
      within(dialog).getByRole("checkbox", { name: /Focus mode/i }),
    ).toHaveAttribute("aria-checked", "true");
    fireEvent.click(within(dialog).getByRole("checkbox", { name: /^Sidebar/i }));
    await waitFor(() => expect(document.querySelector(".sidebar")).toBeInTheDocument());
    expect(
      within(dialog).getByRole("checkbox", { name: /Focus mode/i }),
    ).toHaveAttribute("aria-checked", "false");
    fireEvent.click(within(dialog).getByRole("button", { name: /Reset pane sizes/i }));
  });

  it("does not compile while typing by default", async () => {
    const api = installLatexDoMock();

    render(<App />);
    await openProjectFromWelcome();
    api.compile.mockClear();

    fireEvent.change(await screen.findByLabelText("mock editor"), {
      target: {
        value:
          "\\documentclass{article}\n\\begin{document}\nTyping should not compile\n\\end{document}\n",
      },
    });

    await act(async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 250));
    });

    expect(api.compile).not.toHaveBeenCalled();
  });

  it("compiles after typing only when live preview is enabled", async () => {
    const api = installLatexDoMock();
    storeAcceptedSettings({ livePreview: true });

    render(<App />);
    await openProjectFromWelcome();
    api.compile.mockClear();

    fireEvent.change(await screen.findByLabelText("mock editor"), {
      target: {
        value:
          "\\documentclass{article}\n\\begin{document}\nLive preview compiles\n\\end{document}\n",
      },
    });

    await waitFor(() => {
      expect(api.compile).toHaveBeenCalledTimes(1);
    });
  });

  it("opens project images as preview tabs from the file tree", async () => {
    const api = installLatexDoMock();
    const imageEntry: ProjectEntry = {
      name: "chart.png",
      path: "/Users/omar/project/figures/chart.png",
      relativePath: "figures/chart.png",
      type: "file",
    };
    api.listProject.mockResolvedValue([...entries, imageEntry]);
    api.readAsset.mockResolvedValue(new Uint8Array([137, 80, 78, 71]));

    render(<App />);
    await openProjectFromWelcome();
    api.getGitBlame.mockClear();

    const imageRow = await waitFor(() => {
      const row = document.querySelector(
        '.tree-row[title="figures/chart.png"]',
      ) as HTMLElement | null;
      expect(row).not.toBeNull();
      return row as HTMLElement;
    });

    fireEvent.click(imageRow);

    await waitFor(() => {
      expect(api.readAsset).toHaveBeenCalledWith(project.id, "figures/chart.png");
    });
    const preview = await screen.findByRole("img", {
      name: "figures/chart.png preview",
    });
    expect(preview.getAttribute("src")).toMatch(/^data:image\/png;base64,/);
    expect(screen.queryByLabelText("mock editor")).not.toBeInTheDocument();
    expect(api.readFile).not.toHaveBeenCalledWith(project.id, "figures/chart.png");
    expect(api.getGitBlame).not.toHaveBeenCalled();
  });

  it("opens project PDFs with the PDF.js preview tab from the file tree", async () => {
    const api = installLatexDoMock();
    const pdfEntry: ProjectEntry = {
      name: "diagram.pdf",
      path: "/Users/omar/project/figures/diagram.pdf",
      relativePath: "figures/diagram.pdf",
      type: "file",
    };
    api.listProject.mockResolvedValue([...entries, pdfEntry]);
    api.readAsset.mockResolvedValue(new Uint8Array([37, 80, 68, 70]));

    render(<App />);
    await openProjectFromWelcome();
    api.getGitBlame.mockClear();

    const pdfRow = await waitFor(() => {
      const row = document.querySelector(
        '.tree-row[title="figures/diagram.pdf"]',
      ) as HTMLElement | null;
      expect(row).not.toBeNull();
      return row as HTMLElement;
    });

    fireEvent.click(pdfRow);

    await waitFor(() => {
      expect(api.readAsset).toHaveBeenCalledWith(project.id, "figures/diagram.pdf");
    });
    const preview = await screen.findByTestId("mock-pdf-preview");
    expect(preview).toHaveAttribute("data-pdf-bytes", "4");
    expect(screen.queryByText("PDF preview unavailable.")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("mock editor")).not.toBeInTheDocument();
    expect(api.readFile).not.toHaveBeenCalledWith(project.id, "figures/diagram.pdf");
    expect(api.getGitBlame).not.toHaveBeenCalled();
  });

  it("opens arbitrary text extensions from the file tree", async () => {
    const api = installLatexDoMock();
    const scriptEntry: ProjectEntry = {
      name: "analysis.py",
      path: "/Users/omar/project/analysis.py",
      relativePath: "analysis.py",
      type: "file",
    };
    api.listProject.mockResolvedValue([...entries, scriptEntry]);
    api.readFile.mockImplementation(async (_projectId: string, relativePath: string) =>
      relativePath === "analysis.py" ? "print('ok')\n" : "Main original\n",
    );

    render(<App />);
    await openProjectFromWelcome();

    const scriptRow = await waitFor(() => {
      const row = document.querySelector(
        '.tree-row[title="analysis.py"]',
      ) as HTMLElement | null;
      expect(row).not.toBeNull();
      return row as HTMLElement;
    });

    fireEvent.click(scriptRow);

    await waitFor(() => {
      expect(api.readFile).toHaveBeenCalledWith(project.id, "analysis.py");
      expect(screen.getByLabelText("mock editor")).toHaveValue("print('ok')\n");
    });
  });

  it("closes the active editor tab with Cmd/Ctrl+W", async () => {
    installLatexDoMock();

    render(<App />);
    await openProjectFromWelcome();

    expect(await screen.findByLabelText("mock editor")).toBeInTheDocument();

    const event = new KeyboardEvent("keydown", {
      key: "w",
      metaKey: true,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    await waitFor(() => {
      expect(screen.queryByLabelText("mock editor")).not.toBeInTheDocument();
    });
  });

  it("closes the active asset preview tab with Cmd/Ctrl+W", async () => {
    const api = installLatexDoMock();
    const imageEntry: ProjectEntry = {
      name: "chart.png",
      path: "/Users/omar/project/figures/chart.png",
      relativePath: "figures/chart.png",
      type: "file",
    };
    api.listProject.mockResolvedValue([...entries, imageEntry]);
    api.readAsset.mockResolvedValue(new Uint8Array([137, 80, 78, 71]));

    render(<App />);
    await openProjectFromWelcome();

    const imageRow = await waitFor(() => {
      const row = document.querySelector(
        '.tree-row[title="figures/chart.png"]',
      ) as HTMLElement | null;
      expect(row).not.toBeNull();
      return row as HTMLElement;
    });
    fireEvent.click(imageRow);

    expect(
      await screen.findByRole("img", { name: "figures/chart.png preview" }),
    ).toBeInTheDocument();

    const event = new KeyboardEvent("keydown", {
      key: "w",
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    await waitFor(() => {
      expect(
        screen.queryByRole("img", { name: "figures/chart.png preview" }),
      ).not.toBeInTheDocument();
      expect(screen.getByLabelText("mock editor")).toBeInTheDocument();
    });
  });

  it("shows the main-process read refusal when opening an unsafe text file", async () => {
    const api = installLatexDoMock();
    api.readFile.mockRejectedValue(new Error("File is too large."));

    render(<App />);
    await openProjectFromWelcome();

    const fileRow = document.querySelector(
      '.tree-row[title="main.tex"]',
    ) as HTMLButtonElement | null;
    expect(fileRow).not.toBeNull();
    fireEvent.click(fileRow as HTMLButtonElement);

    expect(await screen.findByText("File is too large.")).toBeVisible();
    expect(screen.queryByLabelText("mock editor")).not.toBeInTheDocument();
  });

  it("fetches working-tree blame for the active document", async () => {
    const api = installLatexDoMock();

    render(<App />);
    await openProjectFromWelcome();

    const fileRow = document.querySelector(
      '.tree-row[title="main.tex"]',
    ) as HTMLButtonElement | null;
    expect(fileRow).not.toBeNull();
    fireEvent.click(fileRow as HTMLButtonElement);

    await waitFor(() => {
      expect(api.getGitBlame).toHaveBeenCalledWith(project.id, "main.tex", {
        kind: "working-tree",
      });
    });
  });

  it("shows an error when opening a folder fails", async () => {
    const api = installLatexDoMock();
    api.openProject.mockRejectedValue(new Error("Folder picker failed."));

    render(<App />);

    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: /open folder/i })),
    );

    openOutputPanel();
    expect((await screen.findAllByText("Folder picker failed."))[0]).toBeVisible();
  });

  it("passes project tree settings when listing a project", async () => {
    const api = installLatexDoMock();

    render(<App />);

    openFromPicture(/^Settings/);
    const box = screen.getByLabelText("Hide a name in the project tree");
    fireEvent.change(box, { target: { value: "vendor, build-cache" } });
    fireEvent.keyDown(box, { key: "Enter" });
    fireEvent.click(screen.getByRole("button", { name: /open folder/i }));

    await waitFor(() => {
      expect(api.listProject).toHaveBeenCalled();
    });
    expect(api.listProject).toHaveBeenLastCalledWith(
      "project-1",
      expect.objectContaining({
        ignoredNames: expect.arrayContaining(["dist", "vendor", "build-cache"]),
        maxDepth: 8,
        maxEntries: 5000,
      }),
    );
  });

  it("imports files from the project tree through the native import dialog", async () => {
    const api = installLatexDoMock({
      // Background proofreading also writes to the shared status message.
      proofreadingSettings: { ...defaultProofreadingSettings, enabled: false },
    });
    const treeEntries: ProjectEntry[] = [
      {
        name: "figures",
        path: "/Users/omar/project/figures",
        relativePath: "figures",
        type: "directory",
        children: [],
      },
      ...entries,
    ];
    api.listProject.mockResolvedValue(treeEntries);
    api.chooseImportExternalFiles.mockResolvedValue([
      {
        sourcePath: "/Users/omar/Desktop/chart.png",
        relativePath: "figures/chart.png",
        type: "file",
      },
    ]);

    render(<App />);
    await openProjectFromWelcome();

    fireEvent.click(screen.getByTitle("Actions for figures"));
    fireEvent.click(await screen.findByRole("button", { name: "Import Files Here…" }));

    await waitFor(() => {
      expect(api.chooseImportExternalFiles).toHaveBeenCalledWith(project.id, "figures");
    });
    expect(await screen.findByText("Imported figures/chart.png")).toBeVisible();
  });

  it("decodes encoded spaces in project tree labels", async () => {
    const api = installLatexDoMock();
    api.listProject.mockResolvedValue([
      {
        name: "My%20Draft.tex",
        path: "/Users/omar/project/My%20Draft.tex",
        relativePath: "My%20Draft.tex",
        type: "file",
      },
    ]);

    render(<App />);
    await openProjectFromWelcome();

    expect((await screen.findAllByText("My Draft.tex")).length).toBeGreaterThanOrEqual(
      1,
    );
    expect(screen.queryByText("My%20Draft.tex")).not.toBeInTheDocument();
  });

  it("opens the converted TeX file after importing DOCX into a new project", async () => {
    const api = installLatexDoMock();
    const importedProject: OpenProject = {
      id: "project-2",
      rootPath: "/Users/omar/imported",
      name: "imported",
    };
    const importedEntries: ProjectEntry[] = [
      {
        name: "paper.tex",
        path: "/Users/omar/imported/paper.tex",
        relativePath: "paper.tex",
        type: "file",
      },
    ];

    api.importDocx.mockResolvedValue({
      sourcePath: "/Users/omar/Desktop/paper.docx",
      relativePath: "paper.tex",
      assetDirectory: "assets/paper",
      mediaFiles: [],
      converter: "built-in",
      warnings: [],
      project: importedProject,
    });
    api.listProject.mockImplementation(async (projectId: string) =>
      projectId === importedProject.id ? importedEntries : entries,
    );
    api.readFile.mockResolvedValue(
      "\\documentclass{article}\n\\begin{document}\nImported\n\\end{document}\n",
    );

    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Import and more" }));
    fireEvent.click(screen.getByText("Import DOCX").closest("button")!);

    await waitFor(() => {
      expect(api.readFile).toHaveBeenCalledWith(importedProject.id, "paper.tex");
    });
    expect(
      ((await screen.findByLabelText("mock editor")) as HTMLTextAreaElement).value,
    ).toContain("Imported");
    openOutputPanel();
    expect(screen.getByText(/Imported paper\.docx to paper\.tex/i)).toBeVisible();
  });

  it("opens the reconstructed TeX file after importing PDF into a new project", async () => {
    const api = installLatexDoMock();
    const importedProject: OpenProject = {
      id: "project-2",
      rootPath: "/Users/omar/imported",
      name: "imported",
    };
    const importedEntries: ProjectEntry[] = [
      {
        name: "paper.tex",
        path: "/Users/omar/imported/paper.tex",
        relativePath: "paper.tex",
        type: "file",
      },
    ];

    api.pdfToProject.mockResolvedValue({
      relativePath: "paper.tex",
      from: "pdf",
      stats: null,
      pageCount: 1,
      project: importedProject,
    });
    api.listProject.mockImplementation(async (projectId: string) =>
      projectId === importedProject.id ? importedEntries : entries,
    );
    api.readFile.mockResolvedValue(
      "\\documentclass{article}\n\\begin{document}\nRebuilt\n\\end{document}\n",
    );

    render(<App />);

    fireEvent.change(screen.getByLabelText("Choose a PDF to turn into LaTeX"), {
      target: { files: [createReviewPdfFile("paper.pdf")] },
    });

    await waitFor(() => {
      expect(api.readFile).toHaveBeenCalledWith(importedProject.id, "paper.tex");
    });
    expect(
      ((await screen.findByLabelText("mock editor")) as HTMLTextAreaElement).value,
    ).toContain("Rebuilt");
    expect((await screen.findAllByText(/rebuilt from 1 page/)).length).toBeGreaterThan(
      0,
    );
  });

  it("reviews a paper from the Tools menu without importing it into the current project", async () => {
    const api = installLatexDoMock();

    render(<App />);
    await openProjectFromWelcome();
    // The explorer has no Reader Mode button; the menu and Welcome page do.
    expect(
      screen.queryByRole("button", { name: "Review Paper in Reader Mode" }),
    ).not.toBeInTheDocument();

    act(() => menuCommandListener?.("tools.reviewPdf"));

    choosePdfForReview(createReviewPdfFile("standalone-paper.pdf"));

    expect(api.createResearchSpace).not.toHaveBeenCalled();
    expect(api.createFolder).not.toHaveBeenCalled();
    expect(api.chooseImportExternalFiles).not.toHaveBeenCalled();
    expect(api.importPdf).not.toHaveBeenCalled();
    expect(api.readAsset).not.toHaveBeenCalled();
    await expect(screen.findByTestId("mock-pdf-preview")).resolves.toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "standalone-paper" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("opens a standalone PDF for review in the browser runtime without a project", async () => {
    const api = installLatexDoMock();
    api.runtime = "browser";

    render(<App />);

    fireEvent.click(screen.getByText("Review Paper").closest("button")!);

    expect(api.createResearchSpace).not.toHaveBeenCalled();
    expect(api.chooseImportExternalFiles).not.toHaveBeenCalled();

    choosePdfForReview(createReviewPdfFile("attention.pdf"));

    await expect(screen.findByTestId("mock-pdf-preview")).resolves.toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "attention" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("finds the notes again when the same PDF is reviewed a second time", async () => {
    installLatexDoMock();
    const documentId = researchDocumentId(
      undefined,
      await localPdfPath(new Uint8Array([37, 80, 68, 70, 45])),
    );
    savePdfAnnotation({
      id: "saved-note",
      documentId,
      userId: "local-user",
      type: "note",
      pageNumber: 1,
      anchor: {
        quote: { exact: "a passage", prefix: "", suffix: "" },
        geometry: [],
      } as unknown as PdfAnnotation["anchor"],
      comment: "check this",
      createdAt: 1,
      updatedAt: 1,
    });

    render(<App />);
    await openProjectFromWelcome();
    act(() => menuCommandListener?.("tools.reviewPdf"));
    choosePdfForReview();

    expect(
      await screen.findByRole("button", { name: "Notes and review, 1 note" }),
    ).toBeInTheDocument();
  });

  it("starts the updater from the available update banner", async () => {
    const updateResult: UpdateCheckResult = {
      currentVersion: "0.1.0",
      latestVersion: "0.2.0",
      releaseUrl: "https://latexdo.org/downloads/v0.2.0/",
      updateAvailable: true,
    };
    const api = installLatexDoMock({
      updateResult,
      updateNowResult: {
        ...updateResult,
        installerPath: "/Users/omar/Downloads/LatexDo-macos-arm64.dmg",
        opened: true,
      },
    });

    render(<App />);

    const updateButton = await screen.findByRole("button", {
      name: /update now/i,
    });
    fireEvent.click(updateButton);

    await waitFor(() => {
      expect(api.updateNow).toHaveBeenCalledTimes(1);
    });
  });

  it("checks the website immediately on launch and never calls a failed check up to date", async () => {
    const api = installLatexDoMock({
      updateResult: {
        currentVersion: "1.5.0",
        latestVersion: null,
        releaseUrl: null,
        updateAvailable: false,
        error: "Website unavailable",
      },
    });
    render(<App />);
    expect(api.checkForUpdates).toHaveBeenCalledTimes(1);
    openFromPicture(/^Settings/);
    fireEvent.click(screen.getByRole("button", { name: "About" }));
    fireEvent.click(await screen.findByRole("button", { name: /check for updates/i }));
    openOutputPanel();
    expect(
      await screen.findByText("Update check failed: Website unavailable"),
    ).toBeVisible();
    expect(screen.queryByText("LatexDo 1.5.0 is up to date.")).not.toBeInTheDocument();
  });

  it("checks again when LatexDo is reopened after a while, not on every focus", () => {
    const api = installLatexDoMock();
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    try {
      render(<App />);
      expect(api.checkForUpdates).toHaveBeenCalledTimes(1);
      fireEvent.focus(window);
      expect(api.checkForUpdates).toHaveBeenCalledTimes(1);
      now.mockReturnValue(1_000_000 + 16 * 60 * 1000);
      fireEvent.focus(window);
      expect(api.checkForUpdates).toHaveBeenCalledTimes(2);
    } finally {
      now.mockRestore();
    }
  });

  it("reports a failed handoff instead of saying the update is ready", async () => {
    const updateResult = {
      currentVersion: "1.4.0",
      latestVersion: "1.5.0",
      releaseUrl: null,
      updateAvailable: true,
    };
    installLatexDoMock({
      updateResult,
      updateNowResult: { ...updateResult, installerPath: null, opened: false },
    });
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: /update now/i }));
    expect(
      await screen.findAllByText(
        "Update failed: the installer for LatexDo 1.5.0 did not start.",
      ),
    ).not.toHaveLength(0);
    expect(screen.queryByText(/update is ready/i)).not.toBeInTheDocument();
  });

  it("shows the automatic installer handoff when the updater quits the old app", async () => {
    const updateResult: UpdateCheckResult = {
      currentVersion: "0.1.0",
      latestVersion: "0.2.0",
      releaseUrl: "https://latexdo.org/downloads/v0.2.0/",
      updateAvailable: true,
      automaticInstallAvailable: true,
    };
    const api = installLatexDoMock({
      updateResult,
      updateNowResult: {
        ...updateResult,
        installerPath: "/Users/omar/Downloads/LatexDo-macos-arm64.dmg",
        opened: true,
        quitScheduled: true,
        manualDownload: false,
      },
    });

    render(<App />);

    fireEvent.click(await screen.findByRole("button", { name: /update now/i }));

    await waitFor(() => {
      expect(api.updateNow).toHaveBeenCalledTimes(1);
    });
    openOutputPanel();
    expect(
      await screen.findByText(
        "Installing LatexDo 0.2.0. LatexDo will quit while the updater finishes.",
      ),
    ).toBeVisible();
  });

  it("shows a short update notice with download progress", async () => {
    const updateResult: UpdateCheckResult = {
      currentVersion: "0.1.0",
      latestVersion: "0.2.0",
      releaseUrl: "https://latexdo.org/downloads/v0.2.0/",
      updateAvailable: true,
    };
    const api = installLatexDoMock({ updateResult });

    render(<App />);

    await screen.findByRole("button", { name: /update now/i });
    await waitFor(() => {
      expect(api.onUpdateProgress).toHaveBeenCalled();
    });

    // Several views listen (the banner and the restart countdown); notify all.
    const progressListeners = api.onUpdateProgress.mock.calls.map(
      (call) => call[0] as (progress: UpdateDownloadProgress) => void,
    );
    const progressListener = (progress: UpdateDownloadProgress) =>
      progressListeners.forEach((listener) => listener(progress));

    act(() => {
      progressListener({
        status: "downloading",
        currentVersion: "0.1.0",
        latestVersion: "0.2.0",
        fileName: "LatexDo-macos-arm64.dmg",
        fileLabel: "macOS Apple Silicon",
        transferredBytes: 5 * 1024 * 1024,
        totalBytes: 10 * 1024 * 1024,
        percent: 50,
        message: "Downloading macOS Apple Silicon",
      });
    });

    expect(screen.getByText("Update available")).toBeVisible();
    expect(screen.getByRole("button", { name: "Later" })).toBeVisible();
    expect(screen.queryByText(/Current build/)).not.toBeInTheDocument();
    expect(
      screen.getByText("Downloading macOS Apple Silicon (50%, 5 MB of 10 MB)"),
    ).toBeVisible();
    expect(
      screen.getByRole("progressbar", { name: /update download progress/i }),
    ).toHaveAttribute("aria-valuenow", "50");
  });

  it("uses one button that re-checks when up to date", async () => {
    const api = installLatexDoMock({
      updateResult: {
        currentVersion: "0.2.0",
        latestVersion: "0.2.0",
        releaseUrl: "https://latexdo.org/downloads/",
        updateAvailable: false,
      },
    });

    render(<App />);
    openFromPicture(/^Settings/);
    fireEvent.click(screen.getByRole("button", { name: "About" }));

    const updateButton = await screen.findByRole("button", {
      name: /you’re up to date/i,
    });
    expect(screen.getByText("LatexDo 0.2.0")).toBeVisible();
    expect(screen.getByRole("button", { name: /donate/i })).toBeVisible();

    const checksBefore = api.checkForUpdates.mock.calls.length;
    fireEvent.click(updateButton);

    await waitFor(() => {
      expect(api.checkForUpdates.mock.calls.length).toBe(checksBefore + 1);
    });
    expect(api.updateNow).not.toHaveBeenCalled();
  });

  it("uses the same button to install an available update", async () => {
    const api = installLatexDoMock({
      updateResult: {
        currentVersion: "0.2.0",
        latestVersion: "0.3.0",
        releaseUrl: "https://latexdo.org/downloads/",
        updateAvailable: true,
      },
    });

    render(<App />);
    openFromPicture(/^Settings/);
    fireEvent.click(screen.getByRole("button", { name: "About" }));

    fireEvent.click(await screen.findByRole("button", { name: /^update$/i }));

    await waitFor(() => {
      expect(api.updateNow).toHaveBeenCalledTimes(1);
    });
  });

  it("opens the downloads page for manual update fallback results", async () => {
    const updateResult: UpdateCheckResult = {
      currentVersion: "0.2.0",
      latestVersion: "0.3.0",
      releaseUrl: "https://latexdo.org/downloads/v0.3.0/",
      updateAvailable: true,
      automaticInstallAvailable: false,
    };
    const api = installLatexDoMock({
      updateResult,
      updateNowResult: {
        ...updateResult,
        installerPath: null,
        opened: true,
        restartScheduled: false,
        manualDownload: true,
      },
    });

    render(<App />);

    const updateButton = await screen.findByRole("button", {
      name: /open update/i,
    });
    fireEvent.click(updateButton);

    await waitFor(() => {
      expect(api.updateNow).toHaveBeenCalledTimes(1);
    });
    openOutputPanel();
    expect(await screen.findByText("Opened LatexDo 0.3.0 downloads.")).toBeVisible();
  });

  it("says that a new major version replaces the one in use", async () => {
    installLatexDoMock({
      updateResult: {
        currentVersion: "2.4.1",
        latestVersion: "3.0.0",
        releaseUrl: "https://latexdo.org/downloads/",
        updateAvailable: true,
      },
    });

    render(<App />);

    expect(await screen.findByText("LatexDo 3.0 is ready for you")).toBeVisible();
    expect(screen.getByText(/gets no more updates/)).toBeVisible();
  });

  it("has a page for the reference library in Settings", async () => {
    installLatexDoMock();
    render(<App />);
    await screen.findByRole("button", { name: "Account and settings" });
    openFromPicture(/^Settings/);
    const dialog = await screen.findByRole("dialog", { name: /settings/i });
    fireEvent.click(within(dialog).getByRole("button", { name: "Reference Library" }));
    expect(
      within(dialog).getByRole("heading", { name: "Reference Library" }),
    ).toBeVisible();
  });

  it("hides the update notice with Later", async () => {
    installLatexDoMock({
      updateResult: {
        currentVersion: "0.2.0",
        latestVersion: "0.3.0",
        releaseUrl: "https://latexdo.org/downloads/",
        updateAvailable: true,
      },
    });

    render(<App />);

    fireEvent.click(await screen.findByRole("button", { name: "Later" }));
    await waitFor(() => {
      expect(screen.queryByText("Update available")).not.toBeInTheDocument();
    });
  });

  it("shows the What's New dialog after a confirmed upgrade", async () => {
    const api = installLatexDoMock();
    api.getWhatsNew.mockResolvedValue({
      fromVersion: "0.2.0",
      toVersion: "0.3.0",
      releases: [
        {
          schemaVersion: 1,
          product: "LatexDo",
          version: "0.3.0",
          title: "LatexDo 0.3.0",
          summary: "Bigger and faster.",
          publishedAt: "2026-03-01T12:00:00.000Z",
          releaseUrl: "https://latexdo.org/downloads/",
          highlights: [
            {
              id: "latex-reengines",
              category: "compiler",
              title: "Reworked compilation",
              description: "Faster recompiles.",
            },
          ],
        },
      ],
      shouldPresent: true,
      notesAvailable: true,
    });

    render(<App />);

    const dialog = await screen.findByRole("dialog", {
      name: /what.s.new in latexdo 0\.3\.0/i,
    });
    expect(within(dialog).getByText("Reworked compilation")).toBeVisible();
    expect(within(dialog).getByText(/updated from 0\.2\.0/i)).toBeInTheDocument();
  });

  it("dismissing the What's New dialog marks the version presented", async () => {
    const api = installLatexDoMock();
    api.getWhatsNew.mockResolvedValue({
      fromVersion: "0.2.0",
      toVersion: "0.3.0",
      releases: [],
      shouldPresent: true,
      notesAvailable: false,
    });

    render(<App />);

    const dialog = await screen.findByRole("dialog", {
      name: /what.s.new in latexdo 0\.3\.0/i,
    });
    expect(
      within(dialog).getByText(/release notes aren.t available right now/i),
    ).toBeVisible();

    fireEvent.click(within(dialog).getByRole("button", { name: "Continue" }));

    await waitFor(() => {
      expect(api.markWhatsNewPresented).toHaveBeenCalledWith("0.3.0");
    });
    expect(
      screen.queryByRole("dialog", { name: /what.s.new/i }),
    ).not.toBeInTheDocument();
  });

  it("does not auto-show the What's New dialog on a fresh install", async () => {
    const api = installLatexDoMock();
    api.getWhatsNew.mockResolvedValue({
      fromVersion: null,
      toVersion: "0.3.0",
      releases: [],
      shouldPresent: false,
      notesAvailable: false,
    });

    render(<App />);

    await waitFor(() => {
      expect(api.getWhatsNew).toHaveBeenCalledTimes(1);
    });
    expect(
      screen.queryByRole("dialog", { name: /what.s.new/i }),
    ).not.toBeInTheDocument();
  });

  it("opens the What's New dialog from the menu event", async () => {
    const api = installLatexDoMock();
    api.getWhatsNew.mockResolvedValue({
      fromVersion: "0.2.0",
      toVersion: "0.3.0",
      releases: [],
      shouldPresent: false,
      notesAvailable: false,
    });

    render(<App />);

    const listener = api.onWhatsNewOpen.mock.calls[0]?.[0] as (() => void) | undefined;
    expect(listener).toBeDefined();
    act(() => listener?.());

    expect(
      await screen.findByRole("dialog", { name: /what.s.new in latexdo 0\.3\.0/i }),
    ).toBeVisible();
  });

  it("opens the full release notes page from the modal", async () => {
    const api = installLatexDoMock();
    api.getWhatsNew.mockResolvedValue({
      fromVersion: "0.2.0",
      toVersion: "0.3.0",
      releases: [
        {
          schemaVersion: 1,
          product: "LatexDo",
          version: "0.3.0",
          title: "LatexDo 0.3.0",
          publishedAt: "2026-03-01T12:00:00.000Z",
          releaseUrl: "https://latexdo.org/downloads/",
          highlights: [],
        },
      ],
      shouldPresent: true,
      notesAvailable: true,
    });

    render(<App />);

    const dialog = await screen.findByRole("dialog", {
      name: /what.s.new in latexdo 0\.3\.0/i,
    });
    fireEvent.click(
      within(dialog).getByRole("button", { name: /view full release notes/i }),
    );

    await waitFor(() => {
      expect(api.openReleaseNotesPage).toHaveBeenCalledTimes(1);
    });
  });

  it("shows the built-in writing tools, and the TikZ converter only once installed", async () => {
    installLatexDoMock();

    render(<App />);

    // What belongs elsewhere is not in this bar.
    for (const title of [
      "Citation Manager",
      "Extensions",
      "TikZ drawing",
      "Table Generator",
      "Notation Manager",
    ])
      expect(screen.queryByTitle(title)).toBeNull();
    await openTool("Tables");
    expect(screen.getByRole("region", { name: "Tables" })).toBeVisible();
    expect(toolButton("Tables")).toHaveAttribute("aria-current", "page");
    expect(toolButton("Notation")).toBeVisible();
    // Figure to TikZ is a store extension, not part of the app.
    expect(toolButton("Figure to TikZ")).toBeNull();

    fireEvent.click(toolButton("Extensions")!);
    expect(await screen.findByText("Plots and Figures")).toBeVisible();
    expect(screen.queryByText("Citation Workbench")).not.toBeInTheDocument();
    expect(screen.queryByText("Table Generator", { selector: "article *" })).toBeNull();

    const converter = screen.getByText("Figure → TikZ Converter").closest("article")!;
    fireEvent.click(
      within(converter as HTMLElement).getByRole("button", { name: "Install" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(toolButton("Figure to TikZ")).toBeVisible();
  });

  it("opens the TikZ converter's store page from the menu until it is installed", async () => {
    installLatexDoMock();
    render(<App />);

    act(() => menuCommandListener?.("view.tool.tikzConverter"));
    const details = await screen.findByRole("region", { name: "Extension details" });
    expect(within(details).getByText("latexdo.figure-to-tikz")).toBeVisible();
  });

  it("shows extension manifest details in Settings, and goes back to the list", async () => {
    installLatexDoMock();

    render(<App />);

    await openSettingsPage("Extensions");
    const card = (await screen.findByText("Plots and Figures")).closest("article");
    expect(card).not.toBeNull();

    fireEvent.click(
      within(card as HTMLElement).getByRole("button", {
        name: /view plots and figures details/i,
      }),
    );

    const details = screen.getByRole("region", { name: /extension details/i });
    expect(
      within(details).getByRole("heading", { name: "Plots and Figures" }),
    ).toBeVisible();
    expect(within(details).getByText("Identifier")).toBeVisible();
    expect(within(details).getByText("LatexDo")).toBeVisible();
    expect(within(details).getByText("latexdo.plots")).toBeVisible();
    expect(
      within(details).getByText("\\lineplot", { selector: "li code" }),
    ).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "All extensions" }));
    expect(screen.getByLabelText("Search extensions")).toBeVisible();
  });

  it("keeps the citations of the paper when citation checks are disabled", async () => {
    installLatexDoMock();
    window.localStorage.setItem(
      installedExtensionsStorageKey,
      JSON.stringify(["latexdo.citation-workbench"]),
    );
    window.localStorage.setItem(
      settingsStorageKey,
      JSON.stringify(
        acceptedSettings({
          citationAssistantEnabled: false,
          projectBibliographyEnabled: false,
        }),
      ),
    );

    render(<App />);

    await openProjectFromWelcome();
    await openPaperPage("Citations");
    expect(await screen.findByRole("heading", { name: "Bibliography" })).toBeVisible();
  });

  it("closes settings with Escape", async () => {
    installLatexDoMock();

    render(<App />);

    openFromPicture(/^Settings/);
    expect(screen.getByRole("dialog", { name: /settings/i })).toBeVisible();

    fireEvent.keyDown(window, { key: "Escape" });

    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: /settings/i }),
      ).not.toBeInTheDocument();
    });
  });

  it("has the paper's citations in the library, beside one's own papers", async () => {
    installLatexDoMock();
    render(<App />);
    // Without a paper there is nothing to show of one.
    fireEvent.click(screen.getByRole("button", { name: "Library" }));
    const library = await screen.findByRole("region", { name: "Library" });
    expect(within(library).queryByText("This paper")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Write" }));
    await openProjectFromWelcome();
    const paper = await openPaperPage("Citations");
    expect(await screen.findByRole("heading", { name: "Bibliography" })).toBeVisible();
    expect(within(paper).getByRole("button", { name: "Citations" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.queryByRole("tab", { name: "Citation Manager" })).toBeNull();
    // A library is one click away again.
    fireEvent.click(within(library).getByRole("button", { name: /^My library/ }));
    expect(screen.queryByRole("heading", { name: "Bibliography" })).toBeNull();
    // The menu goes to the same place.
    fireEvent.click(screen.getByRole("button", { name: "Write" }));
    act(() => menuCommandListener?.("view.tool.citationManager"));
    expect(await screen.findByRole("heading", { name: "Bibliography" })).toBeVisible();
    expect(library).not.toHaveAttribute("inert");
  });

  it("keeps the citations and the graph as tabs in a browser", async () => {
    const api = installLatexDoMock();
    // The graph moves by itself; here it stands still.
    Object.defineProperty(window, "requestAnimationFrame", {
      configurable: true,
      value: () => 0,
    });
    Object.assign(api, { runtime: "browser" });
    render(<App />);
    // It opens its project by itself.
    await screen.findByLabelText("mock editor");
    fireEvent.click(screen.getByTitle("Citation Manager"));
    expect(
      await screen.findByRole("tab", { name: "Citation Manager" }),
    ).toHaveAttribute("aria-selected", "true");
    fireEvent.click(screen.getByRole("button", { name: "Close Citation Manager" }));
    fireEvent.click(screen.getByTitle("Knowledge graph"));
    expect(screen.getByRole("tab", { name: "Knowledge Graph" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    fireEvent.click(screen.getByRole("button", { name: "Close Knowledge Graph" }));
    expect(screen.queryByRole("tab", { name: "Knowledge Graph" })).toBeNull();
    expect(screen.getByLabelText("mock editor")).toBeVisible();
  });

  it("hides the open panel when its icon is clicked again, leaving the tabs", async () => {
    installLatexDoMock();
    const { container } = render(<App />);
    const explorer = screen.getByTitle("Explorer");
    if (!container.querySelector(".sidebar")) fireEvent.click(explorer);
    expect(explorer).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(explorer);
    expect(container.querySelector(".sidebar")).toBeNull();
    expect(explorer).toHaveAttribute("aria-pressed", "false");
    // Also the next time the app starts.
    expect(localStorage.getItem("latexdo.sidebar-visible")).toBe("false");
    // Another one opens its own panel, and does not close anything.
    fireEvent.click(screen.getByTitle("Checks"));
    fireEvent.click(explorer);
    expect(container.querySelector(".sidebar")).toHaveAttribute(
      "data-view",
      "explorer",
    );
  });

  it("closes the account dialog with Escape", async () => {
    installLatexDoMock();

    render(<App />);

    openFromPicture("Account");
    expect(await screen.findByRole("dialog", { name: /^account$/i })).toBeVisible();

    fireEvent.keyDown(window, { key: "Escape" });

    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: /^account$/i }),
      ).not.toBeInTheDocument();
    });
  });

  it("keeps real source and tour edits when starting and dismissing the tour", async () => {
    const api = installLatexDoMock();
    storeCompleteAiConfig({
      setupComplete: false,
      provider: "off",
      selection: { mode: "off" },
    });
    render(<App />);
    // Every page once, without changing anything.
    while (!screen.queryByRole("radiogroup", { name: "Assistant" }))
      fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));
    fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));
    fireEvent.click(await screen.findByRole("button", { name: "Start Writing" }));
    await waitFor(() =>
      expect(screen.queryByText("Welcome to LatexDo")).not.toBeInTheDocument(),
    );
    await openProjectFromWelcome();
    const editor = await screen.findByRole("textbox", { name: "mock editor" });
    const original = (editor as HTMLTextAreaElement).value;
    fireEvent.change(editor, { target: { value: original + "% unsaved before tour" } });
    fireEvent.click(await screen.findByRole("button", { name: "Continue" }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Next" })).toBeEnabled(),
    );
    expect(screen.getByRole("textbox", { name: "mock editor" })).toHaveValue(
      original + "% unsaved before tour",
    );
    fireEvent.change(screen.getByRole("textbox", { name: "mock editor" }), {
      target: { value: original + "% edited during tour" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Close tour" }));
    expect(screen.getByRole("textbox", { name: "mock editor" })).toHaveValue(
      original + "% edited during tour",
    );
    expect(
      api.writeFile.mock.calls.every(
        (call) => !String(call[2]).includes("Welcome to LatexDo"),
      ),
    ).toBe(true);
  });

  it("shows enabled reporting checks for the active manuscript in Problems", async () => {
    const api = installLatexDoMock();
    api.readFile.mockResolvedValue(
      "\\documentclass{article}\n\\begin{document}\n\\begin{abstract}A\\end{abstract}\n" +
        "\\begin{figure}\\caption{C}\\label{fig:a}\\end{figure}\n\\end{document}\n",
    );
    storeAcceptedSettings({ checkUnreferencedFigures: true });
    render(<App />);
    await openProjectFromWelcome();
    fireEvent.click(screen.getByRole("button", { name: "Close bottom panel" }));
    const statusbar = screen.getByRole("contentinfo", {
      name: "Project diagnostics",
    });
    expect(
      within(statusbar).queryByRole("button", { name: /Show problems/ }),
    ).toBeNull();
    expect(statusbar.querySelector(".statusbar-message")).toBeNull();
    expect(
      within(statusbar).getByRole("button", {
        name: /Open source control|Checkout branch/,
      }),
    ).toBeVisible();
    openOutputPanel();
    fireEvent.click(screen.getByRole("button", { name: /^Problems/ }));
    expect(await screen.findByText('Figure "fig:a" is never referenced')).toBeVisible();
    expect(screen.getByRole("region", { name: "Problems" })).toBeVisible();
  });

  it.each([true, false])(
    "shows help for a compile error only with Error Doctor on (%s)",
    async (errorDoctorEnabled) => {
      const api = installLatexDoMock();
      api.compile.mockResolvedValue({
        ok: false,
        durationMs: 1,
        output: "! Undefined control sequence.",
        diagnostics: [
          {
            file: "main.tex",
            line: 1,
            column: 1,
            severity: "error",
            source: "latex",
            message: "Undefined control sequence",
            title: "Unknown LaTeX command",
            detail: "LaTeX does not know this command.",
            suggestion: "Check how it is spelled.",
          },
        ],
      });
      storeAcceptedSettings({ errorDoctorEnabled });
      render(<App />);
      await openProjectFromWelcome();
      fireEvent.click(screen.getByRole("button", { name: "Compile" }));
      const problems = await screen.findByRole("region", { name: "Problems" });
      fireEvent.click(await within(problems).findByText("Unknown LaTeX command"));
      for (const help of [
        "LaTeX does not know this command.",
        "Check how it is spelled.",
      ])
        expect(within(problems).queryAllByText(help)).toHaveLength(
          errorDoctorEnabled ? 1 : 0,
        );
    },
  );

  it("opens real AI settings from the unconfigured AI sidebar", async () => {
    installLatexDoMock();
    window.localStorage.setItem(
      aiConfigStorageKey,
      JSON.stringify({
        ...defaultAiConfig,
        setupComplete: false,
        provider: "cloud",
        cloud: {
          ...defaultAiConfig.cloud,
          credentialConfigured: false,
        },
      }),
    );

    render(<App />);

    expect(screen.getByText("Welcome to LatexDo")).toBeVisible();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.getByText("Welcome to LatexDo")).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));
    await waitFor(() => {
      expect(screen.queryByText("Welcome to LatexDo")).not.toBeInTheDocument();
    });

    fireEvent.click(screen.getByTitle("AI assistant"));
    fireEvent.click(await screen.findByRole("button", { name: "AI settings" }));

    const dialog = await screen.findByRole("dialog", { name: /settings/i });
    expect(within(dialog).getByRole("radio", { name: "Another AI" })).toBeChecked();
    expect(within(dialog).getByLabelText("Custom provider")).toHaveValue(
      `cloud:${defaultAiConfig.cloud.providerId}`,
    );
    expect(within(dialog).queryByText("Welcome to LatexDo")).not.toBeInTheDocument();
  });

  it("opens API key and ORCID links through the app external URL API", async () => {
    const api = installLatexDoMock();
    window.localStorage.setItem(
      aiConfigStorageKey,
      JSON.stringify({
        ...defaultAiConfig,
        setupComplete: true,
        provider: "cloud",
      }),
    );

    render(<App />);

    openFromPicture(/^Settings/);
    const settingsDialog = await screen.findByRole("dialog", { name: /settings/i });
    fireEvent.click(
      within(settingsDialog).getByRole("button", { name: "AI Assistant" }),
    );
    const providerSelect = within(settingsDialog).getByLabelText(
      "Custom provider",
    ) as HTMLSelectElement;
    const providerKeyUrls = [
      ["cloud:anthropic", "https://console.anthropic.com/settings/keys"],
      ["cloud:openai", "https://platform.openai.com/api-keys"],
      ["cloud:gemini", "https://aistudio.google.com/apikey"],
      ["cloud:groq", "https://console.groq.com/keys"],
      ["cloud:deepseek", "https://platform.deepseek.com/api_keys"],
      ["cloud:mistral", "https://console.mistral.ai/api-keys"],
      ["cloud:openrouter", "https://openrouter.ai/keys"],
    ] as const;
    for (const [provider, url] of providerKeyUrls) {
      fireEvent.change(providerSelect, { target: { value: provider } });
      fireEvent.click(
        within(settingsDialog).getByRole("button", { name: /Get API key/i }),
      );
      expect(api.openExternalUrl).toHaveBeenLastCalledWith(url);
    }

    fireEvent.click(within(settingsDialog).getByRole("button", { name: "Done" }));
    openFromPicture("Account");
    const profileDialog = await screen.findByRole("dialog", {
      name: /^account$/i,
    });
    fireEvent.click(
      within(profileDialog).getByRole("button", { name: "Import ORCID record" }),
    );
    fireEvent.click(
      within(profileDialog).getByRole("button", {
        name: "Get an iD",
      }),
    );

    expect(api.openExternalUrl).toHaveBeenCalledWith("https://orcid.org/register");
  });

  it("opens provider API key pages from the unconfigured AI sidebar", async () => {
    const api = installLatexDoMock();
    window.localStorage.setItem(
      aiConfigStorageKey,
      JSON.stringify({
        ...defaultAiConfig,
        setupComplete: true,
        provider: "cloud",
        cloud: {
          ...defaultAiConfig.cloud,
          providerId: "openai",
          credentialConfigured: false,
        },
      }),
    );

    render(<App />);

    fireEvent.click(screen.getByTitle("AI assistant"));
    fireEvent.click(await screen.findByRole("button", { name: "Get API key" }));

    expect(api.openExternalUrl).toHaveBeenCalledWith(
      "https://platform.openai.com/api-keys",
    );
  });

  it("fetches Ollama models and starts with no default Ollama model", async () => {
    installLatexDoMock();
    const detectOllama = vi.fn().mockResolvedValue({
      available: true,
      models: ["llama3.1:8b", "mistral:latest"],
    });
    Object.defineProperty(window, "aiApi", {
      configurable: true,
      value: { detectOllama },
    });
    window.localStorage.setItem(
      aiConfigStorageKey,
      JSON.stringify({
        ...defaultAiConfig,
        setupComplete: true,
        provider: "ollama",
      }),
    );

    render(<App />);

    openFromPicture(/^Settings/);
    const dialog = await screen.findByRole("dialog", { name: /settings/i });
    fireEvent.click(within(dialog).getByRole("button", { name: "AI Assistant" }));

    const modelSelect = (await within(dialog).findByLabelText(
      "Model",
    )) as HTMLSelectElement;
    expect(modelSelect).toHaveValue("");

    await within(dialog).findByRole("option", { name: "llama3.1:8b" });
    expect(detectOllama).toHaveBeenCalledWith("http://127.0.0.1:11434");

    fireEvent.change(modelSelect, { target: { value: "llama3.1:8b" } });
    expect(modelSelect).toHaveValue("llama3.1:8b");

    await waitFor(() => {
      expect(
        JSON.parse(window.localStorage.getItem(aiConfigStorageKey) ?? "{}").ollamaModel,
      ).toBe("llama3.1:8b");
    });
  });

  it("does not ask to download a local model that is already on disk (#262)", async () => {
    const runtime = findLocalModel(defaultAiConfig.modelId)!;
    const downloadModel = vi.fn().mockResolvedValue({ ok: true });
    Object.defineProperty(window, "aiApi", {
      configurable: true,
      value: {
        listModels: vi.fn().mockResolvedValue([
          {
            id: runtime.id,
            fileName: runtime.fileName,
            downloaded: true,
            path: `/models/${runtime.fileName}`,
            sizeBytes: 1024,
          },
        ]),
        downloadModel,
        subscribeDownload: vi.fn(() => vi.fn()),
        getSystemCapabilities: vi.fn().mockResolvedValue(highRamCapabilities),
      },
    });
    // As after an update: setup is done but the saved flag says "not downloaded".
    window.localStorage.setItem(
      aiConfigStorageKey,
      JSON.stringify({
        ...defaultAiConfig,
        setupComplete: true,
        provider: "local",
        modelDownloaded: false,
      }),
    );

    render(<App />);

    await waitFor(() => {
      expect(
        JSON.parse(window.localStorage.getItem(aiConfigStorageKey) ?? "{}")
          .modelDownloaded,
      ).toBe(true);
    });
    expect(downloadModel).not.toHaveBeenCalled();
  });

  it("splits LatexDo AI downloads from Local Model GGUF imports", async () => {
    installLatexDoMock();
    const downloadedLatexDoAiModels = [
      {
        id: "qwen2.5-coder-3b",
        fileName: "qwen2.5-coder-3b-instruct-q4_k_m.gguf",
        downloaded: true,
        path: "/models/qwen2.5-coder-3b-instruct-q4_k_m.gguf",
        sizeBytes: 1024,
      },
    ];
    const importedModels = [
      ...downloadedLatexDoAiModels,
      {
        id: "custom.gguf",
        fileName: "custom.gguf",
        downloaded: true,
        path: "/models/custom.gguf",
        sizeBytes: 1024,
      },
    ];
    const listModels = vi
      .fn()
      // Launch reconciliation, then opening AI settings: nothing on disk yet.
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(downloadedLatexDoAiModels)
      .mockResolvedValue(importedModels);
    const downloadModel = vi.fn().mockResolvedValue({ ok: true });
    const importModel = vi.fn().mockResolvedValue({
      id: "custom.gguf",
      fileName: "custom.gguf",
      downloaded: true,
      path: "/models/custom.gguf",
      sizeBytes: 1024,
    });
    Object.defineProperty(window, "aiApi", {
      configurable: true,
      value: {
        listModels,
        downloadModel,
        subscribeDownload: vi.fn(() => vi.fn()),
        importModel,
        getSystemCapabilities: vi.fn().mockResolvedValue(highRamCapabilities),
      },
    });
    window.localStorage.setItem(
      aiConfigStorageKey,
      JSON.stringify({
        ...defaultAiConfig,
        setupComplete: true,
        provider: "local",
      }),
    );

    render(<App />);

    openFromPicture(/^Settings/);
    const dialog = await screen.findByRole("dialog", { name: /settings/i });
    fireEvent.click(within(dialog).getByRole("button", { name: "AI Assistant" }));

    const model = (name: string) => within(dialog).getByRole("radio", { name });
    expect(model("LatexDo AI Plus")).toBeChecked();
    expect(model("LatexDo AI")).not.toBeChecked();
    expect(within(dialog).queryByLabelText("Model")).not.toBeInTheDocument();
    expect(
      within(dialog).queryByRole("button", { name: /Import/i }),
    ).not.toBeInTheDocument();

    fireEvent.click(
      await within(dialog).findByRole("button", { name: /Download LatexDo AI Plus/ }),
    );
    await waitFor(() => {
      expect(downloadModel).toHaveBeenCalledWith("latexdo-ai-plus");
    });

    fireEvent.click(model("Another AI"));
    expect(model("Another AI")).toBeChecked();
    const customProviderSelect = within(dialog).getByLabelText(
      "Custom provider",
    ) as HTMLSelectElement;
    fireEvent.change(customProviderSelect, { target: { value: "local-model" } });
    expect(customProviderSelect).toHaveValue("local-model");
    expect(await within(dialog).findByLabelText("Model")).toBeVisible();

    fireEvent.click(within(dialog).getByRole("button", { name: /Import/i }));
    await waitFor(() => expect(importModel).toHaveBeenCalledTimes(1));
    await within(dialog).findByRole("option", {
      name: /custom\s+·\s+1\.0 KB/i,
    });

    await waitFor(() => {
      const saved = JSON.parse(window.localStorage.getItem(aiConfigStorageKey) ?? "{}");
      expect(saved.provider).toBe("local");
      expect(saved.modelId).toBe("imported-gguf:custom.gguf");
      expect(saved.modelDownloaded).toBe(true);
    });
  });

  it("opens the graph of the paper in the library and returns to the unsaved document", async () => {
    installLatexDoMock();
    Object.defineProperty(window, "requestAnimationFrame", {
      configurable: true,
      value: vi.fn(() => 1),
    });
    render(<App />);
    await openProjectFromWelcome();
    fireEvent.change(await screen.findByLabelText("mock editor"), {
      target: { value: "Unsaved paper prose" },
    });
    const paper = await openPaperPage("Graph");
    expect(screen.getByRole("tabpanel", { name: "Knowledge Graph" })).toBeVisible();
    expect(within(paper).getByRole("button", { name: "Graph" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.queryByRole("tab", { name: "Knowledge Graph" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Write" }));
    expect(screen.getByLabelText("mock editor")).toHaveValue("Unsaved paper prose");
  });

  it("has the graph beside the text too, as a tab, and draws it only once", async () => {
    installLatexDoMock();
    Object.defineProperty(window, "requestAnimationFrame", {
      configurable: true,
      value: vi.fn(() => 1),
    });
    render(<App />);
    fireEvent.click(screen.getByTitle("Knowledge graph"));
    expect(screen.queryByRole("tab", { name: "Knowledge Graph" })).toBeNull();
    await openProjectFromWelcome();
    fireEvent.click(screen.getByTitle("Knowledge graph"));
    const tab = () => screen.queryByRole("tab", { name: "Knowledge Graph" });
    expect(tab()).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("button", { name: "Write" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    const drawn = () => document.querySelectorAll(".knowledge-graph-tab");
    expect(drawn()).toHaveLength(1);

    await openPaperPage("Graph");
    expect(drawn()).toHaveLength(1);
    expect(drawn()[0]!.closest(".library-environment")).not.toBeNull();
    // Its tab is still there after the visit to the library.
    fireEvent.click(screen.getByRole("button", { name: "Write" }));
    expect(tab()).toHaveAttribute("aria-selected", "true");
    expect(drawn()).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Close Knowledge Graph" }));
    expect(tab()).toBeNull();
    expect(screen.getByLabelText("mock editor")).toBeVisible();
  });

  it("lets chat target the graph and actually filters its entries using unsaved paper text", async () => {
    const api = installLatexDoMock();
    Object.defineProperty(window, "requestAnimationFrame", {
      configurable: true,
      value: vi.fn(() => 1),
    });
    Object.defineProperty(HTMLElement.prototype, "scrollTo", {
      configurable: true,
      value: vi.fn(),
    });
    storeCompleteAiConfig({
      provider: "cloud",
      cloud: { ...defaultAiConfig.cloud, credentialConfigured: true },
    });
    api.listProject.mockResolvedValue([
      ...entries,
      {
        name: "refs.bib",
        path: "/Users/omar/project/refs.bib",
        relativePath: "refs.bib",
        type: "file",
      },
    ]);
    api.readFile.mockImplementation(async (_id: string, path: string) =>
      path === "refs.bib"
        ? "@article{graph, title={Graph neural networks for citation recommendation}, author={Smith, Jane}, year={2024}}\n@article{marine, title={Marine biology of coral reefs}, author={Lee, Kai}, year={2020}}"
        : "Old unrelated paper",
    );
    const generate = vi
      .spyOn(aiClient, "generateStep")
      .mockResolvedValueOnce({
        type: "tool_calls",
        content: "",
        toolCalls: [
          { id: "filter", name: "filter_knowledge_graph", args: { mode: "related" } },
        ],
      })
      .mockResolvedValueOnce({
        type: "text",
        content: "Showing the matching references.",
      });
    render(<App />);
    await openProjectFromWelcome();
    fireEvent.change(await screen.findByLabelText("mock editor"), {
      target: { value: "We study graph neural networks for citation recommendation." },
    });
    const paper = await openPaperPage("Graph");
    await screen.findByText(/2 papers/);
    fireEvent.click(within(paper).getByRole("button", { name: "AI assistant" }));
    fireEvent.change(await screen.findByLabelText("AI target tab"), {
      target: { value: "workspace:knowledge-graph" },
    });
    const composer = screen.getByPlaceholderText(/ask|message/i);
    fireEvent.change(composer, {
      target: { value: "Show me only entries related to my paper" },
    });
    fireEvent.keyDown(composer, { key: "Enter" });
    await screen.findByText("Showing the matching references.");
    expect(screen.getByText(/Related to main.tex.*1 of 2 entries/)).toBeVisible();
    expect(document.querySelectorAll(".kg-node")).toHaveLength(1);
    expect(generate.mock.calls[0][0].messages[0].content).toContain(
      'AI target tab: "Knowledge Graph"',
    );
    expect(
      generate.mock.calls[0][0].tools.some(
        (tool) => tool.name === "get_active_document",
      ),
    ).toBe(false);
    expect(api.writeFile).not.toHaveBeenCalled();
    // The filter is still there after a look at the text.
    fireEvent.click(screen.getByRole("button", { name: "Write" }));
    await openPaperPage("Graph");
    expect(document.querySelectorAll(".kg-node")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Show all entries" }));
    act(() => {
      vi.mocked(window.requestAnimationFrame).mock.calls.at(-1)?.[0](0);
    });
    expect(document.querySelectorAll(".kg-node")).toHaveLength(2);
    generate.mockRestore();
  });

  it("keeps a pinned document as the AI target when the user switches to the graph during a reply", async () => {
    installLatexDoMock();
    Object.defineProperty(window, "requestAnimationFrame", {
      configurable: true,
      value: vi.fn(() => 1),
    });
    Object.defineProperty(HTMLElement.prototype, "scrollTo", {
      configurable: true,
      value: vi.fn(),
    });
    storeCompleteAiConfig({
      provider: "cloud",
      cloud: { ...defaultAiConfig.cloud, credentialConfigured: true },
    });
    let respond!: (step: import("./features/ai/aiTypes").GenerationStep) => void;
    const generate = vi
      .spyOn(aiClient, "generateStep")
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            respond = resolve;
          }),
      )
      .mockResolvedValueOnce({ type: "text", content: "Read the chosen document." });
    render(<App />);
    await openProjectFromWelcome();
    fireEvent.change(await screen.findByLabelText("mock editor"), {
      target: { value: "Unsaved target document" },
    });
    fireEvent.click(screen.getByTitle("AI assistant"));
    fireEvent.change(await screen.findByLabelText("AI target tab"), {
      target: { value: entries[0].path },
    });
    const composer = screen.getByPlaceholderText(/Ask the AI/);
    fireEvent.change(composer, { target: { value: "Read this tab" } });
    fireEvent.keyDown(composer, { key: "Enter" });
    await waitFor(() => expect(generate).toHaveBeenCalledOnce());
    await openPaperPage("Graph");
    await act(async () =>
      respond({
        type: "tool_calls",
        content: "",
        toolCalls: [{ id: "doc", name: "get_active_document", args: {} }],
      }),
    );
    await screen.findByText("Read the chosen document.");
    expect(
      generate.mock.calls[1][0].messages.find((message) => message.role === "tool")
        ?.content,
    ).toBe("Unsaved target document");
    expect(screen.getByLabelText("AI target tab")).toHaveValue(entries[0].path);
    expect(screen.getByRole("tabpanel", { name: "Knowledge Graph" })).toBeVisible();
    generate.mockRestore();
  });

  it("creates AI chat tabs from New chat, navigates and closes them", async () => {
    installLatexDoMock();
    Object.defineProperty(HTMLElement.prototype, "scrollTo", {
      configurable: true,
      value: vi.fn(),
    });
    window.localStorage.setItem(
      aiConfigStorageKey,
      JSON.stringify({
        ...defaultAiConfig,
        setupComplete: true,
        provider: "cloud",
        cloud: {
          ...defaultAiConfig.cloud,
          credentialConfigured: true,
        },
      }),
    );

    render(<App />);

    fireEvent.click(screen.getByTitle("AI assistant"));
    expect(await screen.findByRole("tab", { name: "Chat 1" })).toHaveAttribute(
      "aria-selected",
      "true",
    );

    const newChatIcon = screen.getByTitle("New chat").querySelector("svg");
    expect(newChatIcon).not.toBeNull();
    fireEvent.click(newChatIcon as SVGSVGElement);

    expect(await screen.findByRole("tab", { name: "Chat 2" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await waitFor(() => {
      const saved = JSON.parse(
        window.localStorage.getItem("latexdo.ai.chatTabs.v1") ?? "{}",
      );
      expect(saved.chats).toHaveLength(2);
      expect(saved.activeId).toMatch(/^ai-chat-2-/);
    });
    expect(screen.getByRole("tab", { name: "Chat 1" })).toHaveAttribute(
      "aria-selected",
      "false",
    );

    fireEvent.keyDown(screen.getByRole("tab", { name: "Chat 2" }), {
      key: "ArrowLeft",
    });
    expect(screen.getByRole("tab", { name: "Chat 1" })).toHaveFocus();
    expect(screen.getByRole("tab", { name: "Chat 1" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    fireEvent.keyDown(screen.getByRole("tab", { name: "Chat 1" }), { key: "End" });
    expect(screen.getByRole("tab", { name: "Chat 2" })).toHaveFocus();

    fireEvent.click(screen.getByRole("button", { name: "Close Chat 2" }));

    await waitFor(() => {
      expect(screen.queryByRole("tab", { name: "Chat 2" })).not.toBeInTheDocument();
    });
    expect(screen.getByRole("tab", { name: "Chat 1" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("has the same chats in the AI environment, and keeps a draft on the way", async () => {
    installLatexDoMock();
    window.localStorage.setItem(
      aiConfigStorageKey,
      JSON.stringify({ ...defaultAiConfig, setupComplete: true }),
    );
    render(<App />);
    const go = (name: string) =>
      fireEvent.click(
        within(screen.getByRole("group", { name: "Environments" })).getByRole(
          "button",
          { name },
        ),
      );
    go("AI");
    const place = await screen.findByRole("region", { name: "AI" });
    const composer = await within(place).findByPlaceholderText(
      "Ask a research question…",
    );
    expect(composer).toHaveFocus();
    // Research is on here, and it is about no tab.
    expect(within(place).queryByLabelText("AI target tab")).toBeNull();
    expect(within(place).getByRole("button", { name: "Research" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    fireEvent.change(composer, { target: { value: "Half a question" } });

    // Beside the paper it is the very same one.
    go("Write");
    expect(screen.queryByRole("region", { name: "AI" })).toBeNull();
    fireEvent.click(screen.getByTitle("AI assistant"));
    expect(await screen.findByDisplayValue("Half a question")).toBe(composer);

    go("AI");
    const chats = await screen.findByRole("navigation", { name: "Chats" });
    fireEvent.click(within(chats).getByRole("button", { name: "New chat" }));
    expect(within(chats).getByRole("button", { name: "Chat 2" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    fireEvent.click(within(chats).getByRole("button", { name: "Close Chat 2" }));
    expect(within(chats).queryByRole("button", { name: "Chat 2" })).toBeNull();
    expect(screen.getByDisplayValue("Half a question")).toBe(composer);
  });

  it("restores saved AI chat tabs and messages", async () => {
    installLatexDoMock();
    Object.defineProperty(HTMLElement.prototype, "scrollTo", {
      configurable: true,
      value: vi.fn(),
    });
    window.localStorage.setItem(
      aiConfigStorageKey,
      JSON.stringify({
        ...defaultAiConfig,
        setupComplete: true,
        provider: "cloud",
        cloud: {
          ...defaultAiConfig.cloud,
          credentialConfigured: true,
        },
      }),
    );
    window.localStorage.setItem(
      "latexdo.ai.chatTabs.v1",
      JSON.stringify({
        chats: [{ id: "ai-chat-saved", title: "Saved chat" }],
        activeId: "ai-chat-saved",
        nextNumber: 2,
      }),
    );
    window.localStorage.setItem(
      "latexdo.ai.chatState.ai-chat-saved.v1",
      JSON.stringify({
        version: 1,
        messages: [
          {
            id: "saved-user-message",
            role: "user",
            text: "saved question",
            activity: [],
          },
          {
            id: "saved-assistant-message",
            role: "assistant",
            text: "saved answer",
            activity: [],
          },
        ],
        history: [
          { role: "user", content: "saved question" },
          { role: "assistant", content: "saved answer" },
        ],
        updatedAt: Date.now(),
      }),
    );

    render(<App />);

    fireEvent.click(screen.getByTitle("AI assistant"));
    expect(await screen.findByRole("tab", { name: "Saved chat" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(await screen.findByText("saved question")).toBeVisible();
    expect(screen.getByText("saved answer")).toBeVisible();

    fireEvent.click(screen.getByTitle("Close AI assistant"));
    fireEvent.click(screen.getByTitle("AI assistant"));

    expect(await screen.findByText("saved question")).toBeVisible();
    expect(screen.getByText("saved answer")).toBeVisible();
  });

  it("opens a library from the account window", async () => {
    const api = installLatexDoMock();
    api.library.snapshot.mockResolvedValue({
      libraries: [
        { id: "MAIN2222", name: "My library" },
        { id: "WWWW2222", name: "Work" },
      ],
      items: [],
      collections: [],
      storagePath: "",
    });
    render(<App />);
    fireEvent.click(
      await screen.findByRole("button", { name: "Account and settings" }),
    );
    fireEvent.click(screen.getByRole("menuitem", { name: "Account" }));
    fireEvent.click(await screen.findByRole("button", { name: "Open Work" }));
    expect(screen.queryByRole("dialog", { name: "Account" })).toBeNull();
    expect(
      await screen.findByRole("heading", { name: "Work" }, { timeout: 10_000 }),
    ).toBeVisible();
  });

  it("shows who you are on the account button: your picture, else your initials", async () => {
    installLatexDoMock();
    const key = "latexdo.ai.config.v1";
    const button = () => screen.findByRole("button", { name: "Account and settings" });
    const saveProfile = (profile: object) =>
      window.localStorage.setItem(
        key,
        JSON.stringify({
          ...JSON.parse(window.localStorage.getItem(key) ?? "{}"),
          profile,
        }),
      );
    const picture = "data:image/jpeg;base64,AAAA";
    saveProfile({ displayName: "Ada Lovelace", picture });
    const view = render(<App />);
    expect((await button()).querySelector("img")).toHaveAttribute("src", picture);
    view.unmount();
    saveProfile({ displayName: "Ada Lovelace" });
    render(<App />);
    expect(await button()).toHaveTextContent("AL");
  });

  it("opens the AI chat in a tab, keeps the draft, and moves it back", async () => {
    installLatexDoMock();
    render(<App />);
    fireEvent.click(screen.getByTitle("AI assistant"));
    const draft = await screen.findByPlaceholderText("Ask the AI anything");
    fireEvent.change(draft, { target: { value: "half a question" } });

    fireEvent.click(screen.getByTitle("Open the chat in a tab"));
    const tab = await screen.findByRole("tab", { name: /AI chat/ });
    expect(tab).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("region", { name: "AI chat" })).toContainElement(draft);
    expect(draft).toHaveValue("half a question");

    // Another tab comes forward; the toolbar button brings the chat back.
    fireEvent.click(screen.getByRole("tab", { name: /Welcome/ }));
    expect(tab).toHaveAttribute("aria-selected", "false");
    fireEvent.click(screen.getByTitle("AI assistant"));
    expect(tab).toHaveAttribute("aria-selected", "true");

    fireEvent.click(screen.getByTitle("Move the chat back to the side"));
    expect(screen.queryByRole("tab", { name: /AI chat/ })).toBeNull();
    expect(document.querySelector('.sidebar[data-view="ai"]')).toContainElement(draft);
    expect(draft).toHaveValue("half a question");
  });

  it("creates a project from a welcome template", async () => {
    const api = installLatexDoMock();

    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Start from a template" }));
    fireEvent.click(screen.getByRole("button", { name: /research paper/i }));

    await waitFor(() => {
      expect(api.createProject).toHaveBeenCalledWith({
        folderName: "Research Paper",
      });
    });
    expect(api.writeFile).toHaveBeenCalledWith(
      "project-1",
      "main.tex",
      expect.stringContaining("\\section{Introduction}"),
    );
    expect(api.writeFile).toHaveBeenCalledWith(
      "project-1",
      "references.bib",
      expect.stringContaining("@misc{latexdo2026"),
    );
  });

  it("hides the Changes group when there are no unstaged Git changes", async () => {
    installLatexDoMock({
      gitStatus: {
        isRepo: true,
        branch: "main",
        entries: [
          {
            path: "main.tex",
            indexStatus: "modified",
            worktreeStatus: "unmodified",
            staged: true,
            unstaged: false,
            untracked: false,
            conflicted: false,
          },
        ],
      },
    });

    render(<App />);
    await openProjectFromWelcome();

    fireEvent.click(screen.getByTitle("Source control"));

    expect(
      await screen.findByRole("button", { name: "Unstage all changes" }),
    ).toBeEnabled();
    expect(
      screen.queryByRole("button", { name: /discard all unstaged changes/i }),
    ).not.toBeInTheDocument();
  });

  it("routes destructive Git discard buttons through the preload API", async () => {
    const api = installLatexDoMock({
      gitStatus: {
        isRepo: true,
        branch: "main",
        entries: [
          {
            path: "main.tex",
            indexStatus: "unmodified",
            worktreeStatus: "modified",
            staged: false,
            unstaged: true,
            untracked: false,
            conflicted: false,
          },
        ],
      },
    });

    render(<App />);
    await openProjectFromWelcome();

    fireEvent.click(screen.getByTitle("Source control"));

    await waitFor(() =>
      expect(screen.getByTitle("Source control")).toHaveAccessibleName(
        "Source control (1 changed file)",
      ),
    );
    expect(
      screen.getByTitle("Source control").querySelector(".activity-change-badge"),
    ).toHaveTextContent("1");
    const discardFile = await screen.findByRole("button", {
      name: /discard main\.tex/i,
    });
    expect(discardFile).toBeEnabled();
    fireEvent.click(discardFile);

    await waitFor(() => {
      expect(api.discardGitFile).toHaveBeenCalledWith("project-1", "main.tex");
    });

    const discardAll = screen.getByRole("button", {
      name: /discard all unstaged changes/i,
    });
    expect(discardAll).toBeEnabled();
    fireEvent.click(discardAll);

    await waitFor(() => {
      expect(api.discardAllGit).toHaveBeenCalledWith("project-1");
    });
  });

  it("reloads an open tab after discarding so the discarded text is not saved back", async () => {
    const api = installLatexDoMock({
      gitStatus: {
        isRepo: true,
        branch: "main",
        entries: [
          {
            path: "main.tex",
            indexStatus: "unmodified",
            worktreeStatus: "modified",
            staged: false,
            unstaged: true,
            untracked: false,
            conflicted: false,
          },
        ],
      },
    });
    render(<App />);
    await openProjectFromWelcome();
    const editor = await screen.findByRole("textbox", { name: "mock editor" });
    const onDisk = (editor as HTMLTextAreaElement).value;
    fireEvent.change(editor, { target: { value: onDisk + "% change to discard" } });

    // Git puts the committed text back on disk.
    api.readFile.mockResolvedValue(onDisk);
    api.discardGitFile.mockResolvedValue({ discarded: true });
    fireEvent.click(screen.getByTitle("Source control"));
    fireEvent.click(await screen.findByRole("button", { name: /discard main\.tex/i }));

    await waitFor(() =>
      expect(screen.getByRole("textbox", { name: "mock editor" })).toHaveValue(onDisk),
    );
  });

  it("saves unsaved tabs before the window closes instead of losing them (#229)", async () => {
    const api = installLatexDoMock();
    // The app closes the window, not the page: a waiting reload needs that.
    const finishClose = vi.fn(async () => undefined);
    Object.assign(api, { finishClose });
    render(<App />);
    await openProjectFromWelcome();
    const editor = await screen.findByRole("textbox", { name: "mock editor" });
    const edited =
      (editor as HTMLTextAreaElement).value + "% written just before closing";
    fireEvent.change(editor, { target: { value: edited } });

    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    await waitFor(() =>
      expect(api.writeFile).toHaveBeenCalledWith("project-1", "main.tex", edited),
    );
    await waitFor(() => expect(finishClose).toHaveBeenCalled());
  });

  it("reopens the tabs a project had when it was last open (#229)", async () => {
    window.localStorage.setItem(
      "latexdo.session.tabs.v1",
      JSON.stringify({
        "/Users/omar/project": { open: ["main.tex"], active: "main.tex", savedAt: 1 },
      }),
    );
    installLatexDoMock();
    render(<App />);
    await openProjectFromWelcome();
    expect(await screen.findByRole("textbox", { name: "mock editor" })).toBeVisible();
    // After restoring, the tabs are remembered again as they are now.
    await waitFor(() => {
      const saved = JSON.parse(
        window.localStorage.getItem("latexdo.session.tabs.v1") ?? "{}",
      )["/Users/omar/project"];
      expect(saved.open).toContain("main.tex");
      expect(saved.savedAt).toBeGreaterThan(1);
    });
  });

  it("leaves the previous project's files behind when switching projects", async () => {
    window.localStorage.setItem(
      "latexdo.session.tabs.v1",
      JSON.stringify({
        "/Users/omar/second": { open: ["main.tex"], active: "main.tex", savedAt: 1 },
      }),
    );
    const api = installLatexDoMock();
    api.listProject.mockImplementation(async (id: string) => {
      // Real listings take a moment, while the old file list is still there.
      await new Promise((resolve) => setTimeout(resolve, 20));
      return id === "project-2"
        ? [{ ...entries[0]!, path: "/Users/omar/second/main.tex" }]
        : entries;
    });
    render(<App />);
    await openProjectFromWelcome();
    api.openProject.mockResolvedValue({
      id: "project-2",
      name: "second",
      rootPath: "/Users/omar/second",
    });
    const [openFromMenu] = api.onOpenProjectMenu.mock.calls.at(-1) as unknown as [
      () => void,
    ];
    act(() => openFromMenu());
    await waitFor(() =>
      expect(api.readFile).toHaveBeenCalledWith("project-2", "main.tex"),
    );
    await screen.findByText("Ready", { selector: ".status-message" });
    expect(
      await screen.findAllByRole("button", { name: "Close main.tex" }),
    ).toHaveLength(1);
  });

  it("offers a quiet way to support LatexDo from the welcome page (#181)", async () => {
    const api = installLatexDoMock();
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Support it" }));
    await waitFor(() =>
      expect(api.openExternalUrl).toHaveBeenCalledWith(
        "https://www.latexdo.org/donations/",
      ),
    );
  });

  it("shows source-control changes as a tree with expandable folders", async () => {
    installLatexDoMock({
      gitStatus: {
        isRepo: true,
        branch: "main",
        entries: [
          {
            path: "main.tex",
            indexStatus: "unmodified",
            worktreeStatus: "modified",
            staged: false,
            unstaged: true,
            untracked: false,
            conflicted: false,
          },
          {
            path: "chapters/intro.tex",
            indexStatus: "unmodified",
            worktreeStatus: "added",
            staged: false,
            unstaged: true,
            untracked: false,
            conflicted: false,
          },
        ],
      },
    });

    render(<App />);
    await openProjectFromWelcome();
    fireEvent.click(screen.getByTitle("Source control"));

    fireEvent.click(await screen.findByRole("button", { name: "View as Tree" }));
    const chaptersGroup = screen.getByRole("button", { name: "chapters" });
    expect(chaptersGroup).toHaveAttribute("aria-expanded", "true");
    expect(
      screen.getByRole("button", {
        name: /open working tree diff for chapters\/intro\.tex/i,
      }),
    ).toBeVisible();

    fireEvent.click(chaptersGroup);

    expect(chaptersGroup).toHaveAttribute("aria-expanded", "false");
    expect(
      screen.queryByRole("button", {
        name: /open working tree diff for chapters\/intro\.tex/i,
      }),
    ).not.toBeInTheDocument();

    fireEvent.click(chaptersGroup);

    expect(
      screen.getByRole("button", {
        name: /open working tree diff for chapters\/intro\.tex/i,
      }),
    ).toBeVisible();
  });

  it("keeps source control visible when Git history data is partial", async () => {
    const api = installLatexDoMock({
      gitStatus: {
        isRepo: true,
        branch: "main",
        entries: [],
      },
    });
    const partialHistory = {
      scope: "repo" as const,
      target: null,
      commits: [
        {
          hash: "abcdef1234567890",
          shortHash: "abcdef1",
          parents: [],
          subject: "Partial commit from older backend",
          authorName: "Omar",
          authorEmail: "",
          authoredAt: "",
          refs: [],
          lane: 0,
          segments: [],
          isHead: false,
        } as GitGraphCommit,
      ],
    };
    api.getGitHistory.mockResolvedValue(partialHistory);
    api.getGitGraph.mockResolvedValue({ ...partialHistory, hasMore: false });

    render(<App />);
    await openProjectFromWelcome();
    fireEvent.click(screen.getByTitle("Source control"));

    expect(await screen.findByText("Source Control")).toBeVisible();
    // Commits live in the Graph section under the changes.
    const partialCommit = (
      await screen.findAllByText("Partial commit from older backend")
    )[0];
    expect(partialCommit).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Graph" }));
    expect(
      screen.queryByText("Partial commit from older backend"),
    ).not.toBeInTheDocument();
  });

  it("opens staged and unstaged occurrences as distinct Monaco diff sessions", async () => {
    const api = installLatexDoMock({
      gitStatus: {
        isRepo: true,
        branch: "main",
        entries: [
          {
            path: "main.tex",
            indexStatus: "modified",
            worktreeStatus: "modified",
            staged: true,
            unstaged: true,
            untracked: false,
            conflicted: false,
          },
        ],
      },
    });

    render(<App />);
    await openProjectFromWelcome();
    fireEvent.click(screen.getByTitle("Source control"));

    fireEvent.click(
      await screen.findByRole("button", {
        name: /open working tree diff for main\.tex/i,
      }),
    );

    await waitFor(() => {
      expect(api.getGitEditorDiff).toHaveBeenCalledWith(
        "project-1",
        "main.tex",
        "changes",
      );
    });
    expect(await screen.findByTestId("mock-diff-editor")).toBeVisible();
    expect(
      screen.getByRole("button", {
        name: /main\.tex \(index\).*main\.tex \(working tree\)/i,
      }),
    ).toBeVisible();
    expect(screen.getByRole("tab", { name: /^main\.tex$/i })).toBeVisible();

    fireEvent.click(
      screen.getByRole("button", {
        name: /open staged diff for main\.tex/i,
      }),
    );
    await waitFor(() => {
      expect(api.getGitEditorDiff).toHaveBeenLastCalledWith(
        "project-1",
        "main.tex",
        "staged",
      );
    });
    expect(
      screen.getByRole("button", {
        name: /main\.tex \(head\).*main\.tex \(index\)/i,
      }),
    ).toBeVisible();
  });

  it("compiles both sides of a source diff to compare their PDFs", async () => {
    const api = installLatexDoMock({
      gitStatus: {
        isRepo: true,
        branch: "main",
        entries: [
          {
            path: "main.tex",
            indexStatus: "unmodified",
            worktreeStatus: "modified",
            staged: false,
            unstaged: true,
            untracked: false,
            conflicted: false,
          },
        ],
      },
    });
    const compileGitRevisionPdf = vi.fn().mockResolvedValue({
      ok: false,
      output: "! Undefined control sequence.",
      error: "This revision did not compile.",
      cached: false,
      skipped: [],
    });
    Object.assign(api, { compileGitRevisionPdf });

    render(<App />);
    await openProjectFromWelcome();
    fireEvent.click(screen.getByTitle("Source control"));
    fireEvent.click(
      await screen.findByRole("button", {
        name: /open working tree diff for main\.tex/i,
      }),
    );
    fireEvent.click(
      await screen.findByRole("button", {
        name: "Compare the compiled PDFs of these versions",
      }),
    );
    expect(
      await screen.findByText("Index: This revision did not compile."),
    ).toBeInTheDocument();
    expect(compileGitRevisionPdf).toHaveBeenCalledWith(
      { projectId: "project-1", rootFile: "main.tex", engine: "pdflatex" },
      { kind: "index" },
    );
    expect(screen.getByText("! Undefined control sequence.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close comparison" }));
    expect(
      screen.queryByText("Index: This revision did not compile."),
    ).not.toBeInTheDocument();
  });

  it("shows the Git diff of a tracked PDF as a PDF comparison", async () => {
    const api = installLatexDoMock({
      gitStatus: {
        isRepo: true,
        branch: "main",
        entries: [
          {
            path: "paper.pdf",
            indexStatus: "unmodified",
            worktreeStatus: "modified",
            staged: false,
            unstaged: true,
            untracked: false,
            conflicted: false,
          },
        ],
      },
    });
    api.getGitEditorDiff.mockResolvedValue({
      ...workingTreeDiffSession,
      id: "paper.pdf:index:working-tree",
      relativePath: "paper.pdf",
      originalContent: "",
      modifiedContent: "",
      language: "plaintext",
      binary: true,
      message: "Binary files differ",
    });
    const readGitRevisionPdf = vi
      .fn()
      .mockRejectedValue(new Error("This PDF is too large to compare."));
    Object.assign(api, { readGitRevisionPdf });

    render(<App />);
    await openProjectFromWelcome();
    fireEvent.click(screen.getByTitle("Source control"));
    fireEvent.click(
      await screen.findByRole("button", {
        name: /open working tree diff for paper\.pdf/i,
      }),
    );
    expect(
      await screen.findByText("This PDF is too large to compare."),
    ).toBeInTheDocument();
    expect(readGitRevisionPdf).toHaveBeenCalledWith("project-1", "paper.pdf", {
      kind: "index",
    });
    expect(screen.queryByText("Binary files differ")).not.toBeInTheDocument();
  });

  it("opens the PDF version picker from the preview toolbar", async () => {
    installLatexDoMock();
    render(<App />);
    await openProjectFromWelcome();
    fireEvent.click(
      await screen.findByRole("button", { name: "Compare PDF versions" }),
    );
    expect(
      await screen.findByRole("dialog", { name: "Compare PDF Versions" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(
      screen.queryByRole("dialog", { name: "Compare PDF Versions" }),
    ).not.toBeInTheDocument();
  });

  it("uses PDF inverse search to open the matching source line", async () => {
    const api = installLatexDoMock({
      // Background proofreading can replace the inverse-search status message.
      proofreadingSettings: { ...defaultProofreadingSettings, enabled: false },
    });
    api.backwardSyncTex.mockResolvedValue({
      file: "main.tex",
      line: 3,
      column: 1,
    });

    render(<App />);
    await openProjectFromWelcome();

    fireEvent.click(screen.getByTitle("Compile"));

    await waitFor(() => {
      expect(api.readPdf).toHaveBeenCalledWith("project-1", "main.pdf");
    });

    fireEvent.click(await screen.findByTestId("mock-pdf-preview"));

    await waitFor(() => {
      expect(api.backwardSyncTex).toHaveBeenCalledWith(
        "project-1",
        "main.pdf",
        2,
        42,
        84,
      );
    });
    openOutputPanel();
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        "Opened main.tex:3 from PDF",
      ),
    );
  });

  it("has no local history view and saves without writing snapshots", async () => {
    const api = installLatexDoMock();

    render(<App />);
    await openProjectFromWelcome();

    expect(
      screen.queryByRole("button", { name: /open history/i }),
    ).not.toBeInTheDocument();
    expect(screen.queryByTitle("History")).not.toBeInTheDocument();

    fireEvent.change(await screen.findByLabelText("mock editor"), {
      target: { value: "Edited paper" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Compile" }));
    });
    expect(api.writeFile).toHaveBeenCalledWith(project.id, "main.tex", "Edited paper");
    expect(
      api.writeFile.mock.calls.some((call) => String(call[1]).includes("history")),
    ).toBe(false);
  });

  it("opens a dedicated notation workspace without a duplicate title", async () => {
    installLatexDoMock();

    render(<App />);
    await openProjectFromWelcome();

    await openTool("Notation");

    expect(screen.queryByText("Notation Manager")).toBeNull();
    expect(screen.getByRole("region", { name: "Notation tools" })).toBeVisible();
  });

  it("project workflow saves dirty content before sharing and rotates the token", async () => {
    const api = installLatexDoMock();
    const copy = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: copy },
    });
    render(<App />);
    await openProjectFromWelcome();
    fireEvent.change(await screen.findByLabelText("mock editor"), {
      target: { value: "Unsaved paper" },
    });
    fireEvent.click(screen.getByRole("button", { name: /share, update/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Share" }));
    await waitFor(() =>
      expect(api.createCollaborationLink).toHaveBeenCalledWith(project.id),
    );
    expect(api.writeFile).toHaveBeenCalledWith(project.id, "main.tex", "Unsaved paper");
    expect(api.writeFile.mock.invocationCallOrder.at(-1)).toBeLessThan(
      api.createCollaborationLink.mock.invocationCallOrder[0],
    );
    await waitFor(() => expect(copy).toHaveBeenCalledWith("share-token"));
    fireEvent.click(screen.getByRole("button", { name: "Regenerate" }));
    await waitFor(() =>
      expect(screen.getByLabelText("Collaboration token")).toHaveValue("new-token"),
    );
    expect(copy).toHaveBeenCalledWith("new-token");
    fireEvent.click(
      within(screen.getByRole("dialog", { name: "Share Project" })).getByRole(
        "button",
        { name: "Close" },
      ),
    );
    expect(
      screen.queryByRole("dialog", { name: "Share Project" }),
    ).not.toBeInTheDocument();
  });
  it("project workflow shares from this computer, admits a newcomer and stops", async () => {
    const api = installLatexDoMock();
    api.hostsProjectsLocally = true;
    const live = {
      enabled: true,
      hosted: true,
      isAdmin: true,
      token: "host-token",
      projectId: project.id,
      apiBaseUrl: "latexdo-host://local",
      inviteCode: "latexdo-invite:abc",
      users: [],
      host: {
        active: true,
        mode: "internet" as const,
        phase: "ready" as const,
        addresses: ["https://calm-green-river.trycloudflare.com"],
      },
    };
    api.createCollaborationLink.mockResolvedValue(live);
    api.updateCollaborationPresence.mockResolvedValue({
      ...live,
      pending: [{ clientId: "late", name: "Eve", requestedAt: 1 }],
    });
    api.setCollaborationApproval.mockResolvedValue({
      ...live,
      requireApproval: true,
      pending: [{ clientId: "late", name: "Eve", requestedAt: 1 }],
    });
    // The owner's app also asks who is waiting; the server gives the same answer.
    api.getCollaborationPermissions.mockResolvedValue({
      permissions: [],
      isAdmin: true,
      currentUserRole: "admin",
      requireApproval: true,
      pending: [{ clientId: "late", name: "Eve", requestedAt: 1 }],
    });
    api.resolveCollaborationRequest.mockResolvedValue({ ...live, pending: [] });
    api.saveSharedProjectToFolder.mockResolvedValue({
      saved: true,
      written: 2,
      folder: project.rootPath,
      project,
    });
    render(<App />);
    await openProjectFromWelcome();

    // Nothing is exposed until the owner chooses how to share.
    fireEvent.click(screen.getByRole("button", { name: /share, update/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Share" }));
    const dialog = await screen.findByRole("dialog", { name: "Share Project" });
    expect(api.createCollaborationLink).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Create link" }));
    await waitFor(() =>
      expect(api.createCollaborationLink).toHaveBeenCalledWith(
        project.id,
        expect.objectContaining({ mode: "internet" }),
      ),
    );
    await waitFor(() =>
      expect(within(dialog).getByRole("button", { name: "Copy link" })).toBeEnabled(),
    );
    expect(api.joinCollaboration).not.toHaveBeenCalled();

    const approval = within(dialog).getByLabelText("Ask me before someone new joins");
    expect(approval).toBeChecked();
    expect(approval).toBeEnabled();
    fireEvent.click(approval);
    await waitFor(() =>
      expect(api.setCollaborationApproval).toHaveBeenCalledWith(project.id, false),
    );
    fireEvent.click(await within(dialog).findByRole("button", { name: "Allow" }));
    await waitFor(() =>
      expect(api.resolveCollaborationRequest).toHaveBeenCalledWith(
        project.id,
        "late",
        true,
      ),
    );

    fireEvent.click(
      within(dialog).getByRole("button", { name: "More sharing options" }),
    );
    fireEvent.click(within(dialog).getByRole("menuitem", { name: /Stop sharing/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Stop sharing" }));
    await waitFor(() => expect(api.stopCollaboration).toHaveBeenCalledWith(project.id));
    await waitFor(() =>
      expect(api.saveSharedProjectToFolder).toHaveBeenCalledWith(project.id, {
        ask: false,
      }),
    );
    await waitFor(() =>
      expect(api.deleteSharedProject).toHaveBeenCalledWith(project.id),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Share Project" }),
      ).not.toBeInTheDocument(),
    );
  });
  it("project workflow waits for the owner's approval and can give up", async () => {
    const api = installLatexDoMock();
    api.hostsProjectsLocally = true;
    api.joinCollaboration.mockResolvedValue({
      pending: true,
      message: "Waiting for the project owner to let you in.",
    });
    render(<App />);
    // Without a project the title bar has no such button; the menu has it.
    act(() => menuCommandListener?.("file.share"));
    fireEvent.change(screen.getByLabelText("Join collaboration token"), {
      target: { value: "latexdo-invite:abc" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Join" }));
    const waiting = await screen.findByText(
      "Waiting for the project owner to let you in.",
      { selector: ".share-waiting span" },
    );
    expect(waiting).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(waiting).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Join" })).toBeEnabled();
  });
  it("project workflow joins from the welcome screen and reports invalid tokens", async () => {
    const api = installLatexDoMock();
    api.joinCollaboration.mockRejectedValueOnce(new Error("Link expired"));
    render(<App />);
    // Without a project the title bar has no such button; the menu has it.
    act(() => menuCommandListener?.("file.share"));
    fireEvent.change(screen.getByLabelText("Join collaboration token"), {
      target: { value: " expired " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Join" }));
    await screen.findByText("Link expired", { selector: ".share-error" });
    fireEvent.change(screen.getByLabelText("Join collaboration token"), {
      target: { value: "good-token" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Join" }));
    await waitFor(() =>
      expect(api.joinCollaboration).toHaveBeenLastCalledWith("good-token"),
    );
    openOutputPanel();
    await screen.findByText("Joined shared project", { selector: ".status-message" });
    expect(
      screen.queryByRole("dialog", { name: "Share Project" }),
    ).not.toBeInTheDocument();
  });
  it("project workflow reports a sharing failure without losing unsaved source", async () => {
    const api = installLatexDoMock();
    api.createCollaborationLink.mockRejectedValue(new Error("Sharing unavailable"));
    render(<App />);
    await openProjectFromWelcome();
    fireEvent.change(await screen.findByLabelText("mock editor"), {
      target: { value: "Retain me" },
    });
    fireEvent.click(screen.getByRole("button", { name: /share, update/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Share" }));
    await screen.findByText("Sharing unavailable", { selector: ".status-message" });
    expect(screen.getByLabelText("mock editor")).toHaveValue("Retain me");
  });
  it.each(["file", "folder"] as const)(
    "project workflow creates a %s inside the selected directory",
    async (type) => {
      const api = installLatexDoMock();
      const folder: ProjectEntry = {
        name: "sections",
        path: "/Users/omar/project/sections",
        relativePath: "sections",
        type: "directory",
        children: [],
      };
      const created: ProjectEntry = {
        name: "new.tex",
        path: "/Users/omar/project/sections/new.tex",
        relativePath: "sections/new.tex",
        type: "file",
      };
      api.listProject.mockResolvedValue([...entries, folder]);
      api.createFile.mockResolvedValue(created.relativePath);
      render(<App />);
      await openProjectFromWelcome();
      fireEvent.click(screen.getByTitle("Actions for sections"));
      fireEvent.click(
        screen.getByRole("button", {
          name: type === "file" ? "New File…" : "New Folder…",
        }),
      );
      fireEvent.change(
        screen.getByLabelText(type === "file" ? "File path" : "Folder path"),
        {
          target: { value: type === "file" ? created.relativePath : "sections/nested" },
        },
      );
      api.listProject.mockResolvedValue([
        ...entries,
        { ...folder, children: [created] },
      ]);
      fireEvent.click(screen.getByRole("button", { name: `Create ${type}` }));
      if (type === "file") {
        await waitFor(() =>
          expect(api.createFile).toHaveBeenCalledWith(project.id, created.relativePath),
        );
        await waitFor(() =>
          expect(api.readFile).toHaveBeenCalledWith(project.id, created.relativePath),
        );
      } else
        await waitFor(() =>
          expect(api.createFolder).toHaveBeenCalledWith(project.id, "sections/nested"),
        );
      await waitFor(() =>
        expect(screen.queryByText(`Create new ${type}`)).not.toBeInTheDocument(),
      );
    },
  );
  it("project workflow exposes native creation errors without closing the form", async () => {
    const api = installLatexDoMock();
    const folder: ProjectEntry = {
      name: "sections",
      path: "/Users/omar/project/sections",
      relativePath: "sections",
      type: "directory",
      children: [],
    };
    api.listProject.mockResolvedValue([...entries, folder]);
    api.createFolder.mockRejectedValue(
      new Error("Error invoking remote method 'project:create-folder': Already exists"),
    );
    render(<App />);
    await openProjectFromWelcome();
    fireEvent.click(screen.getByTitle("Actions for sections"));
    fireEvent.click(screen.getByRole("button", { name: "New Folder…" }));
    fireEvent.click(screen.getByRole("button", { name: "Create folder" }));
    await screen.findByText("Already exists");
    expect(screen.getByLabelText("Folder path")).toHaveValue("sections/chapters");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  });
  it("shows who else is in a shared project and where, instead of Git", async () => {
    const api = installLatexDoMock();
    const shared = {
      enabled: true,
      hosted: true,
      token: "t",
      users: [
        { clientId: "client-bob", name: "Bob", currentFile: "main.tex", lastSeen: 1 },
        {
          clientId: "client-sara",
          name: "Sara",
          currentFile: null,
          lastSeen: 1,
          active: false,
        },
      ],
      host: {
        active: true,
        mode: "internet",
        phase: "ready",
        addresses: ["https://x"],
      },
    };
    api.getCollaborationState.mockResolvedValue(shared);
    api.updateCollaborationPresence.mockResolvedValue(shared);
    render(<App />);
    await openProjectFromWelcome();

    expect(await screen.findByRole("button", { name: "Sharing is on" })).toBeVisible();
    expect(
      await screen.findByRole("button", { name: "Bob, active now, in main.tex" }),
    ).toBeVisible();
    // Sara has LatexDo open but is not using it: a gray dot.
    expect(
      screen.getByRole("button", {
        name: "Sara, away, LatexDo is open but not in use, not in a file",
      }),
    ).toHaveAttribute("data-presence", "away");
    expect(screen.queryByText("No repository")).not.toBeInTheDocument();
  });

  it("changes the mode from the status bar and the toolbar follows", async () => {
    installLatexDoMock();
    render(<App />);
    await openProjectFromWelcome();
    const toolbarButton = (title: string) =>
      document.querySelector<HTMLButtonElement>(`.mode-button-mini[title="${title}"]`)!;
    expect(toolbarButton("Author Mode")).toHaveClass("active");

    fireEvent.click(screen.getByRole("button", { name: "Author mode — change mode" }));
    fireEvent.click(screen.getByRole("menuitemradio", { name: /Rebuttal/ }));
    expect(toolbarButton("Rebuttal Mode")).toHaveClass("active");
    expect(toolbarButton("Author Mode")).not.toHaveClass("active");

    // And the other way round.
    fireEvent.click(toolbarButton("Reviewer Mode"));
    expect(
      screen.getByRole("button", { name: "Reviewer mode — change mode" }),
    ).toBeInTheDocument();
  });

  it("opens the discussion of a shared project from the activity bar", async () => {
    const api = installLatexDoMock() as ReturnType<typeof installLatexDoMock> &
      Record<string, ReturnType<typeof vi.fn>>;
    const shared = {
      enabled: true,
      token: "t",
      users: [{ clientId: "client-bob", name: "Bob", currentFile: null, lastSeen: 1 }],
    };
    api.getCollaborationState.mockResolvedValue(shared);
    api.updateCollaborationPresence.mockResolvedValue(shared);
    const page = {
      version: 1,
      seq: 1,
      hasMore: false,
      messages: [
        {
          id: "msg-hello",
          seq: 1,
          from: "client-bob",
          name: "Bob",
          to: null,
          recipients: ["client-me"],
          body: "Can you check the intro, @Me?",
          mentions: ["client-me"],
          replyTo: null,
          createdAt: Date.now(),
        },
      ],
      receipts: {},
      members: [
        { clientId: "client-me", name: "Me", role: "admin", isCurrent: true },
        { clientId: "client-bob", name: "Bob", role: "editor" },
      ],
    };
    Object.assign(api, {
      hasDiscussion: vi.fn(() => true),
      collaborationClientId: vi.fn(() => "client-me"),
      getDiscussion: vi.fn().mockResolvedValue(page),
      updateDiscussionReceipt: vi.fn().mockResolvedValue({ seq: 1 }),
      sendDiscussionMessage: vi.fn(
        async (_id: string, input: { id: string; body: string }) => ({
          seq: 2,
          message: {
            ...input,
            seq: 2,
            from: "client-me",
            name: "Me",
            to: null,
            recipients: ["client-bob"],
            mentions: [],
            replyTo: null,
            createdAt: Date.now(),
          },
        }),
      ),
    });
    render(<App />);
    await openProjectFromWelcome();

    const button = await screen.findByRole("button", {
      name: "Discussion (1 unread, 1 for you)",
    });
    // A mention also arrives as a notice that opens the conversation.
    expect(await screen.findByText("mentioned you")).toBeVisible();
    fireEvent.click(button);
    expect(
      await screen.findByRole("log", { name: "Messages to everyone" }),
    ).toBeVisible();
    expect(screen.getByText("@Me")).toHaveClass("is-me");
    await waitFor(() =>
      expect(api.updateDiscussionReceipt).toHaveBeenCalledWith(project.id, {
        delivered: 1,
      }),
    );

    const input = screen.getByLabelText("Message to everyone");
    fireEvent.change(input, { target: { value: "On it" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() =>
      expect(api.sendDiscussionMessage).toHaveBeenCalledWith(
        project.id,
        expect.objectContaining({ body: "On it", to: null }),
      ),
    );
    expect(await screen.findByText("On it")).toBeVisible();
  });

  it("project workflow imports dropped files once and preserves their destination", async () => {
    const api = installLatexDoMock({
      // Background proofreading can overwrite the import status on slower runs.
      proofreadingSettings: { ...defaultProofreadingSettings, enabled: false },
    });
    api.getDroppedFilePaths.mockReturnValue(["/tmp/a.tex", "/tmp/a.tex", ""]);
    api.importExternalFiles.mockResolvedValue([
      { relativePath: "a.tex", path: "/Users/omar/project/a.tex", type: "file" },
    ]);
    const view = render(<App />);
    await openProjectFromWelcome();
    fireEvent.drop(view.container.querySelector(".file-tree-drop-surface")!, {
      dataTransfer: { files: [new File(["text"], "a.tex")], types: ["Files"] },
    });
    await waitFor(() =>
      expect(api.importExternalFiles).toHaveBeenCalledWith(project.id, "", [
        "/tmp/a.tex",
      ]),
    );
    await screen.findByText("Imported a.tex", { selector: ".status-message" });
  });
  it("project workflow reports compilation failures and saves modified text", async () => {
    const api = installLatexDoMock({
      // Background proofreading can overwrite the compile status on slower runs.
      proofreadingSettings: { ...defaultProofreadingSettings, enabled: false },
    });
    render(<App />);
    await openProjectFromWelcome();
    fireEvent.change(await screen.findByLabelText("mock editor"), {
      target: { value: "new source" },
    });
    api.compile.mockResolvedValue({
      ok: false,
      durationMs: 5,
      output: "compiler log",
      diagnostics: [],
      error: "Compile failed deliberately",
    });
    // Flush the save and compile promises before checking the resulting status.
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Compile" }));
    });
    expect(
      screen.getByText("Compile failed deliberately", {
        selector: ".status-message",
      }),
    ).toBeInTheDocument();
    expect(api.compile).toHaveBeenCalledTimes(1);
    expect(api.writeFile).toHaveBeenCalledWith(project.id, "main.tex", "new source");
    expect(screen.getByText("compiler log")).toBeInTheDocument();
    api.compile.mockRejectedValue(new Error("Compiler crashed"));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Compile" }));
    });
    expect(api.compile).toHaveBeenCalledTimes(2);
    expect(
      screen.getByText("Compiler crashed", {
        selector: ".status-message",
      }),
    ).toBeInTheDocument();
  });
  it("project workflow cancels compilation and ignores its late result", async () => {
    const api = installLatexDoMock();
    render(<App />);
    await openProjectFromWelcome();
    let finish!: (value: unknown) => void;
    api.compile.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Compile" }));
    const cancelButton = await screen.findByRole("button", { name: "Cancel compile" });
    expect(cancelButton.closest("footer")).toBeNull();
    expect(
      within(
        screen.getByRole("contentinfo", { name: "Project diagnostics" }),
      ).queryByRole("progressbar"),
    ).not.toBeInTheDocument();
    fireEvent.click(cancelButton);
    await waitFor(() => expect(api.cancelCompile).toHaveBeenCalledWith(project.id));
    await act(async () =>
      finish({
        ok: false,
        durationMs: 1,
        output: "",
        diagnostics: [],
        error: "Late failure",
      }),
    );
    expect(
      screen.queryByText("Late failure", { selector: ".status-message" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Cancel compile" }),
    ).not.toBeInTheDocument();
  });

  it("project workflow stages, unstages and commits source-control changes", async () => {
    storeCompleteAiConfig();
    const api = installLatexDoMock({
      // Background proofreading also writes to the shared status message.
      proofreadingSettings: { ...defaultProofreadingSettings, enabled: false },
      gitStatus: {
        isRepo: true,
        branch: "main",
        entries: [
          {
            path: "main.tex",
            indexStatus: "modified",
            worktreeStatus: "modified",
            staged: true,
            unstaged: true,
            untracked: false,
            conflicted: false,
          },
        ],
      },
    });
    render(<App />);
    await openProjectFromWelcome();
    fireEvent.click(screen.getByTitle("Source control"));
    const stageButton = await screen.findByRole("button", { name: "Stage main.tex" });
    // Flush each mocked Git operation and its refresh before the next action.
    await act(async () => {
      fireEvent.click(stageButton);
    });
    expect(document.querySelector(".status-message")).toHaveTextContent(
      "Staged main.tex",
    );
    expect(api.stageGitFile).toHaveBeenCalledWith(project.id, "main.tex");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Unstage main.tex" }));
    });
    expect(document.querySelector(".status-message")).toHaveTextContent(
      "Unstaged main.tex",
    );
    expect(api.unstageGitFile).toHaveBeenCalledWith(project.id, "main.tex");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Stage all changes" }));
    });
    expect(api.stageAllGit).toHaveBeenCalledWith(project.id);
    expect(document.querySelector(".status-message")).toHaveTextContent(
      "Staged all changes",
    );
    expect(screen.getByRole("button", { name: "Stage all changes" })).toBeEnabled();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Unstage all changes" }));
    });
    expect(api.unstageAllGit).toHaveBeenCalledWith(project.id);
    expect(document.querySelector(".status-message")).toHaveTextContent(
      "Unstaged all changes",
    );
    fireEvent.change(screen.getByRole("textbox", { name: "Commit message" }), {
      target: { value: "Save research" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Commit" }));
    });
    expect(document.querySelector(".status-message")).toHaveTextContent(
      "Created commit",
    );
    expect(api.commitGit).toHaveBeenCalledWith(project.id, "Save research");
    expect(screen.getByRole("textbox", { name: "Commit message" })).toHaveValue("");
    api.commitGit.mockRejectedValueOnce(new Error("Commit rejected"));
    fireEvent.change(screen.getByRole("textbox", { name: "Commit message" }), {
      target: { value: "Retry research" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Commit" }));
    });
    expect(document.querySelector(".status-message")).toHaveTextContent(
      "Commit rejected",
    );
    expect(screen.getByRole("textbox", { name: "Commit message" })).toHaveValue(
      "Retry research",
    );
  });
  it("project workflow closes an obsolete diff when its file is staged", async () => {
    const api = installLatexDoMock({
      gitStatus: {
        isRepo: true,
        branch: "main",
        entries: [
          {
            path: "main.tex",
            indexStatus: "unmodified",
            worktreeStatus: "modified",
            staged: false,
            unstaged: true,
            untracked: false,
            conflicted: false,
          },
        ],
      },
    });
    render(<App />);
    await openProjectFromWelcome();
    fireEvent.click(screen.getByTitle("Source control"));
    fireEvent.click(
      await screen.findByRole("button", {
        name: "Open working tree diff for main.tex",
      }),
    );
    await screen.findByTestId("mock-diff-editor");
    fireEvent.click(screen.getByRole("button", { name: "Stage main.tex" }));
    await waitFor(() =>
      expect(screen.queryByTestId("mock-diff-editor")).not.toBeInTheDocument(),
    );
    expect(api.stageGitFile).toHaveBeenCalledWith(project.id, "main.tex");
  });
  it("project workflow reveals a Git file and opens its source from the context menu", async () => {
    const api = installLatexDoMock({
      gitStatus: {
        isRepo: true,
        branch: "main",
        entries: [
          {
            path: "main.tex",
            indexStatus: "unmodified",
            worktreeStatus: "modified",
            staged: false,
            unstaged: true,
            untracked: false,
            conflicted: false,
          },
        ],
      },
    });
    render(<App />);
    await openProjectFromWelcome();
    fireEvent.click(screen.getByTitle("Source control"));
    const entry = await screen.findByRole("button", {
      name: "Open working tree diff for main.tex",
    });
    fireEvent.contextMenu(entry, { clientX: 100, clientY: 100 });
    fireEvent.click(screen.getByRole("menuitem", { name: "Reveal in File Manager" }));
    await waitFor(() =>
      expect(api.revealGitFile).toHaveBeenCalledWith(project.id, "main.tex"),
    );
    fireEvent.contextMenu(entry);
    fireEvent.click(screen.getByRole("menuitem", { name: "File History" }));
    await waitFor(() =>
      expect(api.getGitHistory).toHaveBeenCalledWith(project.id, "main.tex"),
    );
    fireEvent.doubleClick(entry);
    expect(await screen.findByLabelText("mock editor")).toBeVisible();
  });

  async function mountEditorIntegration(content: string) {
    editorLifecycle.beforeMount = null;
    editorLifecycle.onMount = null;
    const api = installLatexDoMock({
      // Editor feedback must not race with background proofreading messages.
      proofreadingSettings: { ...defaultProofreadingSettings, enabled: false },
    });
    api.listProject.mockResolvedValue([
      ...entries,
      {
        name: "refs.bib",
        path: "/Users/omar/project/refs.bib",
        relativePath: "refs.bib",
        type: "file",
      },
    ]);
    api.readFile.mockImplementation(async (_id: string, file: string) =>
      file.endsWith(".bib")
        ? "@article{ada2026,title={Computing},author={Ada Lovelace},year={2026}}"
        : content,
    );
    render(<App />);
    await openProjectFromWelcome();
    await screen.findByLabelText("mock editor");
    await waitFor(() =>
      expect(editorLifecycle.beforeMount).toEqual(expect.any(Function)),
    );
    const harness = createEditorHarness(
      content,
      "/Users/omar/project/main.tex",
      (text) => editorChangeHandlers.get("/Users/omar/project/main.tex")?.(text),
    );
    Reflect.deleteProperty(globalThis, "__latexdoMonacoProviderGeneration");
    await act(async () => {
      editorLifecycle.beforeMount!(harness.instance);
      editorLifecycle.onMount!(harness.editor);
    });
    return { api, ...harness };
  }
  // Each setting is changed with its own control and must change the app. The
  // titles are checked by everySetting.test.tsx: keep "setting <key>:".
  async function openSettingsPage(page: string) {
    if (!screen.queryByRole("dialog", { name: /settings/i }))
      openFromPicture(/^Settings/);
    const dialog = await screen.findByRole("dialog", { name: /settings/i });
    fireEvent.click(within(dialog).getByRole("button", { name: page }));
    return dialog;
  }
  function settingControl<T extends HTMLElement = HTMLInputElement>(
    label: string,
    selector = "input",
  ): T {
    const row = [...document.querySelectorAll(".settings-row")].find(
      (item) => item.querySelector("strong")?.textContent === label,
    );
    const control = row?.querySelector<T>(selector);
    if (!control) throw new Error(`No "${label}" in Settings`);
    return control;
  }
  async function flipSetting(page: string, label: string) {
    await openSettingsPage(page);
    await act(async () => void fireEvent.click(settingControl(label)));
  }
  const mainTex = "/Users/omar/project/main.tex";
  const editorOptions = () => editorOptionsByPath.get(mainTex) as any;
  const compileButton = () => screen.getByRole("button", { name: "Compile" });

  it.each([
    [
      "setting wordWrap: wraps long lines",
      "Word wrap",
      () => editorOptions().wordWrap === "on",
      true,
    ],
    [
      "setting minimap: shows the overview",
      "Minimap",
      () => editorOptions().minimap.enabled,
      true,
    ],
  ] as const)("%s", async (_title, label, works, startsOn) => {
    installLatexDoMock();
    render(<App />);
    await openProjectFromWelcome();
    await waitFor(() => expect(editorOptions()).toBeDefined());
    expect(works()).toBe(startsOn);
    await flipSetting("General", label);
    expect(works()).toBe(!startsOn);
    await flipSetting("General", label);
    expect(works()).toBe(startsOn);
  });

  it.each([
    [
      "setting easyReading: spaces out the text",
      "Easier reading",
      () =>
        editorOptions().letterSpacing > 0 &&
        document.documentElement.hasAttribute("data-easy-reading"),
      false,
    ],
    [
      "setting highContrast: strengthens the colors",
      "Strong contrast",
      () => document.documentElement.hasAttribute("data-high-contrast"),
      false,
    ],
    [
      "setting reduceMotion: stops the movement",
      "Less motion",
      () =>
        !editorOptions().smoothScrolling &&
        document.documentElement.hasAttribute("data-reduce-motion"),
      false,
    ],
    [
      "setting screenReader: opens the editor to screen readers",
      "I use a screen reader",
      () => editorOptions().accessibilitySupport === "on",
      false,
    ],
    [
      "setting readPapersAloud: opens the listening bar",
      "Read my paper aloud",
      () =>
        screen
          .getByRole("button", { name: "Listen to paper", hidden: true })
          .getAttribute("aria-pressed") === "true",
      false,
    ],
    [
      "setting largeControls: makes buttons bigger",
      "Bigger buttons",
      () => document.documentElement.hasAttribute("data-large-controls"),
      false,
    ],
    [
      "setting clearFocus: outlines where the keyboard is",
      "Show where the keyboard is",
      () => document.documentElement.hasAttribute("data-clear-focus"),
      false,
    ],
    [
      "setting speakToWrite: has a large microphone for the paper",
      "Speak instead of typing",
      () => document.documentElement.hasAttribute("data-speak-to-write"),
      false,
    ],
    [
      "setting largePointer: makes the pointer bigger",
      "Bigger pointer",
      () => document.documentElement.hasAttribute("data-large-pointer"),
      false,
    ],
  ] as const)("%s", async (_title, label, works, startsOn) => {
    installLatexDoMock();
    render(<App />);
    await openProjectFromWelcome();
    await waitFor(() => expect(editorOptions()).toBeDefined());
    expect(works()).toBe(startsOn);
    await flipSetting("Accessibility", label);
    expect(works()).toBe(!startsOn);
    await flipSetting("Accessibility", label);
    expect(works()).toBe(startsOn);
  });

  it("setting largeText: makes the whole window bigger, once per change", async () => {
    const setTextScale = vi.fn();
    Object.assign(installLatexDoMock(), { setTextScale });
    render(<App />);
    await openProjectFromWelcome();
    expect(setTextScale).not.toHaveBeenCalled();
    await flipSetting("Accessibility", "Larger text");
    expect(setTextScale.mock.calls).toEqual([[1.25]]);
    await flipSetting("Accessibility", "Larger text");
    expect(setTextScale.mock.calls).toEqual([[1.25], [1]]);
  });

  it("setting intelligentCompletion: shows grey text, as word completion does", async () => {
    installLatexDoMock();
    render(<App />);
    await openProjectFromWelcome();
    await waitFor(() => expect(editorOptions()).toBeDefined());
    const shows = () => editorOptions().inlineSuggest.enabled;
    expect(shows()).toBe(true);
    await flipSetting("General", "Word completion");
    expect(shows()).toBe(false);
    await flipSetting("General", "Intelligent completion");
    expect(shows()).toBe(true);
    await flipSetting("General", "Intelligent completion");
    expect(shows()).toBe(false);
  });

  it("setting editorFontSize: resizes the text and its lines", async () => {
    installLatexDoMock();
    render(<App />);
    await openProjectFromWelcome();
    await waitFor(() => expect(editorOptions()).toBeDefined());
    expect(editorOptions()).toMatchObject({ fontSize: 13.5, lineHeight: 22 });
    await openSettingsPage("General");
    fireEvent.change(settingControl("Editor font size"), { target: { value: "20" } });
    expect(editorOptions()).toMatchObject({ fontSize: 20, lineHeight: 33 });
  });

  it("setting livePreview: compiles after typing, only when on", async () => {
    const api = installLatexDoMock();
    render(<App />);
    await openProjectFromWelcome();
    const type = async (text: string) => {
      await act(async () => editorChangeHandlers.get(mainTex)!(text));
      await act(() => new Promise((resolve) => setTimeout(resolve, 250)));
    };
    await type("one");
    expect(api.compile).not.toHaveBeenCalled();
    await flipSetting("General", "Live preview");
    await type("two");
    await waitFor(() => expect(api.compile).toHaveBeenCalled());
    await flipSetting("General", "Live preview");
    api.compile.mockClear();
    await type("three");
    expect(api.compile).not.toHaveBeenCalled();
  });

  it("setting pdfStamp: stamps the PDF, and at once the one that is open", async () => {
    const api = installLatexDoMock();
    render(<App />);
    await openProjectFromWelcome();
    await flipSetting("General", "Stamp my PDF");
    expect(api.compile).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Close settings" }));
    fireEvent.click(compileButton());
    await waitFor(() =>
      expect(api.compile).toHaveBeenLastCalledWith(
        expect.objectContaining({ stamp: true }),
      ),
    );
    await waitFor(() => expect(compileButton()).toBeEnabled());
    api.compile.mockClear();
    await flipSetting("General", "Stamp my PDF");
    await waitFor(() => expect(api.compile).toHaveBeenCalledOnce());
    expect(api.compile.mock.lastCall![0]).not.toHaveProperty("stamp");
  });

  it("keeps the account and the settings in one place, wherever someone is", async () => {
    installLatexDoMock();
    render(<App />);
    await openProjectFromWelcome();
    const places = ["Write", "Library", "Review"].map((name) => {
      fireEvent.click(screen.getByRole("button", { name }));
      const [settings, ...others] = document.querySelectorAll(
        '[aria-label="Account and settings"]',
      );
      expect(others).toEqual([]);
      // Last in the title bar, which is the same for all of them.
      const corner = document.querySelector(".titlebar")!.lastElementChild!;
      expect(corner.contains(settings!)).toBe(true);
      return [...corner.querySelectorAll("button")].map((button) =>
        button.getAttribute("aria-label"),
      );
    });
    expect(places).toEqual(Array(3).fill(["Account and settings"]));
    // Everything else about the window is as it was.
    fireEvent.click(screen.getByRole("button", { name: "Write" }));
  });

  it("setting defaultEngine: compiles with the chosen program", async () => {
    const api = installLatexDoMock();
    render(<App />);
    await openProjectFromWelcome();
    for (const engine of ["xelatex", "lualatex", "pdflatex"]) {
      await openSettingsPage("General");
      fireEvent.change(settingControl("Default compiler", "select"), {
        target: { value: engine },
      });
      fireEvent.click(screen.getByRole("button", { name: "Close settings" }));
      api.compile.mockClear();
      await act(async () => void fireEvent.click(compileButton()));
      await waitFor(() => expect(api.compile).toHaveBeenCalled());
      expect(JSON.stringify(api.compile.mock.lastCall)).toContain(engine);
    }
  });

  it.each([
    "setting colorTheme: recolors the app",
    "setting appearanceMode: switches between light and dark",
  ])("%s", async () => {
    installLatexDoMock();
    render(<App />);
    await openSettingsPage("General");
    const shell = document.querySelector<HTMLElement>("[data-theme]")!;
    for (const [look, theme, appearance] of [
      ["Black", "graphite", "dark"],
      ["Glass Light", "glass", "light"],
      ["Glass Dark", "glass", "dark"],
      ["White", "graphite", "light"],
    ]) {
      fireEvent.click(screen.getByRole("radio", { name: look }));
      expect(shell.dataset).toMatchObject({ theme, appearance });
    }
  });

  it.each([
    "setting customColors: keeps three colors of one's own",
    "setting colorSlot: recolors the app with one of them",
    "setting colorIcon: recolors the logo too",
  ])("%s", async () => {
    installLatexDoMock();
    render(<App />);
    await openSettingsPage("General");
    const shell = document.querySelector<HTMLElement>("[data-theme]")!;
    const fill = () => shell.style.getPropertyValue("--accent-fill");
    const logo = () => document.querySelector<HTMLImageElement>("img.app-mark")!.src;
    const blueLogo = logo();
    expect(fill()).toBe("");

    fireEvent.click(screen.getByRole("radio", { name: "Create my color 1" }));
    const green = fill();
    expect(green).toMatch(/^#/);
    const greenLogo = logo();
    expect(greenLogo).not.toBe(blueLogo);

    fireEvent.click(screen.getByRole("radio", { name: "Create my color 2" }));
    fireEvent.change(screen.getByLabelText("Code"), { target: { value: "#AA0033" } });
    expect(fill()).toBe("#aa0033");
    fireEvent.click(screen.getByLabelText("Tint the app icon"));
    expect(logo()).toBe(blueLogo);
    fireEvent.click(screen.getByLabelText("Tint the app icon"));

    fireEvent.click(screen.getByRole("radio", { name: "My color 1" }));
    expect(fill()).toBe(green);
    expect(logo()).toBe(greenLogo);
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(fill()).toBe("");
    expect(logo()).toBe(blueLogo);
    expect(screen.getByRole("radio", { name: "Create my color 1" })).toBeVisible();
    expect(screen.getByRole("radio", { name: "My color 2" })).toBeVisible();
  });

  it("setting pdfReadingTheme: recolors PDF pages", async () => {
    installLatexDoMock();
    render(<App />);
    await openSettingsPage("General");
    const themes = screen.getByRole("radiogroup", { name: "PDF reading theme" });
    const seen = within(themes)
      .getAllByRole("radio")
      .map((choice) => {
        fireEvent.click(choice);
        return document.querySelector<HTMLElement>("[data-pdf-theme]")!.dataset
          .pdfTheme;
      });
    expect(seen).toEqual(["original", "sepia", "dark", "midnight", "system"]);
  });

  it.each([
    [
      "setting projectTreeMaxDepth: limits the tree's depth",
      /^Folder depth/,
      "maxDepth",
      4,
    ],
    [
      "setting projectTreeMaxEntries: limits the tree's size",
      /^File limit/,
      "maxEntries",
      1000,
    ],
    [
      "setting projectTreeIgnoredNames: leaves files out of the tree",
      "Hide a name in the project tree",
      "ignoredNames",
      "drafts",
    ],
  ] as const)("%s", async (_title, label, option, value) => {
    const api = installLatexDoMock();
    render(<App />);
    await openProjectFromWelcome();
    await openSettingsPage("General");
    api.listProject.mockClear();
    await act(async () => {
      const field = screen.getByLabelText(label);
      fireEvent.change(field, { target: { value: String(value) } });
      fireEvent.blur(field);
    });
    await waitFor(() =>
      expect(api.listProject).toHaveBeenLastCalledWith(
        project.id,
        expect.objectContaining({
          [option]:
            typeof value === "string" ? expect.arrayContaining(["dist", value]) : value,
        }),
      ),
    );
  });

  it("setting tikzConverterEnabled: shows its button", async () => {
    installLatexDoMock();
    window.localStorage.setItem(
      installedExtensionsStorageKey,
      JSON.stringify(["latexdo.figure-to-tikz"]),
    );
    render(<App />);
    await openProjectFromWelcome();
    fireEvent.click(screen.getByRole("button", { name: "Tools" }));
    const button = () => toolButton("Figure to TikZ");
    expect(button()).toBeInTheDocument();
    await flipSetting("TikZ Converter", "Enable TikZ converter");
    expect(button()).toBeNull();
    await flipSetting("TikZ Converter", "Enable TikZ converter");
    expect(button()).toBeInTheDocument();
  });

  it("shows the Notation Manager button only while it is enabled", async () => {
    installLatexDoMock();
    render(<App />);
    await openProjectFromWelcome();
    fireEvent.click(screen.getByRole("button", { name: "Tools" }));
    const button = () => toolButton("Notation");
    expect(button()).toBeInTheDocument();
    await flipSetting("Notation", "Enable notation manager");
    expect(button()).toBeNull();
    await flipSetting("Notation", "Enable notation manager");
    expect(button()).toBeInTheDocument();
  });

  it.each([true, false])(
    "setting tableGeneratorEnabled: shows its button (%s)",
    async (tableGeneratorEnabled) => {
      installLatexDoMock();
      storeAcceptedSettings({ tableGeneratorEnabled });
      render(<App />);
      await openProjectFromWelcome();
      fireEvent.click(screen.getByRole("button", { name: "Tools" }));
      expect(Boolean(toolButton("Tables"))).toBe(tableGeneratorEnabled);
    },
  );

  it("setting wordCompletion: suggests words", async () => {
    const h = await mountEditorIntegration("The gardener waters. The garde");
    const suggested = async () => {
      const position = { lineNumber: 1, column: h.model.getValue().length + 1 };
      const lists = await Promise.all(
        h.providers
          .get("latex:CompletionItem")!
          .map((provider) =>
            provider.provideCompletionItems(
              h.model,
              position,
              { triggerKind: 0 },
              { isCancellationRequested: false },
            ),
          ),
      );
      return lists
        .flatMap((list: any) => list?.suggestions ?? [])
        .some((item: any) => (item.label.label ?? item.label) === "gardener");
    };
    expect(await suggested()).toBe(true);
    await flipSetting("General", "Word completion");
    expect(await suggested()).toBe(false);
    await flipSetting("General", "Word completion");
    expect(await suggested()).toBe(true);
  });

  it("setting showRawLatex: fades commands when off", async () => {
    const h = await mountEditorIntegration("Text \\section{Title}");
    const faded = () =>
      (h.editor.deltaDecorations.mock.calls as any[][]).some((call) =>
        call[1].some(
          (item: any) => item.options.inlineClassName === "latex-command-hidden",
        ),
      );
    expect(faded()).toBe(false);
    await flipSetting("General", "Show raw LaTeX source");
    expect(faded()).toBe(true);
    h.editor.deltaDecorations.mockClear();
    await flipSetting("General", "Show raw LaTeX source");
    // Turned back on: the fading is taken away and not drawn again.
    expect(h.editor.deltaDecorations).toHaveBeenCalled();
    expect(faded()).toBe(false);
  });

  it("setting inlineBlame: names who changed the line", async () => {
    const h = await mountEditorIntegration("One line");
    const drawn = () => JSON.stringify(h.editor.deltaDecorations.mock.calls);
    h.api.getGitBlame.mockResolvedValue([
      {
        line: 1,
        hash: "a".repeat(40),
        shortHash: "aaaaaaa",
        author: "Ada Example",
        authorTime: "2026-07-11T12:00:00.000Z",
        summary: "Start",
      },
    ]);
    const changed = h.api.onGitChanged.mock.calls as unknown as [
      (event: { projectId: string; reason: string }) => void,
    ][];
    await act(async () => {
      for (const [listener] of changed)
        listener({ projectId: project.id, reason: "repository" });
    });
    await waitFor(() => expect(drawn()).toContain("Ada Example"));
    h.editor.deltaDecorations.mockClear();
    await flipSetting("General", "Inline Git blame");
    expect(h.editor.deltaDecorations).toHaveBeenCalled();
    expect(drawn()).not.toContain("Ada Example");
    await flipSetting("General", "Inline Git blame");
    expect(drawn()).toContain("Ada Example");
  });

  it("setting featureTips: offers a tip at a quiet moment, only when on", async () => {
    installLatexDoMock();
    storeCompleteAiConfig();
    saveTipsState({
      firstSeenAt: Date.now() - 30 * 24 * 60 * 60 * 1000,
      activeMs: tipPacing.minActiveMs,
      lastTipAt: null,
      tips: {},
    });
    const focus = vi.spyOn(document, "hasFocus").mockReturnValue(true);
    // Only the tips tick once a minute: run those ticks by hand.
    const ticks = new Set<() => void>();
    const start = window.setInterval.bind(window);
    const timers = vi.spyOn(window, "setInterval").mockImplementation(((
      callback: () => void,
      delay?: number,
      ...rest: unknown[]
    ) => {
      const id = start(callback, delay, ...rest);
      if (delay === tipTickMs) ticks.add(callback);
      return id;
    }) as typeof window.setInterval);
    const minute = () => act(async () => [...ticks].forEach((tick) => tick()));
    const closeSettings = () =>
      fireEvent.click(screen.getByRole("button", { name: "Close settings" }));
    try {
      render(<App />);
      await flipSetting("General", "Feature tips");
      closeSettings();
      // Turning it off stops the timer; ticks of the old one do not count.
      ticks.clear();
      await minute();
      expect(screen.queryByText("Did you know?")).toBeNull();

      await flipSetting("General", "Feature tips");
      closeSettings();
      expect(ticks.size).toBeGreaterThan(0);
      await minute();
      expect(screen.getByText("Did you know?")).toBeVisible();

      await flipSetting("General", "Feature tips");
      expect(screen.queryByText("Did you know?")).toBeNull();
    } finally {
      timers.mockRestore();
      focus.mockRestore();
    }
  });

  it.each([
    ["Chat history", "chatHistory"],
    ["Current editor", "currentEditor"],
    ["Project files", "projectFiles"],
    ["Bibliography and citations", "bibliography"],
    ["Researcher profile", "researcherProfile"],
    ["Online research", "onlineResearch"],
  ] as const)("saves the AI access switch %s", async (label, key) => {
    installLatexDoMock();
    storeCompleteAiConfig();
    render(<App />);
    const saved = () => JSON.parse(localStorage.getItem(aiConfigStorageKey)!).access;
    await flipSetting("AI Assistant", label);
    await waitFor(() =>
      expect(saved()).toEqual({ ...defaultAiConfig.access, [key]: false }),
    );
    await flipSetting("AI Assistant", label);
    await waitFor(() => expect(saved()).toEqual(defaultAiConfig.access));
  });

  it("saves whether the assistant asks before it edits", async () => {
    installLatexDoMock();
    storeCompleteAiConfig();
    render(<App />);
    const saved = () =>
      JSON.parse(localStorage.getItem(aiConfigStorageKey)!).autoApproveEdits;
    const label = "Ask before the assistant edits files";
    await openSettingsPage("AI Assistant");
    expect(settingControl(label).checked).toBe(true);
    await flipSetting("AI Assistant", label);
    await waitFor(() => expect(saved()).toBe(true));
    await flipSetting("AI Assistant", label);
    await waitFor(() => expect(saved()).toBe(false));
  });

  it("applies every spelling and grammar setting", async () => {
    const api = installLatexDoMock();
    render(<App />);
    await openSettingsPage("Language");
    await waitFor(() =>
      expect(settingControl("Check spelling while typing")).toBeEnabled(),
    );
    const spelling = () => api.updateSpellCheckerSettings.mock.lastCall![0];
    for (const enabled of [false, true]) {
      await flipSetting("Language", "Check spelling while typing");
      expect(spelling().enabled).toBe(enabled);
    }
    await act(async () => void fireEvent.click(screen.getByLabelText("en-GB")));
    expect(spelling().languages).toEqual(["en-US", "en-GB"]);
    const word = screen.getByLabelText("Add a custom word");
    fireEvent.change(word, { target: { value: "qubit" } });
    await act(async () => void fireEvent.submit(word.closest("form")!));
    expect(spelling().customWords).toEqual(["qubit"]);
    await act(
      async () =>
        void fireEvent.click(
          screen.getByRole("button", { name: 'Remove "qubit" from the dictionary' }),
        ),
    );
    expect(spelling().customWords).toEqual([]);

    const grammar = () => api.updateProofreadingSettings.mock.lastCall![0];
    for (const enabled of [false, true]) {
      await flipSetting("Language", "Grammar and style checking");
      expect(grammar().enabled).toBe(enabled);
    }
    // Each is kept at once: a menu and a switch when chosen, a field when left.
    const leave = async (field: HTMLElement, value: string) => {
      fireEvent.change(field, { target: { value } });
      await act(async () => void fireEvent.blur(field));
    };
    await leave(
      screen.getByPlaceholderText("https://api.languagetool.org/v2/check"),
      "http://127.0.0.1:8010/v2/check",
    );
    expect(grammar().serverUrl).toBe("http://127.0.0.1:8010/v2/check");
    await act(
      async () =>
        void fireEvent.change(settingControl("Language", "select"), {
          target: { value: "de" },
        }),
    );
    expect(grammar().language).toBe("de");
    await leave(screen.getByPlaceholderText("For example fr"), "fr");
    await act(async () => void fireEvent.click(screen.getByLabelText(/Stricter/)));
    expect(grammar()).toEqual({
      enabled: true,
      serverUrl: "http://127.0.0.1:8010/v2/check",
      language: "de",
      motherTongue: "fr",
      picky: true,
    });
  });

  it("shows no grammar marks from a check that ends after it is turned off", async () => {
    const api = installLatexDoMock();
    render(<App />);
    await openProjectFromWelcome();
    let answer!: (result: unknown) => void;
    api.proofreadDocument.mockImplementation(
      () => new Promise((resolve) => (answer = resolve)) as never,
    );
    await act(async () => editorChangeHandlers.get(mainTex)!("This are wrong."));
    await waitFor(() => expect(answer).toBeDefined(), { timeout: 3000 });
    await flipSetting("Language", "Grammar and style checking");
    await act(async () =>
      answer({ diagnostics: [], output: "1 late suggestion", error: "" }),
    );
    expect(screen.queryByText("1 late suggestion")).toBeNull();
    expect(screen.queryByRole("button", { name: "Check now" })).toBeNull();
  });

  it("sends no text to the grammar service while it is off", async () => {
    const api = installLatexDoMock({
      proofreadingSettings: { ...defaultProofreadingSettings, enabled: false },
    });
    render(<App />);
    await openProjectFromWelcome();
    await act(async () => editorChangeHandlers.get(mainTex)!("Some new text here."));
    await act(() => new Promise((resolve) => setTimeout(resolve, 2500)));
    expect(api.proofreadDocument).not.toHaveBeenCalled();
  });

  it("resets every page's settings but not the AI's", async () => {
    installLatexDoMock();
    storeAcceptedSettings({ wordWrap: false, checkMargins: false, maxPages: 20 });
    storeCompleteAiConfig({ autoApproveEdits: true });
    render(<App />);
    await openSettingsPage("General");
    fireEvent.click(screen.getByRole("button", { name: "Reset defaults" }));
    expect(vi.mocked(window.confirm).mock.lastCall![0]).toContain("stay as they are");
    await waitFor(() =>
      expect(JSON.parse(localStorage.getItem(settingsStorageKey)!)).toEqual(
        acceptedSettings(),
      ),
    );
    expect(JSON.parse(localStorage.getItem(aiConfigStorageKey)!)).toMatchObject({
      autoApproveEdits: true,
    });
  });

  // A control that is added or removed must be tested or missed on purpose.
  it("has exactly these controls in Settings", async () => {
    installLatexDoMock();
    storeCompleteAiConfig();
    render(<App />);
    const dialog = await openSettingsPage("General");
    const pages = [
      ...dialog.querySelectorAll(".settings-nav-item > .settings-page-icon + span"),
    ].map((item) => item.textContent!.trim());
    const controls: Record<string, string[]> = {};
    for (const page of pages) {
      await openSettingsPage(page);
      controls[page] = [
        ...new Set(
          [...dialog.querySelectorAll(".settings-row strong")].map(
            (item) => item.textContent!,
          ),
        ),
      ];
    }
    expect(controls).toMatchInlineSnapshot(`
      {
        "AI Assistant": [
          "Chat history",
          "Current editor",
          "Project files",
          "Bibliography and citations",
          "Researcher profile",
          "Online research",
          "Intelligent completion",
          "Clean up what I say",
          "Address",
          "Model name",
          "Find it for me",
          "Ask before the assistant edits files",
        ],
        "About": [
          "LatexDo updates",
          "Sharing status",
        ],
        "Accessibility": [
          "Larger text",
          "Strong contrast",
          "Bigger pointer",
          "I use a screen reader",
          "Bigger buttons",
          "Show where the keyboard is",
          "Speak instead of typing",
          "Read my paper aloud",
          "Easier reading",
          "Less motion",
        ],
        "Acronym Manager": [
          "Enable acronym manager",
          "Undefined acronyms",
          "Duplicate definitions",
          "Unused acronyms",
          "Conflicting definitions",
        ],
        "Citation Assistant": [
          "Enable citation assistant",
          "Detect missing citations",
          "Detect unused entries",
          "Detect duplicate references",
          "Detect broken links",
          "No recent citations",
        ],
        "Conference Checker": [
          "Enable conference checker",
          "Select template",
          "Margins",
          "Font size",
          "Abstract length",
          "Missing keywords",
          "Figure references",
          "Table references",
          "Bibliography style",
          "Author information",
          "Anonymous review",
          "Figure formats",
          "Compiler selection",
        ],
        "Error Doctor": [
          "Enable Error Doctor",
          "Explain errors",
          "Suggest fixes",
          "One-click fixes",
        ],
        "Extensions": [],
        "General": [
          "Theme",
          "Black",
          "White",
          "Glass Dark",
          "Glass Light",
          "Wallpaper",
          "PDF reading theme",
          "Workspace layout",
          "LatexDo Lite",
          "Default compiler",
          "Live preview",
          "Stamp my PDF",
          "Editor font size",
          "Word wrap",
          "Word completion",
          "Intelligent completion",
          "Feature tips",
          "Minimap",
          "Inline Git blame",
          "Show raw LaTeX source",
          "Hidden items",
          "Folder depth",
          "File limit",
        ],
        "Language": [
          "Check spelling while typing",
          "Spell checker languages",
          "Custom words",
          "Grammar and style checking",
          "Language",
          "Mother tongue",
          "Stricter suggestions",
          "Proofreading service",
          "Check the open file",
        ],
        "News": [
          "New papers for me",
          "My interests",
          "Learned from you",
          "Citations of my papers",
        ],
        "Notation": [
          "Enable notation manager",
          "Detect notation conflicts",
          "Detect undefined notation",
        ],
        "PDF Compliance": [
          "Enable PDF compliance checks",
          "Check page count",
          "Maximum pages",
          "Check unreferenced figures",
          "Check uncited citations",
          "Check sections with no citations",
          "Check for Type 3 fonts",
          "Check abstract word count",
          "Max abstract words",
        ],
        "Reference Library": [],
        "Reproducibility": [
          "Enable reproducibility checks",
          "Code availability",
          "Dataset availability",
          "License information",
          "Hyperparameters",
          "Hardware details",
          "Random seeds",
          "Evaluation metrics",
        ],
        "Structure Assistant": [
          "Enable structure assistant",
          "Abstract structure",
          "Introduction structure",
          "Related work length",
          "Results without evidence",
          "Numbers match the paper",
        ],
        "Well-being": [
          "Say hello",
          "Remind me to take a break",
          "Dark in the evening",
        ],
      }
    `);
  });

  it.each([
    [false, "library"],
    [true, "library"],
    [false, "editor"],
    [true, "editor"],
  ] as const)(
    "returns graph citations to the original editor through undoable edits (stale=%s, from the %s)",
    async (stale, from) => {
      const h = await mountEditorIntegration("A computing claim.");
      h.select(18);
      Object.defineProperty(window, "requestAnimationFrame", {
        configurable: true,
        value: vi.fn(() => 1),
      });
      if (from === "library") await openPaperPage("Graph");
      else fireEvent.click(screen.getByTitle("Knowledge graph"));
      await screen.findByText(/1 papers/);
      act(() => {
        vi.mocked(window.requestAnimationFrame).mock.calls.at(-1)?.[0](0);
      });
      fireEvent.pointerDown(document.querySelector(".kg-node")!, { pointerId: 1 });
      if (stale) await act(async () => h.setText("Newer source content"));
      h.editor.executeEdits.mockImplementationOnce(() => true);
      fireEvent.click(screen.getByRole("button", { name: "Insert citation" }));
      // The tab took the editor's place: the text opens again.
      if (from === "editor")
        await act(async () => void editorLifecycle.onMount!(h.editor));
      if (stale) {
        expect(h.editor.executeEdits).not.toHaveBeenCalledWith(
          "knowledge-graph",
          expect.anything(),
        );
      } else {
        expect(h.editor.executeEdits).toHaveBeenCalledWith("knowledge-graph", [
          expect.objectContaining({ text: expect.stringContaining("ada2026") }),
        ]);
        expect(h.editor.pushUndoStop).toHaveBeenCalledTimes(2);
        // Back at the text, to see where it went.
        expect(screen.getByRole("button", { name: "Write" })).toHaveAttribute(
          "aria-pressed",
          "true",
        );
      }
    },
  );

  it("editor integration registers real language providers, themes and command actions", async () => {
    const h = await mountEditorIntegration(
      "\\section{Intro}\n\\begin{itemize}\n\\item First\n\\end{itemize}\n\\url{https://latexdo.org}\n",
    );
    expect(h.instance.languages.register).toHaveBeenCalledWith(
      expect.objectContaining({ id: "latex" }),
    );
    expect(h.instance.editor.defineTheme.mock.calls.length).toBeGreaterThanOrEqual(6);
    expect(h.actions.has("latexdo.continueLatexList")).toBe(true);
    const folds = h.providers
      .get("latex:FoldingRange")![0]
      .provideFoldingRanges(h.model);
    expect(folds).toEqual(
      expect.arrayContaining([expect.objectContaining({ start: 2, end: 4 })]),
    );
    // Go to Section shows this list.
    const sections = h.providers
      .get("latex:DocumentSymbol")![0]
      .provideDocumentSymbols(h.model);
    expect(sections).toEqual([
      expect.objectContaining({
        name: "Intro",
        range: expect.objectContaining({ startLineNumber: 1, startColumn: 1 }),
      }),
    ]);
    const links = h.providers.get("latex:Link")![0].provideLinks(h.model).links;
    expect(links[0].url).toBe("https://latexdo.org");
    h.select(h.model.getValue().indexOf("https") + 3);
    await act(async () => {
      await h.run("latexdo.openLinkAtCursor");
    });
    expect(h.api.openExternalUrl).toHaveBeenCalledWith("https://latexdo.org");
    await act(async () => {
      h.run("latexdo.showCompletionDetails");
      h.run("latexdo.hideCompletionDetails");
    });
    expect(h.editor.trigger).toHaveBeenCalledWith(
      "keyboard",
      "toggleSuggestionDetails",
      null,
    );
  });
  it("editor integration previews inline graphics, caches bytes and handles missing or PDF figures", async () => {
    const h = await mountEditorIntegration("\\includegraphics{figures/plot.png}");
    h.api.fileExists.mockResolvedValue(true);
    h.api.readAsset.mockResolvedValue(new Uint8Array([137, 80, 78, 71]));
    const provider = h.providers.get("latex:Hover")![1];
    let hover = await provider.provideHover(h.model, { lineNumber: 1, column: 22 });
    expect(hover.contents[0].value).toContain("data:image/png;base64,");
    expect(hover.contents[0].value).toContain("figures/plot.png");
    const count = h.api.readAsset.mock.calls.length;
    await provider.provideHover(h.model, { lineNumber: 1, column: 22 });
    expect(h.api.readAsset).toHaveBeenCalledTimes(count);
    h.setText("\\includegraphics{figures/chart.pdf}");
    hover = await provider.provideHover(h.model, { lineNumber: 1, column: 22 });
    expect(hover.contents[0].value).toContain(
      "PDF figures preview in the compiled PDF",
    );
    h.setText("\\includegraphics{missing}");
    h.api.fileExists.mockResolvedValue(false);
    hover = await provider.provideHover(h.model, { lineNumber: 1, column: 20 });
    expect(hover.contents[0].value).toContain("Figure not found");
    h.setText("plain prose");
    expect(
      await provider.provideHover(h.model, { lineNumber: 1, column: 4 }),
    ).toBeNull();
  });
  it("editor integration renders equation hovers and never interprets ordinary prose as mathematics", async () => {
    const h = await mountEditorIntegration("A formula $x^2+y^2$ in prose.");
    const provider = h.providers.get("latex:Hover")![1];
    const hover = await provider.provideHover(h.model, { lineNumber: 1, column: 14 });
    expect(hover.contents[0].value).toContain("![equation](data:image/svg+xml");
    expect(
      await provider.provideHover(h.model, { lineNumber: 1, column: 2 }),
    ).toBeNull();
  });
  it("editor integration hides complete LaTeX commands and comments when raw mode is disabled", async () => {
    storeAcceptedSettings({ showRawLatex: false });
    const h = await mountEditorIntegration(
      "Text \\section[Short [title]]{Long {title}}\n% comment\n\\textbf{multi\nline}",
    );
    // Trigger a document update after the editor boundary is mounted.
    await act(async () =>
      editorChangeHandlers.get("/Users/omar/project/main.tex")!(
        h.model.getValue() + "\n",
      ),
    );
    await waitFor(() =>
      expect(
        h.editor.deltaDecorations.mock.calls.some((call: any[]) =>
          call[1].some(
            (d: any) => d.options.inlineClassName === "latex-command-hidden",
          ),
        ),
      ).toBe(true),
    );
    const hidden = h.editor.deltaDecorations.mock.calls
      .flatMap((call: any[]) => call[1])
      .filter((d: any) => d.options.inlineClassName === "latex-command-hidden");
    expect(
      hidden.some(
        (d: any) => d.range.startLineNumber === 2 && d.range.endColumn === 10,
      ),
    ).toBe(true);
    expect(
      hidden.some(
        (d: any) => d.range.startLineNumber === 3 && d.range.endLineNumber === 4,
      ),
    ).toBe(true);
  });
  it("editor integration handles cursor, selection and model-change events and AI prerequisites", async () => {
    storeCompleteAiConfig({ provider: "off", selection: { mode: "off" } });
    const h = await mountEditorIntegration("ordinary text");
    await act(async () => {
      h.listeners.get("onDidChangeCursorPosition")!({
        position: { lineNumber: 1, column: 3 },
      });
      h.listeners.get("onDidChangeCursorSelection")!({
        selection: new h.Selection(1, 1, 1, 4),
      });
      h.listeners.get("onDidChangeModelContent")!();
      h.listeners.get("onDidChangeModel")!();
      h.run("latexdo.ai.reformulateSelection");
    });
    openOutputPanel();
    expect(
      screen.getByRole("button", { name: "Select text to reformulate." }),
    ).toBeVisible();
    h.select(0, 8);
    await act(async () => h.run("latexdo.ai.reformulateSelection"));
    openOutputPanel();
    expect(screen.getByRole("status")).toHaveTextContent(
      "AI is not configured. Open AI settings and choose a provider first.",
    );
    await act(async () => h.run("latexdo.ai.askAboutSelection"));
    expect(screen.getByText("ordinary", { exact: false })).toBeVisible();
  });
  it("editor integration lets the author keep typing after accepting a citation", async () => {
    const h = await mountEditorIntegration("See \\cite{ada2026} for details.");
    const provider = h.providers.get("latex:CompletionItem")![0];
    const keyEnd = h.model.getValue().indexOf("}");
    h.select(keyEnd);
    const cites = await provider.provideCompletionItems(
      h.model,
      h.editor.getPosition(),
      {},
      { isCancellationRequested: false },
    );
    const accepted = cites.suggestions.find(
      (item: { insertText: string }) => item.insertText === "ada2026",
    );
    expect(accepted?.command?.id).toBe("latexdo.citation.accepted");

    h.editor.trigger.mockClear();
    h.run("latexdo.citation.accepted");
    // The caret steps over the closing brace and the list is closed.
    expect(h.model.getOffsetAt(h.editor.getPosition())).toBe(keyEnd + 1);
    expect(h.editor.trigger).toHaveBeenCalledWith(
      "latexdo-citation",
      "hideSuggestWidget",
      {},
    );
    expect(h.editor.trigger).not.toHaveBeenCalledWith(
      expect.anything(),
      "editor.action.triggerSuggest",
      expect.anything(),
    );
  });

  it("editor integration produces command, reference and citation completions and suppresses stale requests", async () => {
    const h = await mountEditorIntegration(
      "\\label{sec:intro}\n\\ref{sec:\n\\cite{ada\n\\sec",
    );
    const provider = h.providers.get("latex:CompletionItem")![0];
    const token = { isCancellationRequested: false };
    h.select(h.model.getValue().length);
    const commands = await provider.provideCompletionItems(
      h.model,
      h.editor.getPosition(),
      {},
      token,
    );
    expect(commands.suggestions).toEqual(
      expect.arrayContaining([expect.objectContaining({ label: "\\section" })]),
    );
    h.select(h.model.getValue().indexOf("\\cite") - 1);
    const refs = await provider.provideCompletionItems(
      h.model,
      h.editor.getPosition(),
      {},
      token,
    );
    expect(refs.suggestions).toEqual(
      expect.arrayContaining([expect.objectContaining({ label: "sec:intro" })]),
    );
    h.select(
      h.model.getValue().indexOf("\\sec", h.model.getValue().indexOf("\\cite")) - 1,
    );
    const cites = await provider.provideCompletionItems(
      h.model,
      h.editor.getPosition(),
      {},
      token,
    );
    expect(cites.suggestions).toEqual(
      expect.arrayContaining([expect.objectContaining({ insertText: "ada2026" })]),
    );
    expect(
      (
        await provider.provideCompletionItems(
          h.model,
          h.editor.getPosition(),
          {},
          { isCancellationRequested: true },
        )
      ).suggestions,
    ).toEqual([]);
    const asymptote = h.providers
      .get("asymptote:CompletionItem")![0]
      .provideCompletionItems(h.model, { lineNumber: 1, column: 2 });
    expect(asymptote.suggestions).toEqual(
      expect.arrayContaining([expect.objectContaining({ label: "draw" })]),
    );
  });
  it("editor integration continues LaTeX lists and falls back to ordinary newline outside lists", async () => {
    const content = "\\begin{itemize}\n\\item First\n\\end{itemize}";
    const h = await mountEditorIntegration(content);
    h.select(content.indexOf("First") + 5);
    await act(async () => {
      h.run("latexdo.continueLatexList");
    });
    expect(h.model.getValue()).toContain("\\item First\n\\item ");
    expect(h.editor.executeEdits).toHaveBeenCalledWith(
      "latex-list-enter",
      expect.any(Array),
    );
    h.setText("ordinary text");
    h.select(3);
    await act(async () => {
      h.run("latexdo.continueLatexList");
    });
    expect(h.editor.trigger).toHaveBeenCalledWith("keyboard", "type", { text: "\n" });
    h.select(0, 4);
    await act(async () => {
      h.run("latexdo.continueLatexList");
    });
    expect(h.editor.trigger).toHaveBeenCalledTimes(2);
  });
  it("editor integration persists bookmarks and navigates to their source lines", async () => {
    const h = await mountEditorIntegration("First\nSecond\nThird");
    h.select(6);
    await act(async () => {
      h.run("latexdo.toggleBookmark");
    });
    expect(screen.getByText("Bookmarked line 2")).toBeVisible();
    const saved = JSON.parse(localStorage.getItem(bookmarksStorageKey) ?? "{}");
    expect(Object.values(saved)).toContainEqual([2]);
    h.select(0);
    await act(async () => {
      h.run("latexdo.nextBookmark");
    });
    expect(h.editor.setPosition).toHaveBeenCalledWith({ lineNumber: 2, column: 1 });
    expect(h.editor.revealLineInCenter).toHaveBeenCalledWith(2, 1);
  });
  it("removes a bookmark by clicking its gutter marker and can toggle it again", async () => {
    const h = await mountEditorIntegration("First\nSecond\nThird");
    h.select(6);
    await act(async () => {
      h.run("latexdo.toggleBookmark");
    });
    expect(
      Object.values(JSON.parse(localStorage.getItem(bookmarksStorageKey) ?? "{}")),
    ).toContainEqual([2]);
    // The click must act on the marker's line, not the current cursor line.
    h.select(0);
    await act(async () => {
      h.listeners.get("onMouseDown")!({
        target: {
          type: h.instance.editor.MouseTargetType.GUTTER_GLYPH_MARGIN,
          position: { lineNumber: 2, column: 1 },
        },
        event: { leftButton: true, detail: 1, preventDefault: vi.fn() },
      });
    });
    expect(screen.getByText("Removed bookmark at line 2")).toBeVisible();
    expect(JSON.parse(localStorage.getItem(bookmarksStorageKey) ?? "{}")).toEqual({});
    await act(async () => {
      h.run("latexdo.toggleBookmark");
    });
    expect(
      Object.values(JSON.parse(localStorage.getItem(bookmarksStorageKey) ?? "{}")),
    ).toContainEqual([2]);
    fireEvent.click(screen.getByRole("button", { name: "Remove bookmark at cursor" }));
    await waitFor(() =>
      expect(JSON.parse(localStorage.getItem(bookmarksStorageKey) ?? "{}")).toEqual({}),
    );
  });
  it("editor integration formats tables through the registered editor action", async () => {
    const content = "\\begin{tabular}{ll}\na&long\\\\\nlong&b\\\\\n\\end{tabular}";
    const h = await mountEditorIntegration(content);
    h.select(content.indexOf("a&"));
    await act(async () => {
      h.run("latexdo.formatLatexTable");
    });
    expect(h.model.getValue()).toContain("a    & long");
    expect(screen.getByText("Formatted LaTeX table columns.")).toBeVisible();
  });
  it.each([
    ["Bold", "\\textbf{passage}"],
    ["Italic", "\\emph{passage}"],
    ["Underline", "\\underline{passage}"],
    ["Inline math", "$passage$"],
    ["Section", "\\section{passage}"],
    ["Subsection", "\\subsection{passage}"],
    ["Equation", "\\begin{equation}\npassage\n\\end{equation}"],
    ["Bullet list", "\\begin{itemize}"],
    ["Numbered list", "\\begin{enumerate}"],
    ["Cite", "\\cite{passage}"],
    ["Ref", "\\ref{passage}"],
    ["Link", "\\href{url}{passage}"],
  ])("editor integration applies %s to the selected text", async (label, expected) => {
    const h = await mountEditorIntegration("A passage here.");
    h.select(2, 9);
    fireEvent.click(
      within(screen.getByRole("toolbar", { name: "LaTeX formatting" })).getByRole(
        "button",
        { name: label },
      ),
    );
    expect(h.model.getValue()).toContain(expected);
    expect(h.model.getValue()).toMatch(/^A /);
    expect(h.model.getValue()).toMatch(/ here\.$/);
  });
  it("editor integration creates a review thread, saves comments, inserts it into TeX and removes it", async () => {
    const h = await mountEditorIntegration("A passage to review.");
    h.select(2, 9);
    fireEvent.click(screen.getByTitle("Reviewer Mode"));
    fireEvent.click(
      screen.getByRole("button", { name: /new.*thread|new.*conversation|add.*chat/i }),
    );
    expect(screen.getByTitle("Click to jump to selection")).toBeVisible();
    fireEvent.change(screen.getByPlaceholderText("Reply to this review..."), {
      target: { value: "Please clarify this claim." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send review message" }));
    expect(await screen.findByText("Please clarify this claim.")).toBeVisible();
    await waitFor(() =>
      expect(h.api.writeFile).toHaveBeenCalledWith(
        project.id,
        ".latexdo/review_data.json",
        expect.stringContaining("Please clarify this claim."),
      ),
    );
    fireEvent.click(screen.getByTitle("Author Mode"));
    fireEvent.click(screen.getByTitle("Explorer"));
    fireEvent.click(screen.getByRole("button", { name: /^Reviews$/ }));
    expect(screen.getByText("Please clarify this claim.")).toBeVisible();
    fireEvent.change(screen.getByPlaceholderText("Reply to this review..."), {
      target: { value: "Added the explanation." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send review message" }));
    expect(screen.getByText("Added the explanation.")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: /insert.*tex/i }));
    expect(h.model.getValue()).toContain("Please clarify this claim.");
    expect(h.model.getValue()).toContain("Added the explanation.");
    fireEvent.click(screen.getByTitle("Delete review chat"));
    await waitFor(() =>
      expect(screen.queryByText("Please clarify this claim.")).not.toBeInTheDocument(),
    );
    expect(h.model.getValue()).not.toContain("Please clarify this claim.");
  });
  it("editor integration keeps an edited response letter and saves the new one beside it", async () => {
    const h = await mountEditorIntegration("A disputed passage.");
    fireEvent.click(screen.getByTitle("Rebuttal Mode"));
    fireEvent.click(screen.getByRole("button", { name: "Add comment" }));
    fireEvent.change(screen.getByLabelText("Reviewer's comment"), {
      target: { value: "Explain the method." },
    });
    // A letter the author has already edited by hand.
    h.api.fileExists.mockImplementation(
      async (_id: string, file: string) => file === "rebuttal-letter.tex",
    );
    const readText = h.api.readFile.getMockImplementation();
    h.api.readFile.mockImplementation(async (id: string, file: string) =>
      file === "rebuttal-letter.tex"
        ? "\\documentclass{article} my own edits"
        : readText!(id, file),
    );
    vi.mocked(window.confirm).mockReturnValueOnce(false);

    fireEvent.click(screen.getByRole("button", { name: /create letter/i }));

    await waitFor(() =>
      expect(h.api.writeFile).toHaveBeenCalledWith(
        project.id,
        "rebuttal-letter-2.tex",
        expect.stringContaining("Explain the method."),
      ),
    );
    expect(window.confirm).toHaveBeenCalledWith(
      expect.stringContaining("You edited rebuttal-letter.tex"),
    );
    expect(h.api.writeFile).not.toHaveBeenCalledWith(
      project.id,
      "rebuttal-letter.tex",
      expect.anything(),
    );
  });
  it("editor integration builds and edits rebuttal items and writes a response letter", async () => {
    const h = await mountEditorIntegration("A disputed passage.");
    h.select(2, 10);
    fireEvent.click(screen.getByTitle("Rebuttal Mode"));
    fireEvent.click(screen.getByRole("button", { name: "Add comment" }));
    fireEvent.change(screen.getByLabelText("Reviewer's comment"), {
      target: { value: "Explain the method." },
    });
    fireEvent.change(screen.getByLabelText("Your response"), {
      target: { value: "We added an explanation." },
    });
    fireEvent.change(screen.getByLabelText(/Original text/), {
      target: { value: "Old method" },
    });
    fireEvent.change(screen.getByLabelText(/Revised text/), {
      target: { value: "Detailed method" },
    });
    expect(screen.getByRole("region", { name: "Response letter" })).toHaveTextContent(
      "rebuttal-letter.tex in your project folder",
    );
    fireEvent.click(screen.getByRole("button", { name: /create letter/i }));
    await waitFor(() =>
      expect(h.api.writeFile).toHaveBeenCalledWith(
        project.id,
        "rebuttal-letter.tex",
        expect.stringContaining("\\response We added an explanation."),
      ),
    );
    const letter = vi
      .mocked(h.api.writeFile)
      .mock.calls.find(([, path]) => path === "rebuttal-letter.tex")?.[2] as string;
    expect(letter).toContain("\\section*{Reviewer 1}");
    expect(letter).toContain("\\beforechange{Old method}");
    expect(letter).toContain("\\afterchange{Detailed method}");
    expect(letter).not.toContain("COLA-D-26-00101");
    fireEvent.click(screen.getByRole("button", { name: "Delete rebuttal item" }));
    expect(screen.queryByDisplayValue("Explain the method.")).not.toBeInTheDocument();
  });
});
