/*
 * Notices that LatexDo itself crashed the last time. When the main process
 * dies in native code nothing of ours runs any more, so nothing is recorded:
 * the only traces are a session that never ended and the crash file Chromium
 * writes. Both are required, since a power cut or a forced quit is no bug.
 *
 * Crash files hold memory, which can hold the person's text. They never leave
 * the computer and are deleted once they have been counted.
 */

import {
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

interface SessionRecord {
  startedAt: number;
  /** It ended normally, or its crash was already recorded. */
  ended: boolean;
}

function crashFiles(directory: string, depth = 2): string[] {
  try {
    return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) return depth > 0 ? crashFiles(file, depth - 1) : [];
      return entry.isFile() && entry.name.endsWith(".dmp") ? [file] : [];
    });
  } catch {
    return [];
  }
}

export interface SessionWatch {
  /** The last session ended in a crash that nothing recorded. */
  previousCrashed: boolean;
  /** Call when quitting, or once this session's crash was recorded. */
  end: () => void;
  /** Deletes crash files of a process whose crash was recorded another way. */
  discardCrashFiles: () => void;
}

export function watchSession(options: {
  userDataPath: string;
  crashFilesPath: string;
  now?: () => number;
}): SessionWatch {
  const file = path.join(options.userDataPath, "crash-reports", "session.json");
  const write = (record: SessionRecord) => {
    try {
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, JSON.stringify(record), "utf8");
    } catch {
      // Watching for crashes must never cause one.
    }
  };
  let previous: SessionRecord | null = null;
  try {
    const value = JSON.parse(readFileSync(file, "utf8")) as Partial<SessionRecord>;
    if (typeof value?.startedAt === "number")
      previous = { startedAt: value.startedAt, ended: value.ended === true };
  } catch {
    // The first session, or an unreadable record.
  }

  let previousCrashed = false;
  for (const crashFile of crashFiles(options.crashFilesPath)) {
    try {
      if (
        previous &&
        !previous.ended &&
        statSync(crashFile).mtimeMs > previous.startedAt
      )
        previousCrashed = true;
      rmSync(crashFile, { force: true });
    } catch {
      // Still being written, or gone already.
    }
  }

  const current = { startedAt: (options.now ?? Date.now)(), ended: false };
  write(current);
  return {
    previousCrashed,
    end: () => {
      if (current.ended) return;
      current.ended = true;
      write(current);
    },
    discardCrashFiles: () => {
      for (const crashFile of crashFiles(options.crashFilesPath)) {
        try {
          rmSync(crashFile, { force: true });
        } catch {
          // Still being written; the next start removes it.
        }
      }
    },
  };
}
