import { projectDataPath } from "../features/project/projectDataPath";
import { normalizeRelativePath } from "../features/project/projectUtils";
import type { OpenDocument } from "../types";

/*
 * While a shared file is open, its live text is the file: everyone's edits are
 * merged there. Writing the whole file as this person last saw it would undo
 * what others typed since, so saves and tools go through here.
 */

/** A shared file that is connected and in step with the other people. */
export interface LiveDocument {
  readonly projectId: string;
  readonly relativePath: string;
  replaceText(content: string): void;
  /** Resolves once the server has every edit made so far. */
  flush(): Promise<void>;
}

let current: LiveDocument | null = null;
let sharedProjectId = "";
/** The text each shared file had when its tab was left, and whether it was sent. */
const leftBehind = new Map<string, { text: string; sent: boolean }>();

const keyFor = (projectId: string, relativePath: string) =>
  `${projectId}:${normalizeRelativePath(relativePath)}`;

export function setSharedProject(projectId: string): void {
  if (sharedProjectId !== projectId) leftBehind.clear();
  sharedProjectId = projectId;
}

export function registerLiveDocument(document: LiveDocument): void {
  current = document;
  leftBehind.delete(keyFor(document.projectId, document.relativePath));
}

export function releaseLiveDocument(
  document: LiveDocument,
  text: string,
  sent: boolean,
): void {
  if (current === document) current = null;
  leftBehind.set(keyFor(document.projectId, document.relativePath), { text, sent });
}

function liveDocument(projectId: string, relativePath: string): LiveDocument | null {
  return current &&
    keyFor(current.projectId, current.relativePath) === keyFor(projectId, relativePath)
    ? current
    : null;
}

/** Another program changed a file since its tab was opened or saved. */
export class FileChangedError extends Error {
  constructor(
    readonly relativePath: string,
    readonly onDisk: string,
  ) {
    super(
      `${relativePath} was changed by another program. Save it to choose which version to keep.`,
    );
  }
}

type OpenTabs = { projectId: string; documents: readonly OpenDocument[] };
let openTabs: () => OpenTabs = () => ({ projectId: "", documents: [] });
/** What LatexDo itself last wrote, before the tab hears that it was saved. */
const lastWritten = new Map<string, string>();

export function setOpenTabs(read: () => OpenTabs): void {
  openTabs = read;
}

/** Writes a local file, unless that would undo a change its tab never saw. */
async function writeKnownFile(
  projectId: string,
  relativePath: string,
  content: string,
  known: string | undefined,
): Promise<void> {
  const key = keyFor(projectId, relativePath);
  if (known !== undefined && projectId !== sharedProjectId) {
    const onDisk = await window.latexdo
      .readFile(projectId, relativePath)
      // Deleted or unreadable: there is no newer text to protect.
      .catch(() => null);
    if (
      typeof onDisk === "string" &&
      ![known, content, lastWritten.get(key)].includes(onDisk)
    ) {
      throw new FileChangedError(relativePath, onDisk);
    }
    lastWritten.set(key, content);
  }
  await window.latexdo.writeFile(projectId, relativePath, content);
}

/** Keeps the other program's version in .latexdo/recovery, then writes this one. */
export async function replaceChangedFile(
  projectId: string,
  document: Pick<OpenDocument, "relativePath" | "content">,
  onDisk: string,
): Promise<string> {
  const name = normalizeRelativePath(document.relativePath).replaceAll("/", "_");
  const backup = projectDataPath(
    projectId,
    `.latexdo/recovery/${Date.now()}-${name}`,
    document.relativePath,
  );
  await window.latexdo.writeFile(projectId, backup, onDisk);
  // Checked against the version just kept: a still newer one asks again.
  await writeKnownFile(projectId, document.relativePath, document.content, onDisk);
  return backup;
}

/** Writes a project file; an open shared one changes as if it were typed. */
export async function writeProjectFile(
  projectId: string,
  relativePath: string,
  content: string,
): Promise<void> {
  const live = liveDocument(projectId, relativePath);
  if (!live) {
    const tabs = openTabs();
    const path = normalizeRelativePath(relativePath);
    const tab =
      tabs.projectId === projectId
        ? tabs.documents.find(
            (document) => normalizeRelativePath(document.relativePath) === path,
          )
        : undefined;
    await writeKnownFile(projectId, relativePath, content, tab?.savedContent);
    const left = leftBehind.get(keyFor(projectId, relativePath));
    if (left?.sent) left.text = content;
    return;
  }
  live.replaceText(content);
  await live.flush();
}

/** `next`'s one change to `base`, made in `text`; null when it no longer fits. */
export function applyChange(base: string, next: string, text: string): string | null {
  if (text === base) return next;
  const shorter = Math.min(base.length, next.length);
  let start = 0;
  while (start < shorter && base[start] === next[start]) start += 1;
  let end = 0;
  while (
    end < shorter - start &&
    base[base.length - 1 - end] === next[next.length - 1 - end]
  ) {
    end += 1;
  }
  const from = Math.max(0, start - 60);
  const context = base.slice(from, base.length - end + 60);
  const at = context ? text.indexOf(context) : -1;
  if (at < 0 || text.indexOf(context, at + 1) >= 0) return null;
  const changeAt = at + start - from;
  return (
    text.slice(0, changeAt) +
    next.slice(start, next.length - end) +
    text.slice(changeAt + base.length - end - start)
  );
}

/** Saves an open tab. */
export async function saveOpenDocument(
  projectId: string,
  document: Pick<OpenDocument, "relativePath" | "content" | "savedContent">,
): Promise<void> {
  const { relativePath, content } = document;
  // Typing in a shared file is already on its way: wait for it to arrive.
  const live = liveDocument(projectId, relativePath);
  if (live) return live.flush();
  const left =
    projectId === sharedProjectId
      ? leftBehind.get(keyFor(projectId, relativePath))
      : null;
  if (!left) {
    return writeKnownFile(projectId, relativePath, content, document.savedContent);
  }
  if (!left.sent) {
    throw new Error(
      `Open ${relativePath} while connected to finish sending your edits. They are kept on this computer.`,
    );
  }
  if (content === left.text) return;
  // Changed from elsewhere since (a review comment, say): add only that change.
  const merged = applyChange(
    left.text,
    content,
    await window.latexdo.readFile(projectId, relativePath),
  );
  if (merged === null) {
    throw new Error(
      `Someone else changed the same place in ${relativePath}. Open it and make your change again.`,
    );
  }
  await window.latexdo.writeFile(projectId, relativePath, merged);
  leftBehind.set(keyFor(projectId, relativePath), { text: content, sent: true });
}
