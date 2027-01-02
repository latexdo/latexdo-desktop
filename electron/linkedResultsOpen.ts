// Gets the paper, code and data behind a PDF as an ordinary folder that can be
// edited. Fetching runs nothing: whether to trust the folder is asked when it is
// opened, and running its scripts is asked every time.

import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import path from "node:path";
import {
  linkedResultsFile,
  parseLinkedResults,
  projectFile,
  readIfPresent,
} from "./linkedResults.js";
import { repositoryUrl } from "./linkedResultsReproduce.js";
import { runProcess } from "./runProcess.js";

export function folderNameForRepository(repository: string): string {
  const last = decodeURIComponent(
    new URL(repository).pathname.split("/").filter(Boolean).pop() ?? "",
  );
  const name = last
    .replace(/\.git$/i, "")
    .replace(/[^\w.-]+/g, "-")
    .replace(/^[.-]+|[.-]+$/g, "")
    .slice(0, 80);
  return name || "paper";
}

export function paperRepository(manifest: string): string {
  const repository = repositoryUrl(parseLinkedResults(manifest).document.repository);
  if (!repository) throw new Error("The PDF gives no https address for its files.");
  return repository;
}

let active: AbortController | null = null;

export function cancelOpeningPaper(): boolean {
  active?.abort();
  return Boolean(active);
}

/** A repository can hold several papers: take the one the PDF was made from. */
async function findPaper(folder: string, manifest: string): Promise<string | null> {
  const listed = await runProcess(
    "git",
    ["ls-files", "-z", "--", linkedResultsFile, `**/${linkedResultsFile}`],
    { cwd: folder, signal: AbortSignal.timeout(30_000) },
  );
  const wanted = parseLinkedResults(manifest).results;
  let best: { paper: string; score: number } | null = null;
  for (const file of listed.output.split("\0").filter(Boolean).slice(0, 200)) {
    // A link could lead outside the folder that was just fetched.
    const text = await projectFile(folder, file).then(readIfPresent, () => null);
    if (text === null) continue;
    const found = new Map(
      parseLinkedResults(text).results.map((result) => [result.name, result.value]),
    );
    const score = wanted.reduce(
      (sum, { name, value }) =>
        sum + (found.get(name) === value ? 2 : found.has(name) ? 1 : 0),
      0,
    );
    if (score > (best?.score ?? 0)) {
      best = { paper: path.dirname(path.join(folder, file)), score };
    }
  }
  return best?.paper ?? null;
}

export type FetchedPaper =
  | { status: "cancelled" }
  | {
      status: "done";
      paper: string;
      /** False: only the code was found. */ found: boolean;
    };

/** `folder` must not exist yet. */
export async function fetchPaper(
  manifest: string,
  folder: string,
  options: { repository?: string; gitProtocol?: "https" | "file" } = {},
): Promise<FetchedPaper> {
  const repository = options.repository ?? paperRepository(manifest);
  if (active) throw new Error("Another paper is already being fetched.");
  if (existsSync(folder)) throw new Error(`${folder} already exists.`);
  const controller = new AbortController();
  active = controller;
  let done = false;
  try {
    const { code, output } = await runProcess(
      "git",
      [
        ...["-c", "protocol.allow=never"],
        ...["-c", `protocol.${options.gitProtocol ?? "https"}.allow=always`],
        ...["clone", "-q", "--", repository, folder],
      ],
      {
        cwd: path.dirname(folder),
        signal: controller.signal,
        env: { ...process.env, GIT_TERMINAL_PROMPT: "0", LC_ALL: "C" },
      },
    );
    if (controller.signal.aborted) return { status: "cancelled" };
    if (code !== 0) {
      throw new Error(
        `Could not fetch ${repository}. It may be private or no longer there.\n${output.trim().slice(-500)}`.trim(),
      );
    }
    const paper = await findPaper(folder, manifest);
    done = true;
    return { status: "done", paper: paper ?? folder, found: paper !== null };
  } finally {
    active = null;
    // Only what this call created.
    if (!done)
      await rm(folder, { recursive: true, force: true }).catch(() => undefined);
  }
}
