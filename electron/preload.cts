import { contextBridge, ipcRenderer, webFrame, webUtils } from "electron";
import type {
  AsymptoteCompileRequest,
  CompileRequest,
  CompileResult,
  CollaborationJoinRequest,
  CollaborationState,
  CollaboratorPermission,
  CollaboratorRole,
  CompileProgressPayload,
  CreateProjectOptions,
  DiscussionMessage,
  DiscussionMessageInput,
  DiscussionPage,
  HistoryChange,
  ProjectHistoryPage,
  DiscussionQuery,
  DiscussionReceiptUpdate,
  DocxImportResult,
  MarkdownImportResult,
  PdfImportResult,
  GitBlameLine,
  GitChangedEvent,
  GitCommitDetails,
  GitDiscardResult,
  GitDiffSession,
  GitDiffPreview,
  GitHistorySummary,
  GitRevisionRef,
  GitStatusSummary,
  HostSharingStatus,
  ImportedProjectEntry,
  MenuShortcut,
  MenuShortcutChangeResult,
  MenuShortcutRecording,
  OpenProject,
  OrcidProfileResult,
  PermissionUpdate,
  ProofreadingResult,
  ProofreadingRequestOptions,
  ProofreadingSettings,
  ProjectEntry,
  ProjectListOptions,
  RendererDiagnosticPayload,
  SaveSharedProjectResult,
  ExportSharedProjectResult,
  SpellCheckerSettings,
  StartCollaborationOptions,
  SyncTexPdfLocation,
  SyncTexSourceLocation,
  UpdateCheckResult,
  UpdateDownloadProgress,
  UpdateInstallResult,
  UpdateAttemptResolution,
  WhatsNewResult,
} from "./types.js" with { "resolution-mode": "import" };
import type { ExtensionRun, PaperExtension } from "./extensions.js" with {
  "resolution-mode": "import",
};
import type { PdfToLatexResult } from "./pdfToLatex.js" with {
  "resolution-mode": "import",
};
import type {
  GitAction,
  GitActionResult,
  GitRepositoryInfo,
} from "./gitActions.js" with { "resolution-mode": "import" };
import type {
  CrashReportMode,
  CrashReportSendResult,
  CrashReportSettings,
} from "./crashReports.js" with { "resolution-mode": "import" };
import type {
  ExperimentCode,
  ExperimentCommand,
  ExperimentFile,
  ExperimentPaper,
  ExperimentProgress,
  ExperimentRun,
} from "./paperExperiment.js" with { "resolution-mode": "import" };
import type { SharingStatus } from "./sharingStatus.js" with {
  "resolution-mode": "import",
};
import type { CompileInsight } from "./compileInsight.js" with {
  "resolution-mode": "import",
};
import type { RecordedProblem } from "./problemLog.js" with {
  "resolution-mode": "import",
};
import type { ConsoleMessage, NetworkContact } from "./developerWatch.js" with {
  "resolution-mode": "import",
};
import type { DeveloperTrial, EngineResult } from "./developerMode.js" with {
  "resolution-mode": "import",
};
import type { DeveloperReport, DeveloperState } from "./developerMode.js" with {
  "resolution-mode": "import",
};
import type { LinkReport, WebText } from "./paperTools.js" with {
  "resolution-mode": "import",
};
import type { PaperVersion } from "./paperVersions.js" with {
  "resolution-mode": "import",
};
import type { ReproductionOutcome } from "./linkedResultsReproduce.js" with {
  "resolution-mode": "import",
};
import type { PdfResultsReport } from "./linkedResultsPdf.js" with {
  "resolution-mode": "import",
};
import type { LinkedResultsRunOutcome } from "./linkedResultsRun.js" with {
  "resolution-mode": "import",
};
import type {
  AddOutcome,
  Annotation,
  Collection,
  CommentFormat,
  ExportFolderOptions,
  ExportFolderResult,
  ExportFormat,
  FindPdfResult,
  ImportResult,
  Item,
  ItemChanges,
  ItemMove,
  LibraryInfo,
  LibrarySettings,
  LibrarySettingsState,
  LibrarySnapshot,
  PaperMatch,
  PdfFacts,
  PdfImport,
  Reading,
  SourceKind,
  SourceListing,
  AuthorSearch,
} from "./library/types.js" with { "resolution-mode": "import" };
import type { LinkedResultsReport } from "./linkedResults.js" with {
  "resolution-mode": "import",
};
import type { TikzPreviewResult } from "./tikzPreview.js" with {
  "resolution-mode": "import",
};
import type { RevisionPdfResult } from "./gitRevisionPdf.js" with {
  "resolution-mode": "import",
};
import type { GarbageCollectionStats } from "./garbageCollector.js" with {
  "resolution-mode": "import",
};

// A self-hosted collaboration server (see collaborations/DEPLOY.md), if one is
// configured. Without one, every edition shares a project straight from this
// computer: the main process hosts the backend and guests connect to it. See
// electron/peerCollab.ts.
const collaborationApiBaseUrl = process.env.VITE_LATEXDO_API_BASE_URL?.trim() ?? "";
const hostedEditorUrl =
  process.env.VITE_LATEXDO_HOSTED_EDITOR_URL?.trim() ||
  process.env.LATEXDO_HOSTED_EDITOR_URL?.trim() ||
  collaborationApiBaseUrl;
const hostsProjectsLocally = !collaborationApiBaseUrl;
// Keep in sync with electron/peerInvite.ts; a sandboxed preload cannot import it.
const localHostOrigin = "latexdo-host://local";
const peerInvitePrefix = "latexdo-invite:";
const cloudProjectOriginsKey = "latexdo.cloud.projectOrigins";
const peerRestoreTimeoutMs = 5_000;
const cloudSessionKey = "latexdo.cloud.session";
const cloudClientKey = "latexdo.cloud.client";
const cloudClientNameKey = "latexdo.cloud.clientName";
const cloudShareTokensKey = "latexdo.cloud.shareTokens";
const cloudActiveProjectKey = "latexdo.cloud.activeProject";
const cloudRequestTimeoutMs = 15_000;
const cloudUploadTimeoutMs = 60_000;
const cloudCompileTimeoutMs = 75_000;
const maxCloudFileBytes = 2 * 1024 * 1024;
const maxCloudProjectBytes = 20 * 1024 * 1024;
// LatexDo's always-on collaboration server: projects shared "over the internet"
// live there, so they stay online when their owner closes LatexDo, changes
// network or goes offline. "Same network only" still shares from this computer.
const internetCollaborationOrigin = (
  process.env.LATEXDO_COLLAB_URL?.trim() || "https://collab.latexdo.org"
).replace(/\/+$/, "");
const maxInternetTextBytes = 16 * 1024 * 1024;
const maxInternetBinaryBytes = 25 * 1024 * 1024;
// collab.latexdo.org takes projects up to 10 MB (see limits in
// collaborations/cloudflare/src/shared.ts).
const maxInternetProjectBytes = 10 * 1024 * 1024;
const encryptedFileOverheadBytes = 256;
const maxInternetProjectFiles = 2000;
const maxCloudProjectFiles = 500;
// Sharing from this computer: the hosted server is started with these limits.
const maxHostedFileBytes = 32 * 1024 * 1024;
const maxHostedProjectBytes = 512 * 1024 * 1024;
const maxHostedProjectFiles = 2000;
const cloudProjectIds = new Set<string>();

class CloudApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
  ) {
    super(message);
    this.name = "CloudApiError";
  }
}

// Projects shared from this computer and still reachable in this app session.
const liveHostedProjectIds = new Set<string>();

const cloudCompileControllers = new Map<string, AbortController>();

function storageGet(key: string): string | null {
  try {
    return globalThis.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function storageSet(key: string, value: string): void {
  try {
    globalThis.localStorage?.setItem(key, value);
  } catch {
    // Local storage is best-effort in the isolated preload world.
  }
}

function storageRemove(key: string): void {
  try {
    globalThis.localStorage?.removeItem(key);
  } catch {
    // Local storage is best-effort in the isolated preload world.
  }
}

function cloudClientName(): string {
  return (storageGet(cloudClientNameKey) ?? "").trim().slice(0, 80);
}

function storageReadOrCreate(key: string, create: () => string): string {
  const existing = storageGet(key)?.trim();
  if (existing) return existing;
  const created = create();
  storageSet(key, created);
  return created;
}

function cloudSessionId(): string {
  return storageReadOrCreate(cloudSessionKey, () => `session-${crypto.randomUUID()}`);
}

function cloudClientId(): string {
  return storageReadOrCreate(cloudClientKey, () => `client-${crypto.randomUUID()}`);
}

function cloudShareTokens(): Record<string, string> {
  try {
    const parsed = JSON.parse(storageGet(cloudShareTokensKey) ?? "{}") as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, string>)
      : {};
  } catch {
    return {};
  }
}

function cloudShareTokenForProject(projectId: string): string | undefined {
  return cloudShareTokens()[projectId];
}

function rememberCloudShareToken(projectId: string, token: string): void {
  storageSet(
    cloudShareTokensKey,
    JSON.stringify({ ...cloudShareTokens(), [projectId]: token }),
  );
}

function forgetCloudShareToken(projectId: string): void {
  const tokens = cloudShareTokens();
  if (!Object.hasOwn(tokens, projectId)) return;
  delete tokens[projectId];
  storageSet(cloudShareTokensKey, JSON.stringify(tokens));
}

function cloudProjectOrigins(): Record<string, string> {
  try {
    const parsed = JSON.parse(storageGet(cloudProjectOriginsKey) ?? "{}") as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, string>)
      : {};
  } catch {
    return {};
  }
}

/** The backend that serves a shared project: a host, or the configured server. */
function cloudOriginForProject(projectId: string): string {
  const origins = cloudProjectOrigins();
  const origin = Object.hasOwn(origins, projectId) ? origins[projectId] : undefined;
  return typeof origin === "string" && origin ? origin : collaborationApiBaseUrl;
}

function markCloudProject(projectId: string, token?: string, origin?: string): void {
  cloudProjectIds.add(projectId);
  storageSet(cloudActiveProjectKey, projectId);
  if (token) {
    rememberCloudShareToken(projectId, token);
  }
  if (origin && origin !== cloudOriginForProject(projectId)) {
    storageSet(
      cloudProjectOriginsKey,
      JSON.stringify({ ...cloudProjectOrigins(), [projectId]: origin }),
    );
  }
}

// Every collaboration path names either its project or its share token, which
// is enough to tell which backend the request belongs to.
function cloudOriginForPath(path: string): string {
  const safeDecode = (value: string): string => {
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  };
  const projectId = /^\/api\/projects\/([^/?]+)/.exec(path)?.[1];
  if (projectId) return cloudOriginForProject(safeDecode(projectId));
  const shareToken = /^\/api\/shares\/([^/?]+)/.exec(path)?.[1];
  if (shareToken) {
    const token = safeDecode(shareToken);
    const owner = Object.entries(cloudShareTokens()).find(
      ([, candidate]) => candidate === token,
    );
    if (owner) return cloudOriginForProject(owner[0]);
  }
  return collaborationApiBaseUrl;
}

function usesCollaborationBridge(origin: string): boolean {
  return origin !== collaborationApiBaseUrl;
}

function ipcErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "");
}

function looksLikePeerInvite(input: string): boolean {
  return input.replace(/\s+/g, "").startsWith(peerInvitePrefix);
}

/** A co-author web link (https://…/join#<invite>) pasted into the app. */
function inviteFromWebLink(input: string): string {
  const compact = input.replace(/\s+/g, "");
  const match = /^https?:\/\/[^/#?]+\/join#([A-Za-z0-9_-]+)$/.exec(compact);
  return match ? `${peerInvitePrefix}${match[1]}` : input;
}

function cloudProjectFromSummary(project: { id: string; name: string }): OpenProject {
  return { id: project.id, name: project.name, rootPath: "" };
}

function isCloudProject(projectId: string): boolean {
  return (
    cloudProjectIds.has(projectId) ||
    projectId.startsWith("project_") ||
    projectId.startsWith("session_")
  );
}

const desktopAssetFileExtensions = new Set([".png", ".jpg", ".jpeg", ".svg", ".pdf"]);

function isSafeDesktopProjectId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim() !== "" &&
    !/[\u0000-\u001f\u007f]/.test(value)
  );
}

function isSafeDesktopRelativePath(
  value: unknown,
  allowedExtensions?: ReadonlySet<string>,
): value is string {
  if (typeof value !== "string") return false;
  const normalized = value.replaceAll("\\", "/").replace(/\/+/g, "/");
  if (
    !normalized ||
    normalized.startsWith("/") ||
    /^[A-Za-z]:/.test(normalized) ||
    /^[a-z][a-z0-9+.-]*:/i.test(normalized) ||
    /[\u0000-\u001f\u007f]/.test(normalized)
  ) {
    return false;
  }

  const segments = normalized.split("/");
  if (
    segments.some(
      (segment) =>
        !segment ||
        segment === "." ||
        segment === ".." ||
        segment === ".git" ||
        segment === "node_modules",
    )
  ) {
    return false;
  }

  if (!allowedExtensions) return true;
  const extensionIndex = normalized.lastIndexOf(".");
  const extension =
    extensionIndex >= 0 ? normalized.slice(extensionIndex).toLowerCase() : "";
  return allowedExtensions.has(extension);
}

function invalidDesktopApiInput(action: string): Promise<never> {
  return Promise.reject(new Error(`Invalid desktop API input for ${action}.`));
}

function cloudApiUrl(path: string): string {
  if (!collaborationApiBaseUrl)
    throw new Error("No collaboration server is configured.");
  return new URL(path, collaborationApiBaseUrl).toString();
}

function cloudShareUrl(token: string): string | undefined {
  if (!hostedEditorUrl) return undefined;
  const url = new URL(hostedEditorUrl);
  url.hash = new URLSearchParams({ share: token }).toString();
  return url.toString();
}

// Requests to a host go through the main process, which keeps the page's
// Content-Security-Policy closed to arbitrary origins.
async function peerFetchJson<T>(
  origin: string,
  path: string,
  options: RequestInit,
  timeoutMs: number,
): Promise<T> {
  const signal = options.signal;
  if (signal?.aborted) throw new Error("Cloud request cancelled.");
  let response: { status: number; statusText: string; text: string };
  try {
    response = (await ipcRenderer.invoke("peer:request", {
      origin,
      path,
      method: options.method ?? "GET",
      headers: {
        "content-type": "application/json",
        ...(options.headers as Record<string, string> | undefined),
      },
      body: typeof options.body === "string" ? options.body : undefined,
      timeoutMs,
    })) as { status: number; statusText: string; text: string };
  } catch (error) {
    throw new Error(ipcErrorMessage(error));
  }
  if (signal?.aborted) throw new Error("Cloud request cancelled.");
  if (response.status < 200 || response.status >= 300) {
    let message = `${response.status} ${response.statusText}`.trim();
    let code: string | undefined;
    try {
      const body = JSON.parse(response.text) as { error?: string; code?: string };
      message = body.error || message;
      code = typeof body.code === "string" ? body.code : undefined;
    } catch {
      // Keep the HTTP status fallback.
    }
    throw new CloudApiError(response.status, message, code);
  }
  return (response.text ? JSON.parse(response.text) : undefined) as T;
}

async function cloudFetchJson<T>(
  path: string,
  options: RequestInit,
  timeoutMs = cloudRequestTimeoutMs,
  origin = cloudOriginForPath(path),
): Promise<T> {
  if (usesCollaborationBridge(origin)) {
    return peerFetchJson<T>(origin, path, options, timeoutMs);
  }
  const controller = new AbortController();
  const sourceSignal = options.signal;
  let timedOut = false;
  const abortFromSource = () => controller.abort(sourceSignal?.reason);
  if (sourceSignal?.aborted) {
    throw new Error("Cloud request cancelled.");
  }
  sourceSignal?.addEventListener("abort", abortFromSource, { once: true });
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    const response = await fetch(cloudApiUrl(path), {
      ...options,
      headers: { "content-type": "application/json", ...options.headers },
      signal: controller.signal,
    });
    if (!response.ok) {
      let message = `${response.status} ${response.statusText}`;
      try {
        const body = (await response.json()) as { error?: string };
        message = body.error || message;
      } catch {
        // Keep the HTTP status fallback.
      }
      throw new CloudApiError(response.status, message);
    }
    const text = await response.text();
    return (text ? JSON.parse(text) : undefined) as T;
  } catch (error) {
    if (timedOut) throw new Error("Cloud request timed out.");
    if (sourceSignal?.aborted) throw new Error("Cloud request cancelled.");
    throw error;
  } finally {
    clearTimeout(timeout);
    sourceSignal?.removeEventListener("abort", abortFromSource);
  }
}

function cloudHeaders(shareToken?: string): Record<string, string> {
  return {
    "x-latexdo-session": cloudSessionId(),
    "x-latexdo-client": cloudClientId(),
    ...(cloudClientName() ? { "x-latexdo-client-name": cloudClientName() } : {}),
    ...(shareToken ? { "x-latexdo-share-token": shareToken } : {}),
  };
}

async function cloudRequestJson<T>(
  path: string,
  options: RequestInit = {},
  shareToken?: string,
  timeoutMs = cloudRequestTimeoutMs,
  origin?: string,
): Promise<T> {
  return cloudFetchJson<T>(
    path,
    {
      ...options,
      headers: {
        ...cloudHeaders(shareToken),
        ...options.headers,
      },
    },
    timeoutMs,
    origin,
  );
}

function filePathQuery(relativePath: string): string {
  return `path=${encodeURIComponent(relativePath)}`;
}

async function normalizeCloudState(
  projectId: string,
  state: CollaborationState,
  origin = cloudOriginForProject(projectId),
): Promise<CollaborationState> {
  // The server reports the current invite token; removing someone or resetting
  // the invite changes it, so keep the stored copy in step.
  if (state.token && state.token !== cloudShareTokenForProject(projectId)) {
    rememberCloudShareToken(projectId, state.token);
  }
  const token = state.token ?? cloudShareTokenForProject(projectId);
  const normalized: CollaborationState = {
    ...state,
    ...(token ? { token } : {}),
    projectId: state.projectId ?? projectId,
  };
  if (!usesCollaborationBridge(origin)) {
    return {
      ...normalized,
      ...(token ? { shareUrl: state.shareUrl ?? cloudShareUrl(token) } : {}),
    };
  }

  // A project served by someone's computer has no web link: an invite carries
  // the host's current addresses instead.
  if (origin === internetCollaborationOrigin) {
    // On the always-on server the invite never changes address. The owner's
    // copy of their own folder behaves like a hosted project (Back to my folder).
    const ownCopy = (await ipcRenderer.invoke("peer:has-folder", projectId)) as boolean;
    const inviteCode =
      token && state.enabled
        ? (((await ipcRenderer.invoke("peer:cloud-invite", token)) as string | null) ??
          undefined)
        : undefined;
    return {
      ...normalized,
      shareUrl: undefined,
      apiBaseUrl: origin,
      hosted: ownCopy,
      ...(ownCopy
        ? {
            host: {
              active: Boolean(state.enabled),
              mode: "internet" as const,
              phase: state.enabled ? ("ready" as const) : ("off" as const),
              addresses: [origin],
            },
          }
        : {}),
      ...(inviteCode ? { inviteCode } : {}),
    };
  }
  const hosted = origin === localHostOrigin;
  const host = hosted
    ? ((await ipcRenderer.invoke("peer:host-status")) as HostSharingStatus)
    : undefined;
  const inviteCode =
    hosted && token && state.enabled
      ? (((await ipcRenderer.invoke("peer:host-invite", token)) as string | null) ??
        undefined)
      : undefined;
  return {
    ...normalized,
    shareUrl: undefined,
    apiBaseUrl: origin,
    hosted,
    ...(host ? { host } : {}),
    ...(inviteCode ? { inviteCode } : {}),
  };
}

function parseShareTokenInput(input: string): string {
  const value = input.trim();
  if (!value) {
    throw new Error("Paste a collaboration token.");
  }
  try {
    const url = new URL(value);
    const fragmentToken = new URLSearchParams(url.hash.replace(/^#/, ""))
      .get("share")
      ?.trim();
    return fragmentToken || url.searchParams.get("share")?.trim() || value;
  } catch {
    return value;
  }
}

function flattenProjectEntries(entries: ProjectEntry[]): ProjectEntry[] {
  const flattened: ProjectEntry[] = [];
  for (const entry of entries) {
    if (entry.limited) continue;
    flattened.push(entry);
    if (entry.children?.length) {
      flattened.push(...flattenProjectEntries(entry.children));
    }
  }
  return flattened;
}

function projectTreeWasLimited(entries: ProjectEntry[]): boolean {
  return entries.some(
    (entry) => Boolean(entry.limited) || projectTreeWasLimited(entry.children ?? []),
  );
}

async function createCloudProject(
  folderName = "LatexDo Shared Project",
  origin = collaborationApiBaseUrl,
) {
  const project = await cloudRequestJson<OpenProject>(
    "/api/projects",
    {
      method: "POST",
      body: JSON.stringify({ folderName }),
    },
    undefined,
    cloudRequestTimeoutMs,
    origin,
  );
  markCloudProject(project.id, undefined, origin);
  return project;
}

async function cloudCreateShare(projectId: string): Promise<CollaborationState> {
  const state = await cloudRequestJson<CollaborationState>(
    `/api/projects/${encodeURIComponent(projectId)}/share`,
    {
      method: "POST",
      body: JSON.stringify({}),
    },
    cloudShareTokenForProject(projectId),
  );
  if (state.token) {
    markCloudProject(projectId, state.token);
  }
  return normalizeCloudState(projectId, state);
}

async function cloudRotateShare(projectId: string): Promise<CollaborationState> {
  const state = await cloudRequestJson<CollaborationState>(
    `/api/projects/${encodeURIComponent(projectId)}/share/rotate`,
    {
      method: "POST",
      body: JSON.stringify({}),
    },
    cloudShareTokenForProject(projectId),
  );
  if (state.token) {
    markCloudProject(projectId, state.token);
  }
  return normalizeCloudState(projectId, state);
}

async function openCloudShare(
  tokenOrUrl: string,
  origin = collaborationApiBaseUrl,
  timeoutMs = cloudRequestTimeoutMs,
  // True only when the person chose to join: someone removed from the project
  // then asks the owner to let them back in instead of being turned away.
  askToJoin = false,
): Promise<{
  project: OpenProject;
  collaboration: CollaborationState;
}> {
  const token = parseShareTokenInput(tokenOrUrl);
  const opened = await cloudRequestJson<{
    project: OpenProject;
    collaboration: CollaborationState;
  }>(
    `/api/shares/${encodeURIComponent(token)}/open`,
    {
      method: "POST",
      body: JSON.stringify(askToJoin ? { askToJoin: true } : {}),
    },
    token,
    timeoutMs,
    origin,
  );
  markCloudProject(opened.project.id, token, origin);
  return {
    project: opened.project,
    collaboration: await normalizeCloudState(opened.project.id, opened.collaboration),
  };
}

type JoinCollaborationResult =
  | { project: OpenProject; collaboration: CollaborationState; pending?: undefined }
  | { pending: true; message: string };

async function joinCloudShare(rawInput: string): Promise<JoinCollaborationResult> {
  const input = inviteFromWebLink(rawInput);
  try {
    if (!looksLikePeerInvite(input)) {
      if (hostsProjectsLocally) {
        throw new Error(
          'Paste the invite you were sent. It starts with "latexdo-invite:".',
        );
      }
      return await openCloudShare(
        input,
        collaborationApiBaseUrl,
        cloudRequestTimeoutMs,
        true,
      );
    }
    let resolved: { origin: string; token: string };
    try {
      resolved = (await ipcRenderer.invoke("peer:resolve-invite", input)) as {
        origin: string;
        token: string;
      };
    } catch (error) {
      throw new Error(ipcErrorMessage(error));
    }
    return await openCloudShare(
      resolved.token,
      resolved.origin,
      cloudRequestTimeoutMs,
      true,
    );
  } catch (error) {
    // The owner asked to approve newcomers; the caller keeps knocking.
    if (error instanceof CloudApiError && error.code === "approval-pending") {
      return { pending: true, message: error.message };
    }
    throw error;
  }
}

async function restoreCloudProject(): Promise<OpenProject | null> {
  const activeProjectId = storageGet(cloudActiveProjectKey)?.trim() ?? "";
  if (!activeProjectId) return null;

  const origin = cloudOriginForProject(activeProjectId);
  if (
    usesCollaborationBridge(origin) &&
    origin !== localHostOrigin &&
    origin !== internetCollaborationOrigin
  ) {
    // A project on someone else's computer is only there while they share it.
    // Do not hold the app's startup hostage to a host that has gone offline.
    const hostToken = cloudShareTokenForProject(activeProjectId);
    try {
      if (!hostToken) throw new Error("No invite stored for this project.");
      return (await openCloudShare(hostToken, origin, peerRestoreTimeoutMs)).project;
    } catch {
      storageRemove(cloudActiveProjectKey);
      return null;
    }
  }

  let directory: {
    projects?: Array<{ id?: unknown; name?: unknown; updatedAt?: unknown }>;
  } = {};
  try {
    directory = await cloudRequestJson(
      "/api/projects",
      {},
      undefined,
      cloudRequestTimeoutMs,
      origin,
    );
  } catch {
    // The collaboration backend has no owned-project directory; fall back to
    // reopening the project through its share token below.
  }
  const activeProject = directory.projects?.find(
    (project) => project.id === activeProjectId && typeof project.name === "string",
  );
  if (activeProject && typeof activeProject.id === "string") {
    markCloudProject(activeProject.id, undefined, origin);
    return cloudProjectFromSummary({
      id: activeProject.id,
      name: activeProject.name as string,
    });
  }

  const shareToken = cloudShareTokenForProject(activeProjectId);
  if (!shareToken) {
    storageRemove(cloudActiveProjectKey);
    return null;
  }
  try {
    return (await openCloudShare(shareToken, origin)).project;
  } catch (error) {
    if (error instanceof CloudApiError && [403, 404].includes(error.status)) {
      storageRemove(cloudActiveProjectKey);
      return null;
    }
    throw error;
  }
}

/** Only this installation's owned projects, through the encrypted main-process bridge. */
async function listOnlineProjects(): Promise<
  Array<{ id: string; name: string; expiresAt: number | null; needsKey: boolean }>
> {
  const directory = await cloudRequestJson<{
    projects?: Array<{ id?: unknown; name?: unknown; expiresAt?: unknown }>;
  }>(
    "/api/projects",
    {},
    undefined,
    cloudRequestTimeoutMs,
    internetCollaborationOrigin,
  );
  if (!Array.isArray(directory.projects))
    throw new Error("Could not read your online projects.");
  return directory.projects.flatMap((project) => {
    if (
      !project ||
      typeof project.id !== "string" ||
      !/^project_[0-9a-f]{32}$/.test(project.id) ||
      typeof project.name !== "string"
    )
      return [];
    const needsKey = project.name.startsWith("enc1:");
    return [
      {
        id: project.id,
        name: needsKey ? "Encrypted project — invite key required" : project.name,
        expiresAt:
          typeof project.expiresAt === "number" && Number.isFinite(project.expiresAt)
            ? project.expiresAt
            : null,
        needsKey,
      },
    ];
  });
}

async function openOnlineProject(projectId: string): Promise<{
  project: OpenProject;
  collaboration: CollaborationState;
}> {
  // Recheck ownership; a renderer-supplied id is never a credential.
  const owned = (await listOnlineProjects()).find(
    (project) => project.id === projectId,
  );
  if (!owned)
    throw new Error(
      "This project is unavailable or does not belong to this installation. Use a valid invite to join it.",
    );
  if (owned.needsKey)
    throw new Error(
      "The encryption key is missing on this computer. Paste your saved complete invite below.",
    );
  // This request also requires the saved encryption key and live server access.
  const state = await cloudRequestJson<CollaborationState>(
    `/api/projects/${encodeURIComponent(projectId)}/share`,
    {},
    undefined,
    cloudRequestTimeoutMs,
    internetCollaborationOrigin,
  );
  const collaboration = await normalizeCloudState(
    projectId,
    state,
    internetCollaborationOrigin,
  );
  markCloudProject(projectId, state.token ?? undefined, internetCollaborationOrigin);
  return { project: cloudProjectFromSummary(owned), collaboration };
}

async function deleteOnlineProject(projectId: string): Promise<void> {
  if (!(await listOnlineProjects()).some((project) => project.id === projectId)) {
    throw new Error("Only your own online projects can be deleted.");
  }
  // Always use the owner's private session and the online service, never an
  // invite token or a renderer-supplied origin. The server rechecks ownership.
  await cloudRequestJson(
    `/api/projects/${encodeURIComponent(projectId)}`,
    { method: "DELETE" },
    undefined,
    cloudRequestTimeoutMs,
    internetCollaborationOrigin,
  );
  forgetCloudShareToken(projectId);
  cloudProjectIds.delete(projectId);
  liveHostedProjectIds.delete(projectId);
  if (storageGet(cloudActiveProjectKey)?.trim() === projectId) {
    storageRemove(cloudActiveProjectKey);
  }
}

function formatSize(bytes: number): string {
  const megabytes = bytes / 1024 / 1024;
  if (megabytes < 1) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${megabytes >= 10 ? Math.round(megabytes) : megabytes.toFixed(1)} MB`;
}

/** Refuses a project too big for collab.latexdo.org, naming its largest files. */
function assertFitsOnline(paths: string[], sizes: number[] | undefined): void {
  if (!Array.isArray(sizes) || sizes.length !== paths.length) return;
  const total = sizes.reduce((sum, size) => sum + (Number(size) || 0), 0);
  // The server counts encrypted files, a few bytes larger each.
  if (total + paths.length * encryptedFileOverheadBytes <= maxInternetProjectBytes)
    return;
  const largest = paths
    .map((relativePath, index) => ({ relativePath, size: Number(sizes[index]) || 0 }))
    .sort((a, b) => b.size - a.size)
    .slice(0, 3)
    .filter((file) => file.size > 0)
    .map((file) => `${file.relativePath} (${formatSize(file.size)})`);
  throw new Error(
    `This project is ${formatSize(total)}. Shared projects can be up to ${formatSize(maxInternetProjectBytes)}. Largest files: ${largest.join(", ")}.`,
  );
}

async function uploadLocalProjectToCloud(
  localProjectId: string,
  folderName?: string,
  origin = collaborationApiBaseUrl,
): Promise<OpenProject> {
  const tree = (await ipcRenderer.invoke("project:list", localProjectId, {
    maxDepth: 50,
    maxEntries: 2_000,
  })) as ProjectEntry[];
  if (projectTreeWasLimited(tree)) {
    throw new Error("The local project tree exceeds the cloud upload scan limit.");
  }
  const fileEntries = flattenProjectEntries(tree).filter(
    (entry) => entry.type === "file",
  );
  const hosted = origin === localHostOrigin;
  const internet = origin === internetCollaborationOrigin;
  const maxFiles = internet
    ? maxInternetProjectFiles
    : hosted
      ? maxHostedProjectFiles
      : maxCloudProjectFiles;
  const maxFileBytes = internet
    ? maxInternetTextBytes
    : hosted
      ? maxHostedFileBytes
      : maxCloudFileBytes;
  const maxProjectBytes = internet
    ? maxInternetProjectBytes
    : hosted
      ? maxHostedProjectBytes
      : maxCloudProjectBytes;
  const where = hosted || internet ? "Shared projects" : "Cloud projects";
  if (fileEntries.length > maxFiles) {
    throw new Error(`${where} are limited to ${maxFiles} files.`);
  }
  if (internet) {
    // Checked before anything is uploaded: a project over the limit must not
    // leave a half-uploaded copy online.
    assertFitsOnline(
      fileEntries.map((entry) => entry.relativePath),
      (await ipcRenderer.invoke(
        "project:upload-sizes",
        localProjectId,
        fileEntries.map((entry) => entry.relativePath),
      )) as number[] | undefined,
    );
  }
  const cloudProject = await createCloudProject(folderName, origin);

  const projectPath = `/api/projects/${encodeURIComponent(cloudProject.id)}`;
  let totalBytes = 0;
  const countBytes = (relativePath: string, bytes: number, limit: number) => {
    if (bytes > limit) {
      throw new Error(
        `${relativePath} is larger than ${limit / 1024 / 1024} MB, the most ${hosted || internet ? "sharing" : "the cloud"} accepts for one file.`,
      );
    }
    totalBytes += bytes;
    if (totalBytes > maxProjectBytes) {
      throw new Error(`${where} are limited to ${maxProjectBytes / 1024 / 1024} MB.`);
    }
  };
  for (const entry of fileEntries) {
    let content: string | null;
    try {
      content = (await ipcRenderer.invoke(
        "file:read",
        localProjectId,
        entry.relativePath,
      )) as string;
    } catch {
      content = null;
    }
    if (content !== null) {
      countBytes(entry.relativePath, content.length, maxFileBytes);
      await cloudRequestJson(
        `${projectPath}/files/content?${filePathQuery(entry.relativePath)}`,
        { method: "PUT", body: JSON.stringify({ content }) },
        undefined,
        cloudUploadTimeoutMs,
      );
      continue;
    }
    // Figures, PDFs and data travel as files (a legacy cloud server has no
    // file storage and only receives text).
    if (!internet && !hosted) {
      console.warn(`Skipping non-text file while sharing: ${entry.relativePath}`);
      continue;
    }
    const file = (await ipcRenderer.invoke(
      "file:read-cloud-upload",
      localProjectId,
      entry.relativePath,
    )) as { contentBase64: string; size: number };
    countBytes(
      entry.relativePath,
      file.size,
      internet ? maxInternetBinaryBytes : maxHostedFileBytes,
    );
    await cloudRequestJson(
      `${projectPath}/files/binary?${filePathQuery(entry.relativePath)}`,
      { method: "PUT", body: JSON.stringify({ base64: file.contentBase64 }) },
      undefined,
      cloudUploadTimeoutMs,
    );
  }

  return cloudProject;
}

interface ExternalShareFile {
  sourcePath: string;
  relativePath: string;
  content?: string;
  base64?: string;
}

/** Adds dropped or chosen files to a shared project, keeping folders. */
async function uploadExternalFiles(
  projectId: string,
  destinationDirectory: string,
  files: ExternalShareFile[],
): Promise<ImportedProjectEntry[]> {
  const projectPath = `/api/projects/${encodeURIComponent(projectId)}`;
  const token = cloudShareTokenForProject(projectId);
  const prefix = destinationDirectory.replace(/^\/+|\/+$/g, "");
  const imported: ImportedProjectEntry[] = [];
  for (const file of files) {
    const relativePath = prefix ? `${prefix}/${file.relativePath}` : file.relativePath;
    await cloudRequestJson(
      typeof file.content === "string"
        ? `${projectPath}/files/content?${filePathQuery(relativePath)}`
        : `${projectPath}/files/binary?${filePathQuery(relativePath)}`,
      {
        method: "PUT",
        body: JSON.stringify(
          typeof file.content === "string"
            ? { content: file.content }
            : { base64: file.base64 ?? "" },
        ),
      },
      token,
      cloudUploadTimeoutMs,
    );
    imported.push({ sourcePath: file.sourcePath, relativePath, type: "file" });
  }
  return imported;
}

/** A figure or PDF of a shared project, as bytes. */
async function readCloudAsset(
  projectId: string,
  relativePath: string,
): Promise<Uint8Array> {
  const projectPath = `/api/projects/${encodeURIComponent(projectId)}`;
  const token = cloudShareTokenForProject(projectId);
  try {
    const body = await cloudRequestJson<{ base64: string }>(
      `${projectPath}/files/binary?${filePathQuery(relativePath)}`,
      {},
      token,
      cloudUploadTimeoutMs,
    );
    return Uint8Array.from(atob(body.base64), (character) => character.charCodeAt(0));
  } catch (error) {
    if (!(error instanceof CloudApiError) || error.status !== 404) throw error;
    // A self-hosted server without binary files: text assets only (SVG).
    const body = await cloudRequestJson<{ content: string }>(
      `${projectPath}/files/content?${filePathQuery(relativePath)}`,
      {},
      token,
    );
    return new TextEncoder().encode(body.content);
  }
}

async function importCloudDocument(
  _projectId: string,
  kind: "docx" | "markdown" | "pdf",
): Promise<DocxImportResult | MarkdownImportResult | PdfImportResult | null> {
  const label = kind === "docx" ? "DOCX" : kind === "pdf" ? "PDF" : "Markdown";
  throw new Error(
    `${label} import is not available for shared cloud projects. Open a local folder to import documents.`,
  );
}

type CloudProjectFile = { relativePath: string; content?: string; base64?: string };

/** Every file of an online project, figures included when the server has them. */
async function fetchCloudProjectFiles(
  projectId: string,
  signal?: AbortSignal,
): Promise<CloudProjectFile[]> {
  const token = cloudShareTokenForProject(projectId);
  const projectPath = `/api/projects/${encodeURIComponent(projectId)}`;
  try {
    // One request for the whole project, figures included.
    return (
      await cloudRequestJson<{ files: CloudProjectFile[] }>(
        `${projectPath}/files/bundle`,
        { signal },
        token,
        cloudCompileTimeoutMs,
      )
    ).files;
  } catch (error) {
    if (!(error instanceof CloudApiError) || error.status !== 404) throw error;
  }
  // A server without bundles (self-hosted): fetch the text files one by one.
  const entries = flattenProjectEntries(
    await cloudRequestJson<ProjectEntry[]>(`${projectPath}/files`, { signal }, token),
  );
  const files: CloudProjectFile[] = [];
  for (const entry of entries) {
    if (entry.type !== "file") continue;
    const body = await cloudRequestJson<{ content: string }>(
      `${projectPath}/files/content?${filePathQuery(entry.relativePath)}`,
      { signal },
      token,
      cloudCompileTimeoutMs,
    );
    files.push({ relativePath: entry.relativePath, content: body.content });
  }
  return files;
}

async function compileCloudProject(request: CompileRequest): Promise<CompileResult> {
  cloudCompileControllers.get(request.projectId)?.abort();
  const controller = new AbortController();
  cloudCompileControllers.set(request.projectId, controller);
  try {
    const files = await fetchCloudProjectFiles(request.projectId, controller.signal);

    return (await ipcRenderer.invoke("latex:compile-cloud", {
      projectId: request.projectId,
      rootFile: request.rootFile,
      engine: request.engine,
      stamp: request.stamp,
      files,
    })) as CompileResult;
  } finally {
    if (cloudCompileControllers.get(request.projectId) === controller) {
      cloudCompileControllers.delete(request.projectId);
    }
  }
}

function cloudUnsupportedCompile(request: CompileRequest): CompileResult {
  return {
    ok: false,
    durationMs: 0,
    output:
      "This is a cloud collaboration project. Local desktop compilation is available for folders opened from disk.",
    diagnostics: [
      {
        file: request.rootFile,
        line: 1,
        column: 1,
        severity: "warning",
        message: "Cloud collaboration project is open.",
        detail:
          "Save a local copy or open a local folder to run the desktop TeX engine.",
        source: "latex",
      },
    ],
    error: "Local compilation is not available for cloud collaboration projects.",
  };
}

// Shown wherever Git is used in a shared project: it says what to do, not
// only what is missing.
const gitInSharedCopyMessage =
  "Git works in your own folder. You are in the shared copy of this project: open Share and choose Back to my folder (or Stop sharing) to use Git again.";

function emptyCloudGitStatus(): GitStatusSummary {
  return {
    isRepo: false,
    branch: null,
    entries: [],
    error: gitInSharedCopyMessage,
  };
}

let nextPeerSocketId = 1;
const peerSocketListeners = new Map<
  number,
  (payload: {
    type?: unknown;
    data?: unknown;
    code?: unknown;
    reason?: unknown;
  }) => void
>();
let peerSocketEventsBound = false;
// Bound on first use so a window that never collaborates carries no listener.
function bindPeerSocketEvents(): void {
  if (peerSocketEventsBound) return;
  peerSocketEventsBound = true;
  ipcRenderer.on("peer:socket-event", (_event, payload: unknown) => {
    if (!payload || typeof payload !== "object") return;
    const event = payload as { id?: unknown; type?: unknown };
    if (typeof event.id === "number") peerSocketListeners.get(event.id)?.(event);
  });
}

const api = {
  runtime: "desktop",
  startWithEmptyWorkspace: process.argv.includes("--latexdo-empty-workspace"),
  hostsProjectsLocally,
  reportRendererIssue: (payload: RendererDiagnosticPayload): Promise<void> =>
    ipcRenderer.invoke("app:renderer-diagnostic", payload),
  /** Problems waiting for the person to send, file on GitHub or dismiss. */
  getCrashReports: (): Promise<CrashReportSettings> =>
    ipcRenderer.invoke("crash-reports:settings"),
  setCrashReportMode: (mode: CrashReportMode): Promise<CrashReportSettings> =>
    ipcRenderer.invoke("crash-reports:set-mode", mode),
  sendCrashReport: (id: string, note?: string): Promise<CrashReportSendResult> =>
    ipcRenderer.invoke("crash-reports:send", id, note),
  openCrashReportIssue: (id: string, note?: string): Promise<void> =>
    ipcRenderer.invoke("crash-reports:open-github", id, note),
  dismissCrashReport: (id: string): Promise<void> =>
    ipcRenderer.invoke("crash-reports:dismiss", id),
  onCrashReportsChanged: (callback: () => void) => {
    const listener = (): void => callback();
    ipcRenderer.on("crash-reports:changed", listener);
    return () => {
      ipcRenderer.removeListener("crash-reports:changed", listener);
    };
  },
  openProject: (): Promise<OpenProject | null> => ipcRenderer.invoke("project:open"),
  listLocalProjects: (): Promise<
    Array<{
      rootPath: string;
      name: string;
      lastOpened: number | null;
      available: boolean;
    }>
  > => ipcRenderer.invoke("project:list-local"),
  openLocalProject: (rootPath: string): Promise<OpenProject | null> =>
    ipcRenderer.invoke("project:open-local", rootPath),
  forgetLocalProject: (rootPath: string): Promise<void> =>
    ipcRenderer.invoke("project:forget-local", rootPath),
  reopenLastProject: (): Promise<OpenProject | null> =>
    ipcRenderer.invoke("project:reopen-last"),
  restoreCloudProject,
  listOnlineProjects,
  openOnlineProject,
  deleteOnlineProject,
  rememberActiveProject: (projectId: string): void => {
    if (isCloudProject(projectId)) storageSet(cloudActiveProjectKey, projectId);
    else storageRemove(cloudActiveProjectKey);
  },
  createProject: (options?: CreateProjectOptions): Promise<OpenProject | null> =>
    options === undefined
      ? ipcRenderer.invoke("project:create")
      : ipcRenderer.invoke("project:create", options),
  importOverleafProject: (gitUrl: string): Promise<OpenProject | null> =>
    ipcRenderer.invoke("provider:import-overleaf-project", gitUrl),
  createResearchSpace: (): Promise<OpenProject | null> =>
    ipcRenderer.invoke("research-space:create"),
  saveResearchSpaceAs: async (
    projectId: string,
    projectName = "",
  ): Promise<OpenProject | null> => {
    if (!isCloudProject(projectId)) {
      return ipcRenderer.invoke("research-space:save-as", projectId);
    }
    // The online copy is downloaded and saved into a folder on this computer.
    const files = await fetchCloudProjectFiles(projectId);
    return ipcRenderer.invoke("research-space:save-as-cloud", projectName, files);
  },
  openDroppedFolders: (
    paths: string[],
    projectId: string | null,
    disposition: "space" | "window",
  ): Promise<OpenProject | null> =>
    ipcRenderer.invoke(
      "project:open-dropped-folders",
      paths,
      projectId && !isCloudProject(projectId) ? projectId : null,
      disposition,
    ),
  addFolderToResearchSpace: async (projectId: string): Promise<OpenProject | null> => {
    if (isCloudProject(projectId)) {
      throw new Error(
        "This is the online copy. Use Save as Research Space first, then add folders.",
      );
    }
    return ipcRenderer.invoke("research-space:add-folder", projectId);
  },
  listProject: (
    projectId: string,
    options?: ProjectListOptions,
  ): Promise<ProjectEntry[]> =>
    isCloudProject(projectId)
      ? cloudRequestJson<ProjectEntry[]>(
          `/api/projects/${encodeURIComponent(projectId)}/files`,
          {},
          cloudShareTokenForProject(projectId),
        )
      : options === undefined
        ? ipcRenderer.invoke("project:list", projectId)
        : ipcRenderer.invoke("project:list", projectId, options),
  readFile: (projectId: string, relativePath: string): Promise<string> =>
    isCloudProject(projectId)
      ? cloudRequestJson<{ content: string }>(
          `/api/projects/${encodeURIComponent(projectId)}/files/content?${filePathQuery(relativePath)}`,
          {},
          cloudShareTokenForProject(projectId),
        ).then((body) => body.content)
      : isSafeDesktopProjectId(projectId) && isSafeDesktopRelativePath(relativePath)
        ? ipcRenderer.invoke("file:read", projectId, relativePath)
        : invalidDesktopApiInput("readFile"),
  readAsset: (projectId: string, relativePath: string): Promise<Uint8Array> =>
    isCloudProject(projectId)
      ? readCloudAsset(projectId, relativePath)
      : isSafeDesktopProjectId(projectId) &&
          isSafeDesktopRelativePath(relativePath, desktopAssetFileExtensions)
        ? ipcRenderer.invoke("asset:read", projectId, relativePath)
        : invalidDesktopApiInput("readAsset"),
  writeFile: (
    projectId: string,
    relativePath: string,
    content: string,
  ): Promise<void> =>
    isCloudProject(projectId)
      ? cloudRequestJson<void>(
          `/api/projects/${encodeURIComponent(projectId)}/files/content?${filePathQuery(relativePath)}`,
          {
            method: "PUT",
            body: JSON.stringify({ content }),
          },
          cloudShareTokenForProject(projectId),
        )
      : ipcRenderer.invoke("file:write", projectId, relativePath, content),
  fileExists: (projectId: string, relativePath: string): Promise<boolean> =>
    isCloudProject(projectId)
      ? cloudRequestJson<{ exists: boolean }>(
          `/api/projects/${encodeURIComponent(projectId)}/files/exists?${filePathQuery(relativePath)}`,
          {},
          cloudShareTokenForProject(projectId),
        ).then((body) => body.exists)
      : isSafeDesktopProjectId(projectId) && isSafeDesktopRelativePath(relativePath)
        ? ipcRenderer.invoke("file:exists", projectId, relativePath)
        : Promise.resolve(false),
  createFile: (projectId: string, relativePath: string): Promise<string> =>
    isCloudProject(projectId)
      ? cloudRequestJson<{ relativePath: string }>(
          `/api/projects/${encodeURIComponent(projectId)}/files`,
          {
            method: "POST",
            body: JSON.stringify({ relativePath, type: "file" }),
          },
          cloudShareTokenForProject(projectId),
        ).then((body) => body.relativePath)
      : ipcRenderer.invoke("file:create", projectId, relativePath),
  createFolder: (projectId: string, relativePath: string): Promise<string> =>
    isCloudProject(projectId)
      ? cloudRequestJson<{ relativePath: string }>(
          `/api/projects/${encodeURIComponent(projectId)}/files`,
          {
            method: "POST",
            body: JSON.stringify({ relativePath, type: "directory" }),
          },
          cloudShareTokenForProject(projectId),
        ).then((body) => body.relativePath)
      : ipcRenderer.invoke("folder:create", projectId, relativePath),
  getDroppedFilePaths: (files: File[]): string[] =>
    files.map((file) => webUtils.getPathForFile(file)).filter(Boolean),
  importExternalFiles: (
    projectId: string,
    destinationDirectory: string,
    filePaths: string[],
  ): Promise<ImportedProjectEntry[]> =>
    isCloudProject(projectId)
      ? ipcRenderer
          .invoke("file:read-external-for-share", filePaths)
          .then((files) =>
            uploadExternalFiles(
              projectId,
              destinationDirectory,
              files as ExternalShareFile[],
            ),
          )
      : ipcRenderer.invoke(
          "file:import-external",
          projectId,
          destinationDirectory,
          filePaths,
        ),
  chooseImportExternalFiles: (
    projectId: string,
    destinationDirectory: string,
  ): Promise<ImportedProjectEntry[]> =>
    isCloudProject(projectId)
      ? ipcRenderer
          .invoke("file:choose-external-for-share")
          .then((files) =>
            uploadExternalFiles(
              projectId,
              destinationDirectory,
              files as ExternalShareFile[],
            ),
          )
      : ipcRenderer.invoke(
          "file:choose-import-external",
          projectId,
          destinationDirectory,
        ),
  importDocx: (projectId?: string): Promise<DocxImportResult | null> =>
    projectId && isCloudProject(projectId)
      ? (importCloudDocument(projectId, "docx") as Promise<DocxImportResult | null>)
      : ipcRenderer.invoke("docx:import", projectId ?? ""),
  importMarkdown: (projectId?: string): Promise<MarkdownImportResult | null> =>
    projectId && isCloudProject(projectId)
      ? (importCloudDocument(
          projectId,
          "markdown",
        ) as Promise<MarkdownImportResult | null>)
      : ipcRenderer.invoke("markdown:import", projectId ?? ""),
  importPdf: (projectId?: string): Promise<PdfImportResult | null> =>
    projectId && isCloudProject(projectId)
      ? (importCloudDocument(projectId, "pdf") as Promise<PdfImportResult | null>)
      : ipcRenderer.invoke("pdf:import", projectId ?? ""),
  moveEntry: (
    projectId: string,
    fromRelativePath: string,
    toRelativePath: string,
  ): Promise<string> =>
    isCloudProject(projectId)
      ? cloudRequestJson<{ relativePath: string }>(
          `/api/projects/${encodeURIComponent(projectId)}/files/move`,
          {
            method: "POST",
            body: JSON.stringify({ fromRelativePath, toRelativePath }),
          },
          cloudShareTokenForProject(projectId),
        ).then((body) => body.relativePath)
      : ipcRenderer.invoke("entry:move", projectId, fromRelativePath, toRelativePath),
  copyEntry: (
    projectId: string,
    fromRelativePath: string,
    toRelativePath: string,
  ): Promise<string> =>
    isCloudProject(projectId)
      ? cloudRequestJson<{ relativePath: string }>(
          `/api/projects/${encodeURIComponent(projectId)}/files/copy`,
          {
            method: "POST",
            body: JSON.stringify({ fromRelativePath, toRelativePath }),
          },
          cloudShareTokenForProject(projectId),
        ).then((body) => body.relativePath)
      : ipcRenderer.invoke("entry:copy", projectId, fromRelativePath, toRelativePath),
  trashEntry: (projectId: string, relativePath: string): Promise<void> =>
    isCloudProject(projectId)
      ? cloudRequestJson<void>(
          `/api/projects/${encodeURIComponent(projectId)}/files?${filePathQuery(relativePath)}`,
          { method: "DELETE" },
          cloudShareTokenForProject(projectId),
        )
      : ipcRenderer.invoke("entry:trash", projectId, relativePath),
  getGitStatus: (projectId: string): Promise<GitStatusSummary> =>
    isCloudProject(projectId)
      ? Promise.resolve(emptyCloudGitStatus())
      : ipcRenderer.invoke("git:status", projectId),
  getCollaborationState: async (projectId: string): Promise<CollaborationState> => {
    if (!isCloudProject(projectId)) {
      return {
        enabled: false,
        users: [],
      };
    }

    const token = cloudShareTokenForProject(projectId);
    if (token) {
      return cloudRequestJson<CollaborationState>(
        `/api/shares/${encodeURIComponent(token)}/presence`,
        {
          method: "POST",
          body: JSON.stringify({ currentFile: null }),
        },
        token,
      ).then((state) => normalizeCloudState(projectId, state));
    }

    return cloudRequestJson<CollaborationState>(
      `/api/projects/${encodeURIComponent(projectId)}/share`,
    ).then((state) => normalizeCloudState(projectId, state));
  },
  createCollaborationLink: async (
    projectId: string,
    options?: StartCollaborationOptions,
  ): Promise<CollaborationState> => {
    const hostedAlready =
      isCloudProject(projectId) && cloudOriginForProject(projectId) === localHostOrigin;
    if (isCloudProject(projectId) && !hostedAlready) {
      return cloudCreateShare(projectId);
    }
    // Over the internet, a project lives on LatexDo's always-on server: it
    // stays online and its invite keeps working when this computer is off.
    if (
      hostsProjectsLocally &&
      options?.mode !== "local" &&
      internetCollaborationOrigin
    ) {
      let sourceProjectId = projectId;
      if (hostedAlready) {
        const folder = (await ipcRenderer.invoke(
          "peer:host-open-folder",
          projectId,
        )) as OpenProject | null;
        if (!folder) {
          throw new Error("Open your folder (Back to my folder) and share it again.");
        }
        sourceProjectId = folder.id;
      }
      const cloudProject = await uploadLocalProjectToCloud(
        sourceProjectId,
        options?.projectName,
        internetCollaborationOrigin,
      );
      await ipcRenderer.invoke(
        "peer:host-register-project",
        cloudProject.id,
        sourceProjectId,
        options?.projectName ?? "",
      );
      return cloudCreateShare(cloudProject.id);
    }
    if (!hostedAlready && !hostsProjectsLocally) {
      const cloudProject = await uploadLocalProjectToCloud(
        projectId,
        options?.projectName,
      );
      return cloudCreateShare(cloudProject.id);
    }

    // Share from this computer. The main process queues the server start ahead
    // of the requests below, so the internet link can come up in the background
    // while the project is copied; its progress arrives through
    // onHostSharingChanged.
    const mode = options?.mode === "local" ? "local" : "internet";
    const starting = ipcRenderer.invoke("peer:host-start", mode) as Promise<unknown>;
    if (mode === "local") {
      await starting.catch((error: unknown) => {
        throw new Error(ipcErrorMessage(error));
      });
    } else {
      void starting.catch(() => undefined);
    }
    let sharedProjectId = projectId;
    if (!hostedAlready) {
      const hostedProject = await uploadLocalProjectToCloud(
        projectId,
        options?.projectName,
        localHostOrigin,
      );
      await ipcRenderer.invoke(
        "peer:host-register-project",
        hostedProject.id,
        projectId,
        options?.projectName ?? "",
      );
      sharedProjectId = hostedProject.id;
    }
    liveHostedProjectIds.add(sharedProjectId);
    return cloudCreateShare(sharedProjectId);
  },
  stopCollaboration: async (projectId: string): Promise<CollaborationState> => {
    if (!isCloudProject(projectId)) {
      return { enabled: false, users: [] };
    }
    const state = await cloudRequestJson<CollaborationState>(
      `/api/projects/${encodeURIComponent(projectId)}/share`,
      { method: "DELETE" },
      cloudShareTokenForProject(projectId),
    );
    forgetCloudShareToken(projectId);
    liveHostedProjectIds.delete(projectId);
    if (
      cloudOriginForProject(projectId) === localHostOrigin &&
      liveHostedProjectIds.size === 0
    ) {
      await ipcRenderer.invoke("peer:host-stop");
    }
    return normalizeCloudState(projectId, { ...state, token: undefined });
  },
  /**
   * Deletes the owner's shared copy from the server once sharing stops, so
   * nothing of the project stays online. Call it after the copy's edits are
   * saved back to the folder it came from.
   */
  deleteSharedProject: async (projectId: string): Promise<void> => {
    if (!isCloudProject(projectId)) return;
    const local = cloudOriginForProject(projectId) === localHostOrigin;
    try {
      await cloudRequestJson(
        `/api/projects/${encodeURIComponent(projectId)}`,
        { method: "DELETE" },
        cloudShareTokenForProject(projectId),
      );
    } catch (error) {
      // A copy on this computer is removed below even when its server is off.
      if (!local && !(error instanceof CloudApiError && error.status === 404)) {
        throw error;
      }
    }
    await ipcRenderer.invoke("peer:forget-shared-project", projectId);
    forgetCloudShareToken(projectId);
    cloudProjectIds.delete(projectId);
    liveHostedProjectIds.delete(projectId);
    if (storageGet(cloudActiveProjectKey)?.trim() === projectId) {
      storageRemove(cloudActiveProjectKey);
    }
  },
  setCollaborationApproval: async (
    projectId: string,
    requireApproval: boolean,
  ): Promise<CollaborationState> => {
    const token = cloudShareTokenForProject(projectId);
    if (!isCloudProject(projectId) || !token) {
      throw new Error("This project has not been shared yet");
    }
    return cloudRequestJson<CollaborationState>(
      `/api/shares/${encodeURIComponent(token)}/approval`,
      { method: "PUT", body: JSON.stringify({ requireApproval }) },
      token,
    ).then((state) => normalizeCloudState(projectId, state));
  },
  resolveCollaborationRequest: async (
    projectId: string,
    clientId: string,
    approve: boolean,
  ): Promise<CollaborationState> => {
    const token = cloudShareTokenForProject(projectId);
    if (!isCloudProject(projectId) || !token) {
      throw new Error("This project has not been shared yet");
    }
    return cloudRequestJson<CollaborationState>(
      `/api/shares/${encodeURIComponent(token)}/pending/${encodeURIComponent(clientId)}`,
      {
        method: "POST",
        body: JSON.stringify({ action: approve ? "approve" : "deny" }),
      },
      token,
    ).then((state) => normalizeCloudState(projectId, state));
  },
  /**
   * Writes the shared copy back into the folder it was shared from. Asks
   * first unless `ask` is false, as when sharing stops and the edits simply
   * come home.
   */
  saveSharedProjectToFolder: async (
    projectId: string,
    options: { ask?: boolean } = {},
  ): Promise<SaveSharedProjectResult> => {
    const ask = options.ask !== false;
    if (cloudOriginForProject(projectId) !== internetCollaborationOrigin) {
      return ipcRenderer.invoke("peer:host-save-project", projectId, ask);
    }
    // Download the shared copy, then write it into the folder it came from.
    const bundle = await cloudRequestJson<{
      files: { relativePath: string; content?: string; base64?: string }[];
    }>(
      `/api/projects/${encodeURIComponent(projectId)}/files/bundle`,
      {},
      cloudShareTokenForProject(projectId),
      cloudCompileTimeoutMs,
    );
    return ipcRenderer.invoke("peer:cloud-save-project", projectId, bundle.files, ask);
  },
  /**
   * File → Export Shared Project: saves every file of a shared project into a
   * new folder the person chooses. Owners and guests alike; a local folder is
   * already on the computer and is left alone.
   */
  exportSharedProject: async (
    projectId: string,
    projectName: string,
  ): Promise<ExportSharedProjectResult> => {
    if (!isCloudProject(projectId)) return { exported: false, notShared: true };
    // The same bundle Save to my folder downloads: decrypted on the way in.
    const bundle = await cloudRequestJson<{
      files: { relativePath: string; content?: string; base64?: string }[];
    }>(
      `/api/projects/${encodeURIComponent(projectId)}/files/bundle`,
      {},
      cloudShareTokenForProject(projectId),
      cloudCompileTimeoutMs,
    );
    return ipcRenderer.invoke("peer:export-project", projectName, bundle.files);
  },
  openSharedProjectFolder: (projectId: string): Promise<OpenProject | null> =>
    ipcRenderer.invoke("peer:host-open-folder", projectId),
  onHostSharingChanged: (callback: (status: HostSharingStatus) => void) => {
    const listener = (_event: unknown, payload: HostSharingStatus) => callback(payload);
    ipcRenderer.on("peer:host-changed", listener);
    return () => {
      ipcRenderer.removeListener("peer:host-changed", listener);
    };
  },
  usesCollaborationBridge,
  /** False for a project shared from someone's own computer. */
  isAlwaysOnServer: (origin: string): boolean => origin === internetCollaborationOrigin,
  // A WebSocket to a host, carried by the main process. Mirrors the small part
  // of the WebSocket API that the collaboration provider uses.
  connectCollaborationSocket: (
    origin: string,
    pathAndQuery: string,
    handlers: {
      onOpen: () => void;
      onMessage: (data: Uint8Array) => void;
      onClose: (code: number, reason: string) => void;
      onError: () => void;
    },
  ): {
    send: (data: Uint8Array) => void;
    close: (code?: number, reason?: string) => void;
  } => {
    bindPeerSocketEvents();
    const socketId = nextPeerSocketId++;
    let finished = false;
    const finish = (code: number, reason: string) => {
      if (finished) return;
      finished = true;
      peerSocketListeners.delete(socketId);
      handlers.onClose(code, reason);
    };
    peerSocketListeners.set(socketId, (payload) => {
      if (payload.type === "open") handlers.onOpen();
      else if (payload.type === "message" && payload.data instanceof Uint8Array) {
        handlers.onMessage(payload.data);
      } else if (payload.type === "error") handlers.onError();
      else if (payload.type === "close") {
        finish(
          typeof payload.code === "number" ? payload.code : 1006,
          typeof payload.reason === "string" ? payload.reason : "",
        );
      }
    });
    const opened = (
      ipcRenderer.invoke(
        "peer:socket-open",
        socketId,
        origin,
        pathAndQuery,
      ) as Promise<unknown>
    ).then(
      () => true,
      () => {
        handlers.onError();
        finish(1006, "");
        return false;
      },
    );
    return {
      send: (data) => {
        if (!finished) ipcRenderer.send("peer:socket-send", socketId, data);
      },
      close: (code, reason) => {
        // Closing must wait for the open to land, or the main process would
        // have no socket to close yet.
        void opened.then((ok) => {
          if (ok) ipcRenderer.send("peer:socket-close", socketId, code, reason);
        });
      },
    };
  },
  rotateCollaborationLink: async (projectId: string): Promise<CollaborationState> => {
    if (!isCloudProject(projectId)) {
      throw new Error("This project has not been shared yet");
    }
    return cloudRotateShare(projectId);
  },
  joinCollaboration: (token: string): Promise<JoinCollaborationResult> =>
    joinCloudShare(token),
  updateCollaborationPresence: async (
    projectId: string,
    currentFile?: string | null,
    active?: boolean,
  ): Promise<CollaborationState> => {
    const token = cloudShareTokenForProject(projectId);
    if (!isCloudProject(projectId) || !token) {
      return {
        enabled: false,
        users: [],
      };
    }

    return cloudRequestJson<CollaborationState>(
      `/api/shares/${encodeURIComponent(token)}/presence`,
      {
        method: "POST",
        body: JSON.stringify({
          currentFile: currentFile ?? null,
          ...(typeof active === "boolean" ? { active } : {}),
        }),
      },
      token,
    ).then((state) => normalizeCloudState(projectId, state));
  },
  getCollaborationPermissions: async (
    projectId: string,
  ): Promise<{
    permissions: CollaboratorPermission[];
    isAdmin: boolean;
    /** True for admins other than the owner, who may hand over their seat. */
    canTransferAdmin?: boolean;
    currentUserRole: CollaboratorRole;
    requireApproval?: boolean;
    pending?: CollaborationJoinRequest[];
  }> => {
    const token = cloudShareTokenForProject(projectId);
    if (!isCloudProject(projectId) || !token) {
      return { permissions: [], isAdmin: false, currentUserRole: "viewer" };
    }

    try {
      const result = await cloudRequestJson<{
        permissions: CollaboratorPermission[];
        isAdmin: boolean;
        canTransferAdmin?: boolean;
        currentUserRole: CollaboratorRole;
        requireApproval?: boolean;
        pending?: CollaborationJoinRequest[];
      }>(`/api/shares/${encodeURIComponent(token)}/permissions`, {}, token);
      return result;
    } catch {
      return { permissions: [], isAdmin: false, currentUserRole: "viewer" };
    }
  },
  updateCollaborationPermission: async (
    projectId: string,
    update: PermissionUpdate,
  ): Promise<CollaboratorPermission> => {
    const token = cloudShareTokenForProject(projectId);
    if (!isCloudProject(projectId) || !token) {
      throw new Error("No share token for this project");
    }

    return cloudRequestJson<CollaboratorPermission>(
      `/api/shares/${encodeURIComponent(token)}/permissions`,
      {
        method: "PUT",
        body: JSON.stringify(update),
      },
      token,
    );
  },
  /** Accepts or declines the admin rights an admin offered this person. */
  answerAdminOffer: async (
    projectId: string,
    accept: boolean,
  ): Promise<{
    permissions: CollaboratorPermission[];
    role: CollaboratorRole | null;
  }> => {
    const token = cloudShareTokenForProject(projectId);
    if (!isCloudProject(projectId) || !token) {
      throw new Error("No share token for this project");
    }
    return cloudRequestJson(
      `/api/shares/${encodeURIComponent(token)}/admin-offer`,
      {
        method: "POST",
        body: JSON.stringify({ action: accept ? "accept" : "decline" }),
      },
      token,
    );
  },
  /** Admins: withdraws the admin rights offered to someone. */
  withdrawAdminOffer: async (projectId: string, clientId: string): Promise<void> => {
    const token = cloudShareTokenForProject(projectId);
    if (!isCloudProject(projectId) || !token) {
      throw new Error("No share token for this project");
    }
    await cloudRequestJson<void>(
      `/api/shares/${encodeURIComponent(token)}/admin-offer/${encodeURIComponent(clientId)}`,
      { method: "DELETE" },
      token,
    );
  },
  removeCollaborator: async (
    projectId: string,
    clientIdToRemove: string,
  ): Promise<void> => {
    const token = cloudShareTokenForProject(projectId);
    if (!isCloudProject(projectId) || !token) {
      throw new Error("No share token for this project");
    }

    await cloudRequestJson<void>(
      `/api/shares/${encodeURIComponent(token)}/collaborators/${encodeURIComponent(clientIdToRemove)}`,
      {
        method: "DELETE",
      },
      token,
    );
  },
  // The shared project's discussion: messages to everyone or one person.
  getDiscussion: (
    projectId: string,
    query: DiscussionQuery = {},
  ): Promise<DiscussionPage> => {
    const token = cloudShareTokenForProject(projectId);
    if (!isCloudProject(projectId) || !token) {
      return Promise.reject(new Error("This project is not shared."));
    }
    const params = new URLSearchParams();
    for (const [name, value] of Object.entries(query)) {
      if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) {
        params.set(name, String(value));
      }
    }
    const search = params.toString();
    return cloudRequestJson<DiscussionPage>(
      `/api/projects/${encodeURIComponent(projectId)}/discussion${search ? `?${search}` : ""}`,
      {},
      token,
    );
  },
  sendDiscussionMessage: (
    projectId: string,
    input: DiscussionMessageInput,
  ): Promise<{ message: DiscussionMessage; seq: number }> => {
    const token = cloudShareTokenForProject(projectId);
    if (!isCloudProject(projectId) || !token) {
      return Promise.reject(new Error("This project is not shared."));
    }
    return cloudRequestJson<{ message: DiscussionMessage; seq: number }>(
      `/api/projects/${encodeURIComponent(projectId)}/discussion`,
      { method: "POST", body: JSON.stringify(input) },
      token,
    );
  },
  /** The shared project's change history, newest first. */
  getProjectHistory: (
    projectId: string,
    query: { before?: number } = {},
  ): Promise<ProjectHistoryPage> => {
    const token = cloudShareTokenForProject(projectId);
    if (!isCloudProject(projectId) || !token) {
      return Promise.reject(new Error("This project is not shared."));
    }
    const search =
      typeof query.before === "number" && Number.isSafeInteger(query.before)
        ? `?before=${query.before}`
        : "";
    return cloudRequestJson<ProjectHistoryPage>(
      `/api/projects/${encodeURIComponent(projectId)}/history${search}`,
      {},
      token,
    );
  },
  /** Records this person's changes in the shared project's history. */
  sendProjectHistory: async (
    projectId: string,
    changes: HistoryChange[],
  ): Promise<void> => {
    const token = cloudShareTokenForProject(projectId);
    if (!isCloudProject(projectId) || !token) {
      throw new Error("This project is not shared.");
    }
    await cloudRequestJson(
      `/api/projects/${encodeURIComponent(projectId)}/history`,
      { method: "POST", body: JSON.stringify({ entries: changes }) },
      token,
    );
  },
  updateDiscussionReceipt: (
    projectId: string,
    update: DiscussionReceiptUpdate,
  ): Promise<{ seq: number }> => {
    const token = cloudShareTokenForProject(projectId);
    if (!isCloudProject(projectId) || !token) {
      return Promise.reject(new Error("This project is not shared."));
    }
    return cloudRequestJson<{ seq: number }>(
      `/api/projects/${encodeURIComponent(projectId)}/discussion/receipts`,
      { method: "POST", body: JSON.stringify(update) },
      token,
    );
  },
  /** This app's collaboration identity, as the server knows it. */
  collaborationClientId: (): string => cloudClientId(),
  /** True for the shared copy of a project (it has a discussion). */
  hasDiscussion: (projectId: string): boolean =>
    isCloudProject(projectId) && Boolean(cloudShareTokenForProject(projectId)),
  isProjectAdmin: async (projectId: string): Promise<boolean> => {
    const token = cloudShareTokenForProject(projectId);
    if (!isCloudProject(projectId) || !token) {
      return false;
    }
    try {
      const result = await cloudRequestJson<{
        isAdmin: boolean;
      }>(`/api/shares/${encodeURIComponent(token)}/permissions`, {}, token);
      return result.isAdmin;
    } catch {
      return false;
    }
  },
  stageGitFile: (projectId: string, relativePath: string): Promise<void> =>
    isCloudProject(projectId)
      ? Promise.reject(new Error(gitInSharedCopyMessage))
      : ipcRenderer.invoke("git:stage", projectId, relativePath),
  unstageGitFile: (projectId: string, relativePath: string): Promise<void> =>
    isCloudProject(projectId)
      ? Promise.reject(new Error(gitInSharedCopyMessage))
      : ipcRenderer.invoke("git:unstage", projectId, relativePath),
  commitGit: (projectId: string, message: string): Promise<void> =>
    isCloudProject(projectId)
      ? Promise.reject(new Error(gitInSharedCopyMessage))
      : ipcRenderer.invoke("git:commit", projectId, message),
  getGitRepositoryInfo: (projectId: string): Promise<GitRepositoryInfo> =>
    isCloudProject(projectId)
      ? Promise.reject(new Error(gitInSharedCopyMessage))
      : ipcRenderer.invoke("git:repository-info", projectId),
  runGitAction: (projectId: string, action: GitAction): Promise<GitActionResult> =>
    isCloudProject(projectId)
      ? Promise.reject(new Error(gitInSharedCopyMessage))
      : ipcRenderer.invoke("git:action", projectId, action),
  /** Named versions of the paper (Git tags), the newest first. */
  listPaperVersions: (projectId: string): Promise<PaperVersion[]> =>
    isCloudProject(projectId)
      ? Promise.reject(new Error(gitInSharedCopyMessage))
      : ipcRenderer.invoke("git:versions", projectId),
  /** Saves a version's files as a .zip; null when the person cancels. */
  exportPaperVersion: (
    projectId: string,
    commit: string,
    name: string,
  ): Promise<string | null> =>
    isCloudProject(projectId)
      ? Promise.reject(new Error(gitInSharedCopyMessage))
      : ipcRenderer.invoke("git:export-version", projectId, commit, name),
  getGitPatch: (
    projectId: string,
    relativePath: string,
    area: "staged" | "changes",
  ): Promise<string> =>
    isCloudProject(projectId)
      ? Promise.reject(new Error(gitInSharedCopyMessage))
      : ipcRenderer.invoke("git:patch", projectId, relativePath, area),
  getGitDiff: (projectId: string, relativePath: string): Promise<GitDiffPreview> =>
    isCloudProject(projectId)
      ? Promise.resolve({
          path: relativePath,
          diff: "Git diff is not available for cloud collaboration projects.",
        })
      : ipcRenderer.invoke("git:diff", projectId, relativePath),
  discardGitFile: (
    projectId: string,
    relativePath: string,
  ): Promise<GitDiscardResult> =>
    isCloudProject(projectId)
      ? Promise.resolve({ discarded: false })
      : ipcRenderer.invoke("git:discard", projectId, relativePath),
  stageAllGit: (projectId: string): Promise<void> =>
    isCloudProject(projectId)
      ? Promise.reject(new Error(gitInSharedCopyMessage))
      : ipcRenderer.invoke("git:stage-all", projectId),
  unstageAllGit: (projectId: string): Promise<void> =>
    isCloudProject(projectId)
      ? Promise.reject(new Error(gitInSharedCopyMessage))
      : ipcRenderer.invoke("git:unstage-all", projectId),
  discardAllGit: (projectId: string): Promise<GitDiscardResult> =>
    isCloudProject(projectId)
      ? Promise.resolve({ discarded: false })
      : ipcRenderer.invoke("git:discard-all", projectId),
  getGitEditorDiff: (
    projectId: string,
    relativePath: string,
    area: "staged" | "changes" = "changes",
  ): Promise<GitDiffSession> =>
    isCloudProject(projectId)
      ? Promise.reject(new Error(gitInSharedCopyMessage))
      : ipcRenderer.invoke("git:editor-diff", projectId, relativePath, area),
  getGitHistory: (
    projectId: string,
    relativePath?: string,
  ): Promise<GitHistorySummary> =>
    isCloudProject(projectId)
      ? Promise.resolve({ scope: "repo", target: null, commits: [] })
      : ipcRenderer.invoke("git:history", projectId, relativePath),
  getGitGraph: (
    projectId: string,
    options: { limit: number; refs: string },
  ): Promise<GitHistorySummary & { hasMore: boolean }> =>
    isCloudProject(projectId)
      ? Promise.resolve({ scope: "repo", target: null, commits: [], hasMore: false })
      : ipcRenderer.invoke("git:graph", projectId, options),
  getGitDiffForCommitMessage: (projectId: string): Promise<string> =>
    isCloudProject(projectId)
      ? Promise.reject(new Error(gitInSharedCopyMessage))
      : ipcRenderer.invoke("git:diff-for-message", projectId),
  getGitCommitDetails: (projectId: string, hash: string): Promise<GitCommitDetails> =>
    isCloudProject(projectId)
      ? Promise.reject(new Error(gitInSharedCopyMessage))
      : ipcRenderer.invoke("git:commit-details", projectId, hash),
  getGitCommitFileDiff: (
    projectId: string,
    relativePath: string,
    hash: string,
    parentHash?: string,
  ): Promise<GitDiffSession> =>
    isCloudProject(projectId)
      ? Promise.reject(new Error(gitInSharedCopyMessage))
      : parentHash === undefined
        ? ipcRenderer.invoke("git:commit-file-diff", projectId, relativePath, hash)
        : ipcRenderer.invoke(
            "git:commit-file-diff",
            projectId,
            relativePath,
            hash,
            parentHash,
          ),
  getGitBlame: (
    projectId: string,
    relativePath: string,
    revision: GitRevisionRef,
  ): Promise<GitBlameLine[]> =>
    isCloudProject(projectId)
      ? Promise.resolve([])
      : ipcRenderer.invoke("git:blame", projectId, relativePath, revision),
  revealGitFile: (projectId: string, relativePath: string): Promise<void> =>
    isCloudProject(projectId)
      ? Promise.reject(
          new Error("Reveal file is not available for cloud collaboration projects."),
        )
      : ipcRenderer.invoke("git:reveal-file", projectId, relativePath),
  onGitChanged: (callback: (event: GitChangedEvent) => void) => {
    const listener = (_event: unknown, payload: GitChangedEvent) => callback(payload);
    ipcRenderer.on("git:changed", listener);
    return () => {
      ipcRenderer.removeListener("git:changed", listener);
    };
  },
  /** The person's own reference library, shared by all their projects. */
  library: {
    snapshot: (): Promise<LibrarySnapshot> => ipcRenderer.invoke("library:snapshot"),
    /** Something changed in the library (here, in another window, or later on). */
    onChanged: (callback: () => void) => {
      const listener = () => callback();
      ipcRenderer.on("library:changed", listener);
      return () => {
        ipcRenderer.removeListener("library:changed", listener);
      };
    },
    /**
     * DOIs, ISBNs, arXiv and PubMed IDs, or links, pasted in any form. It
     * answers once they are saved; a PDF link follows when one is found.
     */
    add: (
      text: string,
      collectionId: string | null,
      /** Here and below: where it goes when no collection says so. */
      libraryId?: string,
    ): Promise<AddOutcome[]> =>
      ipcRenderer.invoke("library:add", text, collectionId, libraryId),
    /** The people an author's name can stand for. */
    findAuthors: (name: string): Promise<AuthorSearch> =>
      ipcRenderer.invoke("library:authors-find", name),
    /**
     * The papers of an ORCID record, an arXiv author, topic or category, a HAL
     * author, a public Zotero group, or a .bib file on the web.
     */
    listSource: (
      text: string,
      kind: SourceKind,
      libraryId?: string,
    ): Promise<SourceListing> =>
      ipcRenderer.invoke("library:source-list", text, kind, libraryId),
    /** Saves entries of such a list, by their place in it. */
    addFromSource: (
      listingId: string,
      indexes: number[],
      collectionId: string | null,
      libraryId?: string,
    ): Promise<ImportResult> =>
      ipcRenderer.invoke(
        "library:source-add",
        listingId,
        indexes,
        collectionId,
        libraryId,
      ),
    create: (collectionId: string | null, libraryId?: string): Promise<string> =>
      ipcRenderer.invoke("library:create", collectionId, libraryId),
    update: (id: string, changes: ItemChanges): Promise<Item> =>
      ipcRenderer.invoke("library:update", id, changes),
    regenerateKey: (id: string): Promise<Item> =>
      ipcRenderer.invoke("library:regenerate-key", id),
    trash: (ids: string[], deleted = true): Promise<void> =>
      ipcRenderer.invoke("library:trash", ids, deleted),
    emptyTrash: (ids: string[] | null = null): Promise<number> =>
      ipcRenderer.invoke("library:empty-trash", ids),
    createLibrary: (name: string): Promise<LibraryInfo> =>
      ipcRenderer.invoke("library:library-create", name),
    renameLibrary: (id: string, name: string): Promise<void> =>
      ipcRenderer.invoke("library:library-rename", id, name),
    /** What is in it moves to the main library. */
    deleteLibrary: (id: string): Promise<void> =>
      ipcRenderer.invoke("library:library-delete", id),
    /** Several items that are one paper become the first; the rest are trashed. */
    mergeItems: (keepId: string, ids: string[]): Promise<Item> =>
      ipcRenderer.invoke("library:items-merge", keepId, ids),
    saveReading: (
      itemId: string,
      attachmentId: string,
      reading: Omit<Reading, "openedAt">,
    ): Promise<void> =>
      ipcRenderer.invoke("library:reading-save", itemId, attachmentId, reading),
    setFinished: (ids: string[], finished: boolean): Promise<void> =>
      ipcRenderer.invoke("library:finished", ids, finished),
    saveAnnotation: (
      itemId: string,
      annotation: Omit<Annotation, "id" | "createdAt" | "modifiedAt"> & { id?: string },
    ): Promise<Annotation> =>
      ipcRenderer.invoke("library:annotation-save", itemId, annotation),
    deleteAnnotation: (itemId: string, annotationId: string): Promise<void> =>
      ipcRenderer.invoke("library:annotation-delete", itemId, annotationId),
    commentsText: (ids: string[], format: CommentFormat): Promise<string> =>
      ipcRenderer.invoke("library:comments-text", ids, format),
    commentsFile: (
      ids: string[],
      format: CommentFormat,
      name: string,
    ): Promise<string | null> =>
      ipcRenderer.invoke("library:comments-file", ids, format, name),
    readPdf: (itemId: string, attachmentId: string): Promise<Uint8Array> =>
      ipcRenderer.invoke("library:pdf-read", itemId, attachmentId),
    /** Looks for the published record of an item; changes nothing. */
    matchOnline: (itemId: string, facts: PdfFacts): Promise<PaperMatch | null> =>
      ipcRenderer.invoke("library:pdf-match", itemId, facts),
    writePdfInfo: (itemId: string, attachmentId: string): Promise<void> =>
      ipcRenderer.invoke("library:pdf-write-info", itemId, attachmentId),
    /** Opens the file dialog, or takes PDFs dropped on the window. */
    importPdfs: (
      dropped: File[] | null,
      collectionId: string | null,
      libraryId?: string,
    ): Promise<PdfImport[]> =>
      ipcRenderer.invoke(
        "library:pdf-import",
        dropped?.map((file) => webUtils.getPathForFile(file)).filter(Boolean) ?? null,
        collectionId,
        libraryId,
      ),
    createCollection: (
      name: string,
      parentId: string | null,
      libraryId?: string,
    ): Promise<Collection> =>
      ipcRenderer.invoke("library:collection-create", name, parentId, libraryId),
    renameCollection: (id: string, name: string): Promise<void> =>
      ipcRenderer.invoke("library:collection-rename", id, name),
    deleteCollection: (id: string): Promise<void> =>
      ipcRenderer.invoke("library:collection-delete", id),
    addToCollection: (ids: string[], collectionId: string): Promise<void> =>
      ipcRenderer.invoke("library:collection-add", ids, collectionId),
    removeFromCollection: (ids: string[], collectionId: string): Promise<void> =>
      ipcRenderer.invoke("library:collection-remove", ids, collectionId),
    /** Puts a folder inside another one, or (null) at the top level. */
    moveCollection: (
      id: string,
      parentId: string | null,
      libraryId?: string,
    ): Promise<void> =>
      ipcRenderer.invoke("library:collection-move", id, parentId, libraryId),
    /**
     * Files items in folders, taking them out of `from` first: a folder with
     * its subfolders, "all" folders, or (null) none.
     */
    fileItems: (moves: ItemMove[], from: string | null): Promise<void> =>
      ipcRenderer.invoke("library:items-file", moves, from),
    findPdf: (itemId: string): Promise<FindPdfResult> =>
      ipcRenderer.invoke("library:pdf-find", itemId),
    /** Resolves to the id of the attachment with the copy. */
    keepPdfCopy: (itemId: string, attachmentId: string): Promise<string> =>
      ipcRenderer.invoke("library:pdf-keep", itemId, attachmentId),
    addPdfLink: (itemId: string, url: string): Promise<void> =>
      ipcRenderer.invoke("library:pdf-link", itemId, url),
    /** Opens the file dialog, or takes files dropped on the window. */
    attachFiles: (
      itemId: string,
      kind: "stored" | "file",
      dropped: File[] | null = null,
    ): Promise<number> =>
      ipcRenderer.invoke(
        "library:pdf-attach",
        itemId,
        kind,
        dropped?.map((file) => webUtils.getPathForFile(file)).filter(Boolean) ?? null,
      ),
    removeAttachment: (itemId: string, attachmentId: string): Promise<void> =>
      ipcRenderer.invoke("library:pdf-remove", itemId, attachmentId),
    openAttachment: (itemId: string, attachmentId: string): Promise<void> =>
      ipcRenderer.invoke("library:pdf-open", itemId, attachmentId),
    revealAttachment: (itemId: string, attachmentId: string): Promise<void> =>
      ipcRenderer.invoke("library:pdf-reveal", itemId, attachmentId),
    exportText: (ids: string[] | null, format: ExportFormat): Promise<string> =>
      ipcRenderer.invoke("library:export-text", ids, format),
    exportFile: (
      ids: string[] | null,
      format: ExportFormat,
      name?: string,
    ): Promise<string | null> =>
      ipcRenderer.invoke("library:export-file", ids, format, name),
    /** Asks where, and makes a new folder there; null when it is cancelled. */
    exportFolder: (
      ids: string[],
      options: ExportFolderOptions,
      name: string,
    ): Promise<ExportFolderResult | null> =>
      ipcRenderer.invoke("library:export-folder", ids, options, name),
    importFile: (
      collectionId: string | null,
      libraryId?: string,
    ): Promise<ImportResult | null> =>
      ipcRenderer.invoke("library:import-file", collectionId, libraryId),
    importText: (
      text: string,
      collectionId: string | null,
      libraryId?: string,
    ): Promise<ImportResult> =>
      ipcRenderer.invoke("library:import-text", text, collectionId, libraryId),
    getSettings: (): Promise<LibrarySettingsState> =>
      ipcRenderer.invoke("library:settings-get"),
    saveSettings: (settings: LibrarySettings): Promise<LibrarySettingsState> =>
      ipcRenderer.invoke("library:settings-save", settings),
    openFolder: (): Promise<void> => ipcRenderer.invoke("library:open-folder"),
  },
  /** Shows the number of unread discussion messages on the app icon. */
  setUnreadBadge: (count: number): Promise<void> =>
    ipcRenderer.invoke("app:set-unread-badge", count),
  /** Shows this PNG (a data URL) as the app icon while LatexDo runs; null for its own. */
  setAppIcon: (picture: string | null): Promise<void> =>
    ipcRenderer.invoke("app:set-icon", picture),
  /** Keeps the computer awake, and asks before closing ends the work. */
  setNightShift: (working: boolean): Promise<void> =>
    ipcRenderer.invoke("app:night-shift", working),
  /** A save failed, so the window stays open: the quit it was part of is off. */
  closeCancelled: (): Promise<void> => ipcRenderer.invoke("app:close-cancelled"),
  /**
   * Closes the window once everything is saved. A page that closes itself is gone
   * at once, and a reload that waited for the save would never come.
   */
  finishClose: (): Promise<void> => ipcRenderer.invoke("app:close-finished"),
  /** A page may not navigate by itself here, not even to where it already is. */
  reloadWindow: (): Promise<void> => ipcRenderer.invoke("app:reload-window"),
  checkForUpdates: (): Promise<UpdateCheckResult> =>
    ipcRenderer.invoke("app:check-updates"),
  updateNow: (): Promise<UpdateInstallResult> => ipcRenderer.invoke("app:update-now"),
  lastUpdateStatus: (): Promise<UpdateAttemptResolution> =>
    ipcRenderer.invoke("app:last-update-status"),
  getWhatsNew: (): Promise<WhatsNewResult> => ipcRenderer.invoke("app:whats-new"),
  getMenuShortcuts: (): Promise<MenuShortcut[]> =>
    ipcRenderer.invoke("app:menu-shortcuts"),
  /** Gives a menu command new keys (an Electron accelerator; "" removes them). */
  setMenuShortcut: (
    id: string,
    accelerator: string,
  ): Promise<MenuShortcutChangeResult> =>
    ipcRenderer.invoke("app:set-menu-shortcut", id, accelerator),
  /** Restores one command's default keys, or all of them with null. */
  resetMenuShortcut: (id: string | null): Promise<MenuShortcut[]> =>
    ipcRenderer.invoke("app:reset-menu-shortcut", id),
  /** Developer Mode: tools for people who build or test LatexDo. */
  getDeveloperState: (): Promise<DeveloperState> =>
    ipcRenderer.invoke("app:developer-state"),
  setDeveloperMode: (enabled: boolean): Promise<DeveloperState> =>
    ipcRenderer.invoke("app:developer-set", enabled),
  getDeveloperReport: (): Promise<DeveloperReport> =>
    ipcRenderer.invoke("app:developer-report"),
  /** The crashes and errors recorded on this computer. */
  getDeveloperProblems: (): Promise<RecordedProblem[]> =>
    ipcRenderer.invoke("app:developer-problems"),
  /** Opens a filled-in GitHub issue in the browser; nothing is sent. */
  openDeveloperProblemIssue: (id: string): Promise<void> =>
    ipcRenderer.invoke("app:developer-problem-issue", id),
  /** What status.latexdo.org says about sharing. */
  getSharingStatus: (): Promise<SharingStatus> =>
    ipcRenderer.invoke("app:sharing-status"),
  getDeveloperNetwork: (): Promise<NetworkContact[]> =>
    ipcRenderer.invoke("app:developer-network"),
  getDeveloperConsole: (): Promise<ConsoleMessage[]> =>
    ipcRenderer.invoke("app:developer-console"),
  clearDeveloperList: (what: "network" | "console"): Promise<void> =>
    ipcRenderer.invoke("app:developer-clear", what),
  changeDeveloperTrial: (
    patch: Partial<DeveloperTrial & { borders: boolean }>,
  ): Promise<void> => ipcRenderer.invoke("app:developer-change", patch),
  /** Opens the browser's tools on what is at this place in the window. */
  inspectDeveloperElement: (x: number, y: number): Promise<void> =>
    ipcRenderer.invoke("app:developer-inspect", x, y),
  /** Compiles the last paper with each engine, one after the other. */
  compareDeveloperEngines: (): Promise<EngineResult[]> =>
    ipcRenderer.invoke("app:developer-compare-engines"),
  getDeveloperCompiles: (): Promise<CompileInsight[]> =>
    ipcRenderer.invoke("app:developer-compiles"),
  onDeveloperChanged: (callback: (state: DeveloperState) => void): (() => void) => {
    const listener = (_event: unknown, state: DeveloperState) => callback(state);
    ipcRenderer.on("app:developer-changed", listener);
    return () => {
      ipcRenderer.removeListener("app:developer-changed", listener);
    };
  },
  /** The menu asks this window to show the question or the panel. */
  onDeveloperOpen: (callback: (what: "consent" | "panel") => void): (() => void) => {
    const listener = (_event: unknown, what: "consent" | "panel") => callback(what);
    ipcRenderer.on("app:developer-open", listener);
    return () => {
      ipcRenderer.removeListener("app:developer-open", listener);
    };
  },
  /** Resolves with the next key press in this window. */
  recordMenuShortcut: (): Promise<MenuShortcutRecording> =>
    ipcRenderer.invoke("app:record-menu-shortcut"),
  cancelMenuShortcutRecording: (): Promise<void> =>
    ipcRenderer.invoke("app:cancel-menu-shortcut"),
  markWhatsNewPresented: (version: string): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke("app:whats-new-mark-presented", version),
  openReleaseNotesPage: (): Promise<{ opened: boolean }> =>
    ipcRenderer.invoke("app:whats-new-open-notes"),
  onWhatsNewOpen: (callback: () => void) => {
    const listener = (): void => callback();
    ipcRenderer.on("app:open-whats-new", listener);
    return () => {
      ipcRenderer.removeListener("app:open-whats-new", listener);
    };
  },
  onUpdateProgress: (callback: (progress: UpdateDownloadProgress) => void) => {
    const listener = (_event: unknown, payload: UpdateDownloadProgress) =>
      callback(payload);
    ipcRenderer.on("app:update-progress", listener);
    return () => {
      ipcRenderer.removeListener("app:update-progress", listener);
    };
  },
  onCompileProgress: (callback: (payload: CompileProgressPayload) => void) => {
    const listener = (_event: unknown, payload: CompileProgressPayload) =>
      callback(payload);
    ipcRenderer.on("compile:progress", listener);
    return () => {
      ipcRenderer.removeListener("compile:progress", listener);
    };
  },
  openReleasesPage: (releaseUrl?: string): Promise<void> =>
    ipcRenderer.invoke("app:open-releases", releaseUrl),
  /** Makes everything in the window bigger; 1 is the normal size. */
  setTextScale: (scale: number): void => {
    if (scale >= 1 && scale <= 2) webFrame.setZoomFactor(scale);
  },
  openExternalUrl: (url: string): Promise<void> =>
    ipcRenderer.invoke("app:open-external", url),
  fetchScholarlyJson: (url: string): Promise<unknown> =>
    ipcRenderer.invoke("scholarly:fetch-json", url),
  /** Null when the person closed the question of where to keep it. */
  pdfToProject: (pdf: {
    fileName: string;
    title: string;
    firstPage: string;
    data: Uint8Array;
  }): Promise<(PdfToLatexResult & { project: OpenProject }) | null> =>
    ipcRenderer.invoke(
      "pdf:to-project",
      pdf.fileName,
      pdf.title,
      pdf.firstPage,
      pdf.data,
    ),
  fetchOrcidProfile: (orcidInput: string): Promise<OrcidProfileResult> =>
    ipcRenderer.invoke("orcid:fetch-profile", orcidInput),
  fetchExtensions: (): Promise<PaperExtension[]> =>
    ipcRenderer.invoke("extensions:get-catalog"),
  listExtensionFiles: (projectId: string, mainFile: string): Promise<string[]> =>
    ipcRenderer.invoke("extensions:files", projectId, mainFile),
  runExtension: (
    projectId: string,
    id: string,
    mainFile: string,
    options: Record<string, string | boolean>,
  ): Promise<ExtensionRun> =>
    ipcRenderer.invoke("extensions:run", projectId, id, mainFile, options),
  applyExtensionEdits: (projectId: string): Promise<string[]> =>
    ipcRenderer.invoke("extensions:apply", projectId),
  saveExtensionDownload: (projectId: string): Promise<string | null> =>
    ipcRenderer.invoke("extensions:save", projectId),
  getSpellCheckerSettings: (): Promise<SpellCheckerSettings> =>
    ipcRenderer.invoke("spellchecker:get-settings"),
  updateSpellCheckerSettings: (
    settings: SpellCheckerSettings,
  ): Promise<SpellCheckerSettings> =>
    ipcRenderer.invoke("spellchecker:update-settings", settings),
  getProofreadingSettings: (): Promise<ProofreadingSettings> =>
    ipcRenderer.invoke("proofread:get-settings"),
  updateProofreadingSettings: (
    settings: ProofreadingSettings,
  ): Promise<ProofreadingSettings> =>
    ipcRenderer.invoke("proofread:update-settings", settings),
  proofreadDocument: (
    relativePath: string,
    content: string,
    options?: ProofreadingRequestOptions,
  ): Promise<ProofreadingResult> =>
    options === undefined
      ? ipcRenderer.invoke("proofread:check", relativePath, content)
      : ipcRenderer.invoke("proofread:check", relativePath, content, options),
  compile: (request: CompileRequest): Promise<CompileResult> =>
    isCloudProject(request.projectId)
      ? compileCloudProject(request).catch((error) => ({
          ...cloudUnsupportedCompile(request),
          error:
            error instanceof Error
              ? error.message
              : "Could not compile the shared project locally.",
        }))
      : ipcRenderer.invoke("latex:compile", request),
  cancelCompile: (projectId: string): Promise<boolean> =>
    isCloudProject(projectId)
      ? (async () => {
          const controller = cloudCompileControllers.get(projectId);
          if (controller) {
            cloudCompileControllers.delete(projectId);
            controller.abort();
          }
          const cancelled = await (
            ipcRenderer.invoke("latex:compile-cancel", projectId) as Promise<boolean>
          ).catch(() => false);
          return Boolean(controller) || cancelled;
        })()
      : ipcRenderer.invoke("latex:compile-cancel", projectId),
  compileAsymptote: (request: AsymptoteCompileRequest): Promise<CompileResult> =>
    isCloudProject(request.projectId)
      ? Promise.resolve({
          ok: false,
          durationMs: 0,
          output:
            "This is a cloud collaboration project. Local Asymptote compilation is available for folders opened from disk.",
          diagnostics: [
            {
              file: request.relativePath,
              line: 1,
              column: 1,
              severity: "warning",
              message: "Cloud collaboration project is open.",
              detail:
                "Save a local copy or open a local folder to run the desktop Asymptote compiler.",
              source: "latex",
            },
          ],
          error:
            "Local Asymptote compilation is not available for cloud collaboration projects.",
        })
      : ipcRenderer.invoke("asymptote:compile", request),
  /** A PDF tracked in Git, at a revision; null when it does not exist there. */
  readGitRevisionPdf: (
    projectId: string,
    relativePath: string,
    revision: GitRevisionRef,
  ): Promise<Uint8Array | null> =>
    isCloudProject(projectId)
      ? Promise.reject(new Error(gitInSharedCopyMessage))
      : ipcRenderer.invoke("pdf-diff:read-revision", projectId, relativePath, revision),
  /** Compiles the project as it was at a commit (or in the index) to a PDF. */
  compileGitRevisionPdf: (
    request: CompileRequest,
    revision: Extract<GitRevisionRef, { kind: "commit" | "index" }>,
  ): Promise<RevisionPdfResult> =>
    isCloudProject(request.projectId)
      ? Promise.reject(new Error(gitInSharedCopyMessage))
      : ipcRenderer.invoke("pdf-diff:compile-revision", request, revision),
  /** Lets the user choose any PDF on disk to compare. */
  pickPdfForComparison: (): Promise<{ name: string; data: Uint8Array } | null> =>
    ipcRenderer.invoke("pdf-diff:pick-file"),
  /** Compiles a TikZ snippet with LaTeX for the TikZ tool's preview. */
  compileTikz: (
    code: string,
    engine: CompileRequest["engine"] = "pdflatex",
  ): Promise<TikzPreviewResult> => ipcRenderer.invoke("tikz:compile", code, engine),
  readPdf: (projectId: string, pdfRelativePath: string): Promise<Uint8Array> =>
    ipcRenderer.invoke("pdf:read", projectId, pdfRelativePath),
  /** Numbers from latexdo-results.json, checked against their script and data. */
  getLinkedResults: (
    projectId: string,
    rootFile: string,
  ): Promise<LinkedResultsReport> =>
    isCloudProject(projectId)
      ? Promise.resolve({ exists: false, results: [], problems: [] })
      : ipcRenderer.invoke("results:status", projectId, rootFile),
  recordLinkedResults: (
    projectId: string,
    rootFile: string,
    names: string[],
  ): Promise<LinkedResultsReport> =>
    ipcRenderer.invoke("results:record", projectId, rootFile, names),
  /** Asks first, then runs the scripts. Changes nothing until accepted. */
  runLinkedResults: (
    projectId: string,
    rootFile: string,
    names: string[],
  ): Promise<LinkedResultsRunOutcome> =>
    ipcRenderer.invoke("results:run", projectId, rootFile, names),
  /** Lets the person pick a PDF; null when they cancel. Runs nothing. */
  inspectPdfResults: (
    projectId: string | null,
    rootFile: string | null,
  ): Promise<(PdfResultsReport & { fileName: string; inspectionId: string }) | null> =>
    ipcRenderer.invoke("results:inspect-pdf", projectId, rootFile),
  /** Copies values from an inspected PDF, to compare with. Returns their names. */
  addBaselines: (
    projectId: string,
    rootFile: string,
    inspectionId: string,
    choices: Array<{ result: string; compareWith: string }>,
  ): Promise<string[]> =>
    ipcRenderer.invoke(
      "results:add-baselines",
      projectId,
      rootFile,
      inspectionId,
      choices,
    ),
  /** Downloads an inspected PDF's paper and code; null when cancelled. */
  openPaperFromPdf: (
    inspectionId: string,
  ): Promise<{ project: OpenProject; found: boolean } | null> =>
    ipcRenderer.invoke("results:open-paper", inspectionId),
  /** Asks first, then runs the code behind an inspected PDF in Docker. */
  reproducePdfResults: (inspectionId: string): Promise<ReproductionOutcome> =>
    ipcRenderer.invoke("results:reproduce", inspectionId),
  cancelReproduction: (): Promise<boolean> =>
    ipcRenderer.invoke("results:cancel-reproduction"),
  onReproductionProgress: (callback: (message: string) => void) => {
    const listener = (_event: unknown, message: string) => callback(message);
    ipcRenderer.on("results:reproduce-progress", listener);
    return () => {
      ipcRenderer.removeListener("results:reproduce-progress", listener);
    };
  },
  /** The text of the first address that serves a readable PDF. */
  fetchPaperText: (urls: string[]): Promise<WebText | null> =>
    ipcRenderer.invoke("paper-tools:paper-text", urls),
  /** A web page or PDF as plain text, such as a call for papers. */
  fetchWebText: (url: string): Promise<WebText> =>
    ipcRenderer.invoke("paper-tools:web-text", url),
  checkArtifactLinks: (urls: string[]): Promise<LinkReport[]> =>
    ipcRenderer.invoke("paper-tools:check-links", urls),
  /** From an arXiv link, or a PDF the person picks; null when they cancel. */
  openExperimentPaper: (arxivLink: string | null): Promise<ExperimentPaper | null> =>
    ipcRenderer.invoke("experiment:open-paper", arxivLink),
  /** A PDF that is open here already. */
  openGivenExperimentPaper: (
    fileName: string,
    data: Uint8Array,
  ): Promise<ExperimentPaper> =>
    ipcRenderer.invoke("experiment:use-paper", fileName, data),
  fetchExperimentCode: (paperId: string, repository: string): Promise<ExperimentCode> =>
    ipcRenderer.invoke("experiment:fetch-code", paperId, repository),
  readExperimentFiles: (paperId: string, paths: string[]): Promise<ExperimentFile[]> =>
    ipcRenderer.invoke("experiment:read-files", paperId, paths),
  /** Asks first, then builds and runs the plan in Docker. */
  runExperiment: (
    paperId: string,
    plan: ExperimentCommand,
    correction: boolean,
  ): Promise<ExperimentRun> =>
    ipcRenderer.invoke("experiment:run", paperId, plan, correction),
  cancelExperiment: (): Promise<boolean> => ipcRenderer.invoke("experiment:cancel"),
  closeExperiment: (): Promise<void> => ipcRenderer.invoke("experiment:close"),
  onExperimentProgress: (callback: (progress: ExperimentProgress) => void) => {
    const listener = (_event: unknown, progress: ExperimentProgress) =>
      callback(progress);
    ipcRenderer.on("experiment:progress", listener);
    return () => {
      ipcRenderer.removeListener("experiment:progress", listener);
    };
  },
  cancelLinkedResultsRun: (projectId: string, rootFile: string): Promise<boolean> =>
    ipcRenderer.invoke("results:cancel-run", projectId, rootFile),
  acceptLinkedResults: (
    projectId: string,
    rootFile: string,
    runId: string,
    names: string[],
  ): Promise<LinkedResultsReport> =>
    ipcRenderer.invoke("results:accept", projectId, rootFile, runId, names),
  collectGarbage: (
    projectId: string,
    options?: { maxBuildBytes?: number },
  ): Promise<GarbageCollectionStats | null> =>
    options === undefined || options.maxBuildBytes === undefined
      ? ipcRenderer.invoke("workspace:collect-garbage", projectId)
      : ipcRenderer.invoke("workspace:collect-garbage", projectId, {
          maxBuildBytes: options.maxBuildBytes,
        }),
  forwardSyncTex: (
    projectId: string,
    pdfRelativePath: string,
    inputRelativePath: string,
    line: number,
    column: number,
  ): Promise<SyncTexPdfLocation | null> =>
    ipcRenderer.invoke(
      "synctex:forward",
      projectId,
      pdfRelativePath,
      inputRelativePath,
      line,
      column,
    ),
  backwardSyncTex: (
    projectId: string,
    pdfRelativePath: string,
    page: number,
    x: number,
    y: number,
  ): Promise<SyncTexSourceLocation | null> =>
    ipcRenderer.invoke("synctex:backward", projectId, pdfRelativePath, page, x, y),
  onOpenSpellCheckerSettings: (callback: () => void) => {
    const listener = () => {
      callback();
    };

    ipcRenderer.on("tools:open-spellchecker", listener);

    return () => {
      ipcRenderer.removeListener("tools:open-spellchecker", listener);
    };
  },
  onSpellCheckerSettingsChanged: (
    callback: (settings: SpellCheckerSettings) => void,
  ) => {
    const listener = (_event: unknown, settings: SpellCheckerSettings) => {
      callback(settings);
    };

    ipcRenderer.on("spellchecker:changed", listener);

    return () => {
      ipcRenderer.removeListener("spellchecker:changed", listener);
    };
  },
  openRequestedProject: (): Promise<OpenProject | null> =>
    ipcRenderer.invoke("project:open-requested"),
  /** The invite from a latexdo-app://join link, once; null when there is none. */
  takeJoinRequest: (): Promise<string | null> =>
    ipcRenderer.invoke("collab:take-join-request"),
  /** Called when a join link arrives while LatexDo is open. */
  onJoinRequested: (callback: () => void) => {
    const listener = () => callback();
    ipcRenderer.on("collab:join-requested", listener);
    return () => {
      ipcRenderer.removeListener("collab:join-requested", listener);
    };
  },
  onOpenRequested: (callback: () => void) => {
    const listener = () => {
      callback();
    };

    ipcRenderer.on("project:open-requested", listener);

    return () => {
      ipcRenderer.removeListener("project:open-requested", listener);
    };
  },
  onOpenProjectMenu: (callback: () => void) => {
    const listener = () => {
      callback();
    };

    ipcRenderer.on("file:open-project", listener);

    return () => {
      ipcRenderer.removeListener("file:open-project", listener);
    };
  },
  onCreateFileMenu: (callback: () => void) => {
    const listener = () => {
      callback();
    };

    ipcRenderer.on("file:create-dialog", listener);

    return () => {
      ipcRenderer.removeListener("file:create-dialog", listener);
    };
  },
  onCreateFolderMenu: (callback: () => void) => {
    const listener = () => {
      callback();
    };

    ipcRenderer.on("folder:create-dialog", listener);

    return () => {
      ipcRenderer.removeListener("folder:create-dialog", listener);
    };
  },
  onImportDocxMenu: (callback: () => void) => {
    const listener = () => {
      callback();
    };

    ipcRenderer.on("file:import-docx", listener);

    return () => {
      ipcRenderer.removeListener("file:import-docx", listener);
    };
  },
  onImportMarkdownMenu: (callback: () => void) => {
    const listener = () => {
      callback();
    };

    ipcRenderer.on("file:import-markdown", listener);

    return () => {
      ipcRenderer.removeListener("file:import-markdown", listener);
    };
  },
  onImportPdfMenu: (callback: () => void) => {
    const listener = () => {
      callback();
    };

    ipcRenderer.on("file:import-pdf", listener);

    return () => {
      ipcRenderer.removeListener("file:import-pdf", listener);
    };
  },
  onMenuCommand: (callback: (command: string) => void) => {
    const listener = (_event: unknown, command: unknown) => {
      if (typeof command === "string") {
        callback(command);
      }
    };

    ipcRenderer.on("menu:command", listener);

    return () => {
      ipcRenderer.removeListener("menu:command", listener);
    };
  },
  onCloseTabMenu: (callback: () => void) => {
    const listener = () => {
      callback();
    };

    ipcRenderer.on("file:close-tab", listener);

    return () => {
      ipcRenderer.removeListener("file:close-tab", listener);
    };
  },
};

contextBridge.exposeInMainWorld("latexdo", api);

const terminalApi = {
  create: (options: { projectId: string }) =>
    ipcRenderer.invoke("terminal:create", options) as Promise<{
      id: number;
      mode: "pty" | "pipe";
      shell?: string;
      windowsBuild?: number;
    }>,

  write: (id: number, data: string) => ipcRenderer.send("terminal:write", { id, data }),

  resize: (id: number, cols: number, rows: number) =>
    ipcRenderer.send("terminal:resize", { id, cols, rows }),

  dispose: (id: number) => ipcRenderer.send("terminal:dispose", { id }),

  onData: (callback: (payload: { id: number; data: string }) => void) => {
    const listener = (_event: unknown, payload: { id: number; data: string }) => {
      callback(payload);
    };

    ipcRenderer.on("terminal:data", listener);

    return () => {
      ipcRenderer.removeListener("terminal:data", listener);
    };
  },

  onExit: (callback: (payload: { id: number; exitCode: number }) => void) => {
    const listener = (_event: unknown, payload: { id: number; exitCode: number }) => {
      callback(payload);
    };

    ipcRenderer.on("terminal:exit", listener);

    return () => {
      ipcRenderer.removeListener("terminal:exit", listener);
    };
  },
};

contextBridge.exposeInMainWorld("terminalApi", terminalApi);

// --- AI bridge -----------------------------------------------------------
// Local (node-llama-cpp) + Ollama generation and model management. Cloud
// generation runs directly in the renderer, so it isn't proxied here.
const aiApi = {
  generateStep: (req: unknown): Promise<unknown> =>
    ipcRenderer.invoke("ai:generate-step", req),

  subscribeTokens: (
    callback: (payload: {
      requestId: string;
      text: string;
      activity?: "thinking";
    }) => void,
  ) => {
    const listener = (
      _event: unknown,
      payload: { requestId: string; text: string; activity?: "thinking" },
    ) => callback(payload);
    ipcRenderer.on("ai:token", listener);
    return () => ipcRenderer.removeListener("ai:token", listener);
  },

  abort: (requestId: string): Promise<void> =>
    ipcRenderer.invoke("ai:abort", requestId),

  listModels: (): Promise<unknown[]> => ipcRenderer.invoke("ai:list-models"),

  downloadModel: (tierId: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke("ai:download-model", tierId),

  cancelDownload: (modelId: string): Promise<void> =>
    ipcRenderer.invoke("ai:cancel-download", modelId),

  subscribeDownload: (callback: (payload: unknown) => void) => {
    const listener = (_event: unknown, payload: unknown) => callback(payload);
    ipcRenderer.on("ai:download-progress", listener);
    return () => ipcRenderer.removeListener("ai:download-progress", listener);
  },

  deleteModel: (fileName: string): Promise<void> =>
    ipcRenderer.invoke("ai:delete-model", fileName),

  importModel: (): Promise<unknown | null> => ipcRenderer.invoke("ai:import-model"),

  inspectLocalModel: (fileName: string): Promise<unknown> =>
    ipcRenderer.invoke("ai:inspect-local-model", fileName),

  detectOllama: (baseUrl: string): Promise<{ available: boolean; models: string[] }> =>
    ipcRenderer.invoke("ai:detect-ollama", baseUrl),

  ensureSpeechServer: (request: {
    baseUrl?: string;
    model?: string;
  }): Promise<unknown> => ipcRenderer.invoke("ai:ensure-speech-server", request),

  installSpeechRuntime: (): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke("ai:install-speech-runtime"),

  cancelSpeechInstall: (): Promise<void> =>
    ipcRenderer.invoke("ai:cancel-speech-install"),

  subscribeSpeechInstall: (callback: (payload: unknown) => void) => {
    const listener = (_event: unknown, payload: unknown) => callback(payload);
    ipcRenderer.on("ai:speech-install-progress", listener);
    return () => ipcRenderer.removeListener("ai:speech-install-progress", listener);
  },

  getSpeechRuntimeStatus: (): Promise<unknown> =>
    ipcRenderer.invoke("setup:speech-status"),

  getTexRuntimeStatus: (): Promise<unknown> => ipcRenderer.invoke("setup:tex-status"),

  installTexRuntime: (): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke("setup:install-tex"),

  cancelTexInstall: (): Promise<void> => ipcRenderer.invoke("setup:cancel-tex-install"),

  subscribeTexInstall: (callback: (payload: unknown) => void) => {
    const listener = (_event: unknown, payload: unknown) => callback(payload);
    ipcRenderer.on("setup:tex-install-progress", listener);
    return () => ipcRenderer.removeListener("setup:tex-install-progress", listener);
  },

  getSystemCapabilities: (): Promise<unknown> =>
    ipcRenderer.invoke("ai:system-capabilities"),

  getTierAvailability: (tierId: string): Promise<unknown> =>
    ipcRenderer.invoke("ai:tier-availability", tierId),

  // Cloud API key handling. The key is not persisted in renderer storage; it
  // is forwarded once to main's OS-backed credential vault. `getCredential`
  // returns it only for an in-flight provider request.
  credentialsSupported: (): Promise<boolean> =>
    ipcRenderer.invoke("ai:credentials-supported"),

  setCredential: (credentialId: string, secret: string): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke("ai:credential-set", credentialId, secret),

  getCredential: (credentialId: string): Promise<string | null> =>
    ipcRenderer.invoke("ai:credential-get", credentialId),

  hasCredential: (credentialId: string): Promise<boolean> =>
    ipcRenderer.invoke("ai:credential-has", credentialId),

  deleteCredential: (credentialId: string): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke("ai:credential-delete", credentialId),

  // Cloud voices for "Listen to paper"; main adds the stored key.
  synthesizeSpeech: (request: unknown): Promise<unknown> =>
    ipcRenderer.invoke("tts:synthesize", request),

  listCloudVoices: (provider: string): Promise<unknown> =>
    ipcRenderer.invoke("tts:voices", provider),
};

contextBridge.exposeInMainWorld("aiApi", aiApi);

export type LatexDoApi = typeof api;
export type TerminalApi = typeof terminalApi;
export type AiApi = typeof aiApi;
