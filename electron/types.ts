export interface ProjectEntry {
  name: string;
  path: string;
  relativePath: string;
  type: "file" | "directory";
  children?: ProjectEntry[];
  limited?: boolean;
}

export interface OrcidPaperRef {
  title: string;
  year?: string;
  doi?: string;
  journal?: string;
}

export interface OrcidProfileResult {
  name: string;
  papers: OrcidPaperRef[];
}

export interface ProjectListOptions {
  ignoredNames?: string[];
  maxDepth?: number;
  maxEntries?: number;
}

export type ProjectId = string;

export type LatexDoResearchSpaceFolderKind = "paper" | "bibliography" | "shared";

export interface LatexDoResearchSpaceFolder {
  name: string;
  path: string;
  kind: LatexDoResearchSpaceFolderKind;
}

export interface LatexDoResearchSpace {
  schemaVersion: 1;
  name: string;
  filePath: string;
  folders: LatexDoResearchSpaceFolder[];
}

export interface OpenProject {
  id: ProjectId;
  rootPath: string;
  name: string;
  researchSpace?: LatexDoResearchSpace;
}

export interface CreateProjectOptions {
  folderName?: string;
}

export type CollaboratorRole = "admin" | "editor" | "viewer";

export interface CollaboratorPresence {
  clientId: string;
  name: string;
  currentFile: string | null;
  lastSeen: number;
  /**
   * False while their LatexDo is open but not in use (another app or tab in
   * front, or idle). Missing from older servers: treated as active.
   */
  active?: boolean;
  role?: CollaboratorRole;
}

export type HostSharingMode = "internet" | "local";

/** How this computer is currently reachable while it hosts a shared project. */
export interface HostSharingStatus {
  /** True while other people can reach the projects hosted on this computer. */
  active: boolean;
  mode: HostSharingMode | null;
  phase: "off" | "starting" | "ready" | "failed";
  /** Progress or failure detail that is safe to show to the user. */
  message?: string;
  /** Origins a guest can use to reach this computer. */
  addresses: string[];
}

export interface CollaborationJoinRequest {
  clientId: string;
  name: string;
  requestedAt: number;
}

export interface CollaborationState {
  enabled: boolean;
  /** Bumped by the server whenever the shared project's files change. */
  revision?: number;
  token?: string;
  shareUrl?: string;
  projectId?: string;
  projectName?: string;
  users: CollaboratorPresence[];
  currentUserRole?: CollaboratorRole;
  isAdmin?: boolean;
  /** Origin of the collaboration backend that serves this project. */
  apiBaseUrl?: string;
  /** True when the project is served by this computer, not a remote server. */
  hosted?: boolean;
  host?: HostSharingStatus;
  /** Single string a guest pastes to join; carries the addresses and the token. */
  inviteCode?: string;
  requireApproval?: boolean;
  /** People waiting for an admin to let them in. Only sent to admins. */
  pending?: CollaborationJoinRequest[];
}

export interface StartCollaborationOptions {
  mode?: HostSharingMode;
  /** Name collaborators see for the shared project. */
  projectName?: string;
}

/** The outcome of File → Export Shared Project. */
export interface ExportSharedProjectResult {
  exported: boolean;
  /** Set when the open project is a local folder, not a shared copy. */
  notShared?: boolean;
  folder?: string;
  written?: number;
  /** Files that could not be written safely and were left out. */
  skipped?: number;
  /** Set when the person chose to open the exported copy. */
  project?: OpenProject;
}

export interface SaveSharedProjectResult {
  saved: boolean;
  folder?: string;
  written?: number;
  project?: OpenProject;
}

export interface CollaboratorPermission {
  clientId: string;
  name: string;
  role: CollaboratorRole;
  isCurrent?: boolean;
  /** Admin rights offered to this person, waiting for them to accept. */
  adminOffer?: AdminOffer;
}

export interface AdminOffer {
  /** The admin who offered it. */
  from: string;
  /** True when that admin steps down to editor once it is accepted. */
  transfer: boolean;
  offeredAt: number;
}

/**
 * One person's edit to one file in a shared project: a burst of typing,
 * stored as a small line diff. Recorded by the author's app, end-to-end
 * encrypted on the server.
 */
export interface HistoryChange {
  path: string;
  startedAt: number;
  endedAt: number;
  added: number;
  removed: number;
  /** Each line starts with " " (context), "+" (added) or "-" (removed). */
  hunks: HistoryHunk[];
}

export interface HistoryHunk {
  /** 1-based first line in the file before and after the change. */
  oldStart: number;
  newStart: number;
  lines: string[];
}

export interface ProjectHistoryEntry {
  seq: number;
  /** When the server received it. */
  at: number;
  /** The author's client id. */
  from: string;
  change: HistoryChange;
}

export interface ProjectHistoryPage {
  entries: ProjectHistoryEntry[];
  hasMore: boolean;
  /** Pass as `before` to load older changes. */
  cursor: number | null;
}

export interface PermissionUpdate {
  clientId: string;
  role: CollaboratorRole;
  /** With role "admin": hand over your own admin seat (you become editor). */
  transfer?: boolean;
}

export interface DocxImportResult {
  sourcePath: string;
  relativePath: string;
  assetDirectory: string;
  mediaFiles: string[];
  converter: "pandoc" | "built-in";
  warnings: string[];
  project?: OpenProject;
}

export interface MarkdownImportResult {
  sourcePath: string;
  relativePath: string;
  converter: "pandoc" | "built-in";
  warnings: string[];
  project?: OpenProject;
}

export interface PdfImportStats {
  sections: number;
  equations: number;
  figures: number;
  tables: number;
  references: number;
  citations: number;
  crossReferences: number;
  lowConfidenceMath: number;
}

export interface PdfImportResult {
  sourcePath: string;
  relativePath: string;
  /** Generated bibliography, when the PDF carried a reference list. */
  bibRelativePath: string | null;
  assetDirectory: string | null;
  mediaFiles: string[];
  converter: "built-in";
  pageCount: number;
  stats: PdfImportStats;
  warnings: string[];
  project?: OpenProject;
}

export interface DiagnosticContextLine {
  line: number;
  text: string;
  focus: boolean;
}

export interface DiagnosticFix {
  title: string;
  expectedText: string;
  replacement: string;
  line: number;
  column: number;
  endLine: number;
  endColumn: number;
  confidence: number;
}

export interface Diagnostic {
  file: string;
  line: number;
  column: number;
  endLine?: number;
  endColumn?: number;
  severity: "error" | "warning";
  message: string;
  detail?: string;
  suggestion?: string;
  compilerExcerpt?: string;
  sourceLine?: string;
  source?: "latex" | "proofread";
  code?: string;
  replacements?: string[];
  title?: string;
  locationAccuracy?: "exact" | "inferred" | "line";
  highlightText?: string;
  sourceContext?: DiagnosticContextLine[];
  reportedLine?: number;
  reportedColumn?: number;
  originReason?: string;
  locationConfidence?: number;
  fixes?: DiagnosticFix[];
  isPrimary?: boolean;
  isCascade?: boolean;
  cascadeReason?: string;
  priority?: number;
}

export interface CompileRequest {
  projectId: ProjectId;
  rootFile: string;
  engine: "pdflatex" | "xelatex" | "lualatex";
  /** Puts "Done in LatexDo" in the margin of the finished first page. */
  stamp?: boolean;
}

export interface AsymptoteCompileRequest {
  projectId: ProjectId;
  relativePath: string;
}

export interface CompileResult {
  ok: boolean;
  pdfPath?: string;
  durationMs: number;
  output: string;
  diagnostics: Diagnostic[];
  error?: string;
  /** What became of the stamp, when one was asked for. */
  stamp?: "stamped" | "no-room" | "not-possible";
}

export interface CompileProgressPayload {
  projectId: ProjectId;
  /** Integer percentage 0..100 reported while a compile is running. */
  progress: number;
}

export interface SyncTexSourceLocation {
  file: string;
  line: number;
  column: number;
}

export interface SyncTexPdfLocation {
  page: number;
  x: number;
  y: number;
  h: number;
  v: number;
  width: number;
  height: number;
  /** Every PDF box of the source line on this page (a line can wrap). */
  boxes?: SyncTexBox[];
  word?: string;
  /** The source word's neighbours, to find the exact occurrence in the PDF. */
  before?: string[];
  after?: string[];
}

export interface SyncTexBox {
  /** Left edge and baseline, in PDF points from the top-left corner. */
  h: number;
  v: number;
  width: number;
  height: number;
}

export type GitFileStatus =
  | "unmodified"
  | "added"
  | "modified"
  | "deleted"
  | "renamed"
  | "copied"
  | "type-changed"
  | "untracked"
  | "conflicted";

export interface GitChangeEntry {
  path: string;
  originalPath?: string;
  indexStatus: GitFileStatus;
  worktreeStatus: GitFileStatus;
  staged: boolean;
  unstaged: boolean;
  untracked: boolean;
  conflicted: boolean;
}

export type GitStatusEntry = GitChangeEntry;

export interface GitStatusSummary {
  isRepo: boolean;
  branch: string | null;
  repositoryRoot?: string;
  headHash?: string;
  upstream?: string;
  ahead?: number;
  behind?: number;
  entries: GitStatusEntry[];
  error?: string;
}

export interface GitDiffPreview {
  path: string;
  diff: string;
}

export type GitRevisionRef =
  | { kind: "working-tree" }
  | { kind: "index" }
  | { kind: "commit"; hash: string }
  | { kind: "empty" };

export type GitDiffStatus = "added" | "modified" | "deleted" | "renamed" | "copied";

export interface GitDiffSession {
  id: string;
  relativePath: string;
  originalRef: GitRevisionRef;
  modifiedRef: GitRevisionRef;
  originalContent: string;
  modifiedContent: string;
  originalLabel: string;
  modifiedLabel: string;
  originalShortHash?: string;
  modifiedShortHash?: string;
  originalAuthor?: string;
  modifiedAuthor?: string;
  originalDate?: string;
  modifiedDate?: string;
  status: GitDiffStatus;
  oldPath?: string;
  language: string;
  binary?: boolean;
  tooLarge?: boolean;
  message?: string;
}

export type GitDiffEditorInput = GitDiffSession;

export interface GitDiscardResult {
  discarded: boolean;
  recoveryPatch?: string;
}

export interface GitRef {
  name: string;
  kind: "head" | "local-branch" | "remote-branch" | "tag";
  current: boolean;
}

export interface GitGraphSegment {
  fromLane: number;
  toLane: number;
  kind: "vertical" | "merge-left" | "merge-right";
}

export interface GitGraphCommit {
  hash: string;
  shortHash: string;
  parents: string[];
  subject: string;
  authorName: string;
  authorEmail: string;
  authoredAt: string;
  refs: GitRef[];
  lane: number;
  segments: GitGraphSegment[];
  isHead: boolean;
}

export type GitCommitEntry = GitGraphCommit;

export interface GitHistorySummary {
  scope: "repo" | "file";
  target: string | null;
  commits: GitCommitEntry[];
}

export interface GitCommitDetails {
  hash: string;
  shortHash: string;
  summary: string;
  body: string;
  authorName: string;
  authorEmail: string;
  authoredAt: string;
  committerName: string;
  committerEmail: string;
  committedAt: string;
  parents: string[];
  refs: GitRef[];
  changedFiles: GitCommitFile[];
}

export interface GitCommitFile {
  path: string;
  oldPath?: string;
  status: GitDiffStatus;
}

export interface GitBlameLine {
  line: number;
  hash: string;
  shortHash: string;
  author: string;
  authorTime: string;
  summary: string;
}

export interface GitChangedEvent {
  projectId: string;
  reason: "repository" | "working-tree";
}

export interface ImportedProjectEntry {
  sourcePath: string;
  relativePath: string;
  type: "file" | "directory";
}

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string | null;
  /** Commit of the latest published build; builds can share a version. */
  latestCommit?: string | null;
  /** Commit this app was built from, when known. */
  currentCommit?: string | null;
  releaseUrl: string | null;
  updateAvailable: boolean;
  automaticInstallAvailable?: boolean;
  publishedAt?: string | null;
  channel?: string | null;
  manifestUrl?: string | null;
  releaseNotesUrl?: string | null;
  checkedAt?: string | null;
  error?: string;
}

export type ReleaseHighlightCategory =
  | "new"
  | "ai"
  | "editor"
  | "compiler"
  | "review"
  | "updates"
  | "performance"
  | "security"
  | "other";

export interface ReleaseHighlight {
  id: string;
  category: ReleaseHighlightCategory;
  title: string;
  description: string;
}

export interface ReleaseSecurityNote {
  title: string;
  description: string;
  advisoryUrl?: string;
}

export interface ReleaseNotesDocument {
  schemaVersion: 1;
  version: string;
  title: string;
  summary?: string;
  publishedAt: string;
  releaseUrl: string;
  highlights: ReleaseHighlight[];
  fixes?: string[];
  breakingChanges?: string[];
  security?: ReleaseSecurityNote[];
  signature?: { algorithm: "ed25519"; keyId: string; value: string };
}

export interface WhatsNewResult {
  fromVersion: string | null;
  toVersion: string;
  currentCommit?: string | null;
  releases: ReleaseNotesDocument[];
  shouldPresent: boolean;
  notesAvailable: boolean;
  /** What changed between the previous build and this one, newest first. */
  buildChanges?: BuildChangeNote[];
  /** True when buildChanges are what the last update brought; else recent ones. */
  buildChangesSinceUpdate?: boolean;
}

export interface BuildChangeNote {
  kind: "new" | "fixed" | "improved";
  text: string;
}

export type UpdatePhase =
  | "checking"
  | "downloading"
  | "download-verified"
  | "installer-launched"
  | "installing"
  | "installation-verified"
  | "relaunching"
  | "confirmed"
  | "failed";

export type UpdateAttemptStatus = "none" | "installing" | "confirmed" | "failed";

export interface UpdateAttemptResolution {
  status: UpdateAttemptStatus;
  currentVersion: string;
  expectedVersion: string | null;
  fromVersion?: string | null;
  attemptedAt?: string | null;
  completedAt?: string | null;
  attempts?: number;
  installerSha256?: string | null;
  error?: string | null;
}

export interface UpdateInstallResult extends UpdateCheckResult {
  installerPath: string | null;
  opened: boolean;
  restartScheduled?: boolean;
  quitScheduled?: boolean;
  manualDownload?: boolean;
  phase?: UpdatePhase;
}

export interface UpdateDownloadProgress {
  status:
    | "checking"
    | "downloading"
    | "verifying"
    | "verifying-download"
    | "ready-to-install"
    | "opening"
    | "installer-launched"
    | "installing"
    | "verifying-installation"
    | "restarting"
    | "restart-required"
    | "confirmed"
    | "done"
    | "error"
    | "failed";
  currentVersion: string;
  latestVersion: string | null;
  fileName: string | null;
  fileLabel: string | null;
  transferredBytes: number;
  totalBytes: number | null;
  percent: number | null;
  message?: string;
  phase?: UpdatePhase;
  /** Set while LatexDo counts down to quitting so the installer can run. */
  restartInSeconds?: number;
}

export interface RendererDiagnosticPayload {
  kind:
    | "renderer-error"
    | "renderer-unhandled-rejection"
    | "renderer-react-error"
    | "renderer-freeze";
  error: {
    name?: string;
    message: string;
    stack?: string;
    code?: string;
  };
  context?: Record<string, unknown>;
}

export interface SpellCheckerSettings {
  enabled: boolean;
  languages: string[];
  customWords: string[];
  availableLanguages: string[];
  usesSystemLanguage: boolean;
}

export interface ProofreadingSettings {
  enabled: boolean;
  serverUrl: string;
  language: string;
  picky: boolean;
  motherTongue: string;
}

export interface ProofreadingResult {
  diagnostics: Diagnostic[];
  output: string;
  checkedTextLength: number;
  error?: string;
}

export interface ProofreadingRequestOptions {
  baseLine?: number;
  baseColumn?: number;
  originalTextLength?: number;
  truncated?: boolean;
}

/** One keyboard shortcut from the application menu, formatted for this platform. */
export interface MenuShortcut {
  menu: string;
  label: string;
  keys: string;
  /** Only works while the cursor is in the editor. */
  editorOnly: boolean;
  /** Set when the user can change this command's key. */
  id?: string;
  /** The key in Electron's notation, for commands the user can change. */
  accelerator?: string;
  /** The default keys, present only when the user changed them ("" = none). */
  defaultKeys?: string;
}

export type MenuShortcutChangeResult =
  | { ok: true; shortcuts: MenuShortcut[] }
  | { ok: false; error: string };

/** The next key press, captured for the shortcut being changed. */
export type MenuShortcutRecording =
  | { status: "recorded"; accelerator: string; keys: string }
  | { status: "invalid"; keys: string; error: string }
  | { status: "cancelled" };

/** One message of a shared project's discussion. */
export interface DiscussionMessage {
  id: string;
  /** Server order; receipts are watermarks on it. */
  seq: number;
  /** The sender's client id. */
  from: string;
  /** The sender's name when they sent it. */
  name: string;
  /** Private to this person (and the sender); null for everyone. */
  to: string | null;
  /** Who should receive it, fixed when it was sent. */
  recipients: string[];
  body: string;
  /** Client ids mentioned with @. */
  mentions: string[];
  replyTo: string | null;
  createdAt: number;
  editedAt?: number;
  updatedSeq?: number;
  bodySeq?: number;
  /** Each person's reaction (an emoji), by client id. */
  reactions?: Record<string, string>;
  /** Set when an admin removed the message; its body is then empty. */
  deletedAt?: number;
  deletedBy?: string;
  /** Set when the message could not be decrypted on this computer. */
  undecryptable?: boolean;
}

export interface DiscussionReceipt {
  /** Everything up to this sequence reached the person's app. */
  delivered: number;
  /** Per conversation ("*" or a client id): read up to this sequence. */
  read: Record<string, number>;
}

export interface DiscussionPage {
  version: 1;
  /** The newest sequence in the discussion. */
  seq: number;
  messages: DiscussionMessage[];
  /** More messages exist beyond this page. */
  hasMore: boolean;
  receipts: Record<string, DiscussionReceipt>;
  /** Everyone with access to the project. */
  members: CollaboratorPermission[];
}

export interface DiscussionQuery {
  after?: number;
  before?: number;
  limit?: number;
}

export interface DiscussionMessageInput {
  edit?: boolean;
  expectedRevision?: number;
  /** Sets (or, with a null reaction, removes) this person's reaction. */
  react?: boolean;
  reaction?: string | null;
  /** An admin removes the message for everyone. */
  delete?: boolean;
  id: string;
  to: string | null;
  body: string;
  mentions: string[];
  replyTo: string | null;
}

export interface DiscussionReceiptUpdate {
  delivered?: number;
  read?: { conversation: string; seq: number };
}
