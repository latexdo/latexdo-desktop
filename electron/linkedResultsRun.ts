// Runs the scripts behind linked results and proposes the values they produce.
//
// A script writes latexdo-results.json as usual. Its values are collected and
// the previous file is put back, so the paper only changes for the results the
// author accepts. The caller must show the commands and get consent first: they
// come from the project folder, which someone else may have written.

import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { access, stat } from "node:fs/promises";
import path from "node:path";
import {
  gitState,
  hashInputs,
  isRecord,
  linkedResultsFile,
  parseLinkedResults,
  projectFile,
  readIfPresent,
  readLinkedResults,
  syncLinkedResultsTex,
  type LinkedResultRecord,
  type LinkedResultsReport,
  type ParsedResult,
  type WriteText,
} from "./linkedResults.js";

const maxCommands = 20;
const maxOutputLength = 64 * 1024;
const forceKillDelayMs = 3000;

export interface LinkedResultProposal {
  name: string;
  /** Missing for a result the script added. */
  oldValue?: string;
  newValue: string;
}

export type LinkedResultsRunOutcome =
  | { status: "cancelled" }
  | { status: "failed"; message: string; output: string }
  | {
      status: "review";
      /** Identifies this run when accepting its values. */
      runId: string;
      proposals: LinkedResultProposal[];
      /** Values that also changed, but belong to a script that was not run. */
      ignored: string[];
    };

export interface ResultsShell {
  file: string;
  args: string[];
}

interface PendingValue {
  proposal: LinkedResultProposal;
  /** What to store for a result the script added. */
  entry?: unknown;
  recorded?: LinkedResultRecord;
}

const activeRuns = new Map<string, AbortController>();
const pendingRuns = new Map<string, { runId: string; values: PendingValue[] }>();

export function isRunningLinkedResults(projectPath: string): boolean {
  return activeRuns.has(projectPath);
}

function assertNotRunning(projectPath: string): void {
  if (activeRuns.has(projectPath)) {
    throw new Error("The results of this paper are already being updated.");
  }
}

export function cancelLinkedResultsRun(projectPath: string): boolean {
  const run = activeRuns.get(projectPath);
  run?.abort();
  return Boolean(run);
}

export function cancelAllLinkedResultsRuns(): void {
  for (const run of activeRuns.values()) run.abort();
}

/** The person's own shell, set up as in their terminal (conda, PATH, ...). */
async function defaultShell(): Promise<ResultsShell> {
  if (process.platform === "win32") {
    return {
      file: "powershell.exe",
      args: ["-NoLogo", "-NonInteractive", "-Command"],
    };
  }
  for (const file of [process.env.SHELL, "/bin/zsh", "/bin/bash"]) {
    if (!file || !/^(zsh|bash|fish)$/.test(path.basename(file))) continue;
    const usable = await access(file).then(
      () => true,
      () => false,
    );
    if (usable) return { file, args: ["-l", "-i", "-c"] };
  }
  return { file: "/bin/sh", args: ["-c"] };
}

function killTree(child: ChildProcess, signal: NodeJS.Signals): void {
  if (!child.pid) return;
  if (process.platform === "win32") {
    spawn("taskkill.exe", ["/PID", String(child.pid), "/T", "/F"], {
      windowsHide: true,
      stdio: "ignore",
    }).on("error", () => child.kill());
    return;
  }
  try {
    process.kill(-child.pid, signal);
  } catch {
    // The group has already exited.
  }
}

function runCommand(
  command: string,
  cwd: string,
  shell: ResultsShell,
  signal: AbortSignal,
): Promise<{ code: number | null; output: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(shell.file, [...shell.args, command], {
      cwd,
      windowsHide: true,
      // Its own process group, so cancelling also stops what the script started.
      detached: process.platform !== "win32",
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    let forceKill: NodeJS.Timeout | undefined;
    const collect = (chunk: string) => {
      output = (output + chunk).slice(-maxOutputLength);
    };
    child.stdout.setEncoding("utf8").on("data", collect);
    child.stderr.setEncoding("utf8").on("data", collect);
    const stop = () => {
      killTree(child, "SIGTERM");
      forceKill = setTimeout(() => killTree(child, "SIGKILL"), forceKillDelayMs);
    };
    const finish = () => {
      clearTimeout(forceKill);
      signal.removeEventListener("abort", stop);
    };
    child.on("error", (error) => {
      finish();
      reject(error);
    });
    child.on("close", (code) => {
      finish();
      resolve({ code, output });
    });
    if (signal.aborted) stop();
    else signal.addEventListener("abort", stop, { once: true });
  });
}

/** The commands for the chosen results, each with every result it produces. */
export async function planLinkedResultsRun(
  projectPath: string,
  names: readonly string[],
): Promise<Map<string, ParsedResult[]>> {
  // A running script may have replaced the file with a partial one.
  assertNotRunning(projectPath);
  const text = await readIfPresent(await projectFile(projectPath, linkedResultsFile));
  if (text === null) throw new Error(`This paper has no ${linkedResultsFile}.`);
  const { results, problems } = parseLinkedResults(text);
  const plan = new Map<string, ParsedResult[]>();
  for (const name of names) {
    const result = results.find((candidate) => candidate.name === name);
    if (!result) {
      throw new Error(
        problems[0] ?? `${linkedResultsFile} has no usable result "${name}".`,
      );
    }
    if (!result.command) {
      throw new Error(`Result "${name}" needs a "run" command.`);
    }
    if (!result.inputs.length) {
      throw new Error(`Result "${name}" names no script or data to record.`);
    }
    plan.set(
      result.command,
      results.filter(
        (other) => other.command === result.command && other.inputs.length,
      ),
    );
  }
  if (plan.size > maxCommands) {
    throw new Error(`Run at most ${maxCommands} commands at a time.`);
  }
  return plan;
}

class RunFailure extends Error {
  constructor(
    message: string,
    readonly output = "",
  ) {
    super(message);
  }
}

async function fileStamp(filePath: string): Promise<string> {
  const info = await stat(filePath, { bigint: true }).catch(() => null);
  return info ? `${info.ino}:${info.size}:${info.mtimeNs}:${info.ctimeNs}` : "";
}

export async function runLinkedResults(
  projectPath: string,
  plan: ReadonlyMap<string, readonly ParsedResult[]>,
  writeText: WriteText,
  options: { shell?: ResultsShell; now?: () => Date } = {},
): Promise<LinkedResultsRunOutcome> {
  assertNotRunning(projectPath);
  const controller = new AbortController();
  activeRuns.set(projectPath, controller);
  pendingRuns.delete(projectPath);
  const { signal } = controller;

  try {
    const target = await projectFile(projectPath, linkedResultsFile);
    const original = await readIfPresent(target);
    if (original === null) throw new RunFailure(`${linkedResultsFile} is missing.`);
    const before = new Map(
      parseLinkedResults(original).results.map((result) => [result.name, result]),
    );
    const shell = options.shell ?? (await defaultShell());
    const values = new Map<string, PendingValue>();
    const ignored = new Set<string>();
    const restore = async () => {
      if ((await readIfPresent(target).catch(() => null)) !== original) {
        await writeText(target, original);
      }
    };

    for (const [command, expected] of plan) {
      // Taken before the run: an input edited meanwhile then shows as outdated.
      const hashes = await hashInputs(projectPath, expected);
      const missing = [...hashes].find(([, hash]) => !hash)?.[0];
      if (missing) throw new RunFailure(`${missing} is missing or cannot be read.`);
      const commits = new Map<string, Awaited<ReturnType<typeof gitState>>>();
      for (const result of expected) {
        commits.set(result.name, await gitState(projectPath, result.inputs));
      }
      if (signal.aborted) return { status: "cancelled" };

      const stamp = await fileStamp(target);
      let text: string | null;
      let output: string;
      let written: boolean;
      try {
        const run = await runCommand(command, projectPath, shell, signal);
        output = run.output;
        if (signal.aborted) return { status: "cancelled" };
        if (run.code !== 0) {
          throw new RunFailure(
            `${command} stopped with ${run.code === null ? "a signal" : `exit code ${run.code}`}.`,
            output,
          );
        }
        written = (await fileStamp(target)) !== stamp;
        text = await readIfPresent(target);
      } finally {
        await restore();
      }
      // An untouched file still holds the old values: they prove nothing.
      if (!written || text === null) {
        throw new RunFailure(
          `${command} finished without writing ${linkedResultsFile}.`,
          output,
        );
      }
      const after = parseLinkedResults(text);
      if (!isRecord(after.document.results)) {
        throw new RunFailure(after.problems[0]!, output);
      }
      const entries = after.document.results;
      const produced = new Map(after.results.map((result) => [result.name, result]));
      const recordedAt = (options.now?.() ?? new Date()).toISOString();
      for (const result of expected) {
        const next = produced.get(result.name);
        if (!next) {
          throw new RunFailure(
            `${command} did not write a usable value for "${result.name}".`,
            output,
          );
        }
        values.set(result.name, {
          proposal: {
            name: result.name,
            oldValue: result.value,
            newValue: next.value,
          },
          recorded: {
            value: next.value,
            recordedAt,
            ...(result.run ? { run: result.run } : {}),
            ...commits.get(result.name),
            inputs: Object.fromEntries(
              result.inputs.map((input) => [input, hashes.get(input)!]),
            ),
          },
        });
      }
      for (const [name, next] of produced) {
        const previous = before.get(name);
        if (!previous) {
          values.set(name, {
            proposal: { name, newValue: next.value },
            entry: entries[name],
          });
        } else if (
          previous.value !== next.value &&
          !expected.some((r) => r.name === name)
        ) {
          ignored.add(name);
        }
      }
    }

    const runId = randomUUID();
    pendingRuns.set(projectPath, { runId, values: [...values.values()] });
    return {
      status: "review",
      runId,
      proposals: [...values.values()].map((value) => value.proposal),
      ignored: [...ignored].filter((name) => !values.has(name)),
    };
  } catch (error) {
    if (signal.aborted) return { status: "cancelled" };
    return {
      status: "failed",
      message: error instanceof Error ? error.message : String(error),
      output: error instanceof RunFailure ? error.output : "",
    };
  } finally {
    activeRuns.delete(projectPath);
  }
}

/** Writes and records the accepted values of the last run; drops the others. */
export async function acceptLinkedResults(
  projectPath: string,
  runId: string,
  names: readonly string[],
  writeText: WriteText,
): Promise<LinkedResultsReport> {
  const pending = pendingRuns.get(projectPath);
  if (pending?.runId !== runId || activeRuns.has(projectPath)) {
    throw new Error("These values are from an earlier run. Update the results again.");
  }
  const accepted = names.map((name) => {
    const value = pending.values.find((candidate) => candidate.proposal.name === name);
    if (!value) throw new Error(`The run produced no result "${name}".`);
    return value;
  });
  const target = await projectFile(projectPath, linkedResultsFile);
  // Read again: the file may have been edited while the values were reviewed.
  const text = await readIfPresent(target);
  const { document, problems } = parseLinkedResults(text ?? "");
  const entries = document.results;
  if (!isRecord(entries)) throw new Error(problems[0]);
  for (const { proposal, entry, recorded } of accepted) {
    const current = entries[proposal.name];
    if (recorded) {
      if (!isRecord(current)) {
        throw new Error(`"${proposal.name}" was removed from ${linkedResultsFile}.`);
      }
      Object.assign(current, { value: proposal.newValue, recorded });
    } else if (current === undefined) {
      // A script cannot vouch for its own values.
      const { recorded: _claimed, ...added } = isRecord(entry)
        ? entry
        : { value: entry };
      entries[proposal.name] = added;
    }
  }
  if (accepted.length) {
    await writeText(target, `${JSON.stringify(document, null, 2)}\n`);
    await syncLinkedResultsTex(projectPath, writeText);
  }
  pendingRuns.delete(projectPath);
  return await readLinkedResults(projectPath);
}
