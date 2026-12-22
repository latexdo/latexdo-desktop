// While scripts run, latexdo-results.json may hold values nobody accepted.
// LatexDo and its MCP server are separate programs, so the lock is a file.

import { createHash } from "node:crypto";
import { readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

function lockPath(folder: string): string {
  let canonical = path.resolve(folder);
  try {
    canonical = realpathSync(canonical);
  } catch {
    // A missing folder fails later, with a better message.
  }
  const id = createHash("sha256").update(canonical).digest("hex").slice(0, 32);
  return path.join(os.tmpdir(), `latexdo-results-${id}.lock`);
}

function owner(file: string): number | null {
  try {
    const pid = Number(readFileSync(file, "utf8"));
    return Number.isInteger(pid) && pid > 0 ? pid : null;
  } catch {
    return null;
  }
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

export function isFolderLocked(folder: string): boolean {
  const pid = owner(lockPath(folder));
  return pid !== null && isAlive(pid);
}

/** Returns the function that releases it. */
export function lockFolder(folder: string): () => void {
  const file = lockPath(folder);
  // Left behind by a program that crashed.
  if (!isFolderLocked(folder)) rmSync(file, { force: true });
  try {
    writeFileSync(file, String(process.pid), { flag: "wx" });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    throw new Error("The results of this paper are already being updated.", {
      cause: error,
    });
  }
  return () => {
    if (owner(file) === process.pid) rmSync(file, { force: true });
  };
}
