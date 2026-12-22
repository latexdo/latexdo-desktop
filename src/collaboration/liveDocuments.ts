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

/** Writes a project file; an open shared one changes as if it were typed. */
export async function writeProjectFile(
  projectId: string,
  relativePath: string,
  content: string,
): Promise<void> {
  const live = liveDocument(projectId, relativePath);
  if (!live) {
    await window.latexdo.writeFile(projectId, relativePath, content);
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
  document: Pick<OpenDocument, "relativePath" | "content">,
): Promise<void> {
  const { relativePath, content } = document;
  // Typing in a shared file is already on its way: wait for it to arrive.
  const live = liveDocument(projectId, relativePath);
  if (live) return live.flush();
  const left =
    projectId === sharedProjectId
      ? leftBehind.get(keyFor(projectId, relativePath))
      : null;
  if (!left) return window.latexdo.writeFile(projectId, relativePath, content);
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
