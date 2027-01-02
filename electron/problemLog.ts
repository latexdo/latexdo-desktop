/*
 * The crashes and errors LatexDo recorded on this computer, grouped so that one
 * bug is one line. Names, folders, addresses and keys are removed before
 * anything is shown, copied or put in a report.
 */

import { open } from "node:fs/promises";
import {
  buildCrashReport,
  fingerprintFor,
  scrubText,
  triageDiagnostic,
  type CrashReport,
  type CrashReportEnvironment,
  type ScrubOptions,
} from "./crashReportTriage.js";
import type { DiagnosticEvent } from "./diagnostics.js";

export type ProblemType = "crash" | "freeze" | "error";

export interface RecordedProblem {
  id: string;
  title: string;
  /** A crash closed the app or a window; an error made one action fail. */
  type: ProblemType;
  /** The longest freeze, in milliseconds. */
  longest?: number;
  where: "app" | "window";
  count: number;
  firstAt: string;
  lastAt: string;
  /** Versions of LatexDo it happened in, newest first. */
  versions: string[];
  stack: string;
}

const maxBytes = 2_000_000;
const maxProblems = 50;
const crashKinds = new Set<DiagnosticEvent["kind"]>([
  "fatal-startup",
  "uncaught-exception",
  "previous-session-crash",
  "renderer-load-failure",
  "renderer-process-gone",
  "child-process-gone",
  "renderer-react-error",
]);
/** Written down, but nothing went wrong in LatexDo. */
const harmless = new Set([
  "cancelled operation",
  "benign browser layout warning",
  "opaque cross-origin script error",
  "already recorded by the main process",
  "code outside LatexDo",
]);
const plainTitles: Partial<Record<DiagnosticEvent["kind"], string>> = {
  "previous-session-crash": "LatexDo closed unexpectedly",
  "renderer-unresponsive": "The window stopped responding",
  "renderer-freeze": "The window froze for a moment",
};

/** The end of the log: the newest problems, however long it has grown. */
export async function readLogTail(file: string): Promise<string> {
  let handle;
  try {
    handle = await open(file, "r");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "";
    throw error;
  }
  try {
    const { size } = await handle.stat();
    const length = Math.min(size, maxBytes);
    const buffer = Buffer.alloc(length);
    const { bytesRead } = await handle.read(buffer, 0, length, size - length);
    const text = buffer.toString("utf8", 0, bytesRead);
    // Started in the middle of a line.
    return size > length ? text.slice(text.indexOf("\n") + 1) : text;
  } finally {
    await handle.close();
  }
}

function parseEvents(log: string): DiagnosticEvent[] {
  return log.split("\n").flatMap((line) => {
    if (!line.trim()) return [];
    try {
      const event = JSON.parse(line) as DiagnosticEvent;
      return event?.schemaVersion === 1 &&
        typeof event.kind === "string" &&
        typeof event.recordedAt === "string" &&
        typeof event.error?.message === "string" &&
        isProblem(event)
        ? [event]
        : [];
    } catch {
      // Cut off when the app went down.
      return [];
    }
  });
}

function isProblem(event: DiagnosticEvent): boolean {
  if (event.severity === "info" || /cancel/i.test(event.error.name)) return false;
  // A hidden window is slowed down on purpose.
  if (event.kind === "renderer-freeze") return event.context?.hidden !== true;
  const verdict = triageDiagnostic(event);
  return verdict.report || !harmless.has(verdict.reason);
}

function identify(event: DiagnosticEvent) {
  const verdict = triageDiagnostic(event);
  const type: ProblemType =
    event.kind === "renderer-freeze" || event.kind === "renderer-unresponsive"
      ? "freeze"
      : (verdict.report ? verdict.category === "crash" : crashKinds.has(event.kind))
        ? "crash"
        : "error";
  const [message] = event.error.message.split("\n");
  return {
    id: verdict.report ? verdict.fingerprint : fingerprintFor(event.kind, event.error),
    type,
    title:
      plainTitles[event.kind] ??
      (verdict.report ? verdict.title : message || event.error.name),
  };
}

/** Newest first. */
export function groupProblems(log: string, scrub: ScrubOptions): RecordedProblem[] {
  const problems = new Map<string, RecordedProblem>();
  for (const event of parseEvents(log).reverse()) {
    const { id, type, title } = identify(event);
    const paused = event.context?.durationMs;
    const longest = typeof paused === "number" ? Math.round(paused) : 0;
    const known = problems.get(id);
    if (known) {
      known.count += 1;
      known.firstAt = event.recordedAt;
      if (type === "crash") known.type = type;
      if (longest) known.longest = Math.max(known.longest ?? 0, longest);
      if (!known.versions.includes(event.appVersion))
        known.versions.push(event.appVersion);
    } else if (problems.size < maxProblems) {
      problems.set(id, {
        id,
        type,
        ...(longest ? { longest } : {}),
        title: scrubText(title, scrub).slice(0, 200),
        // The app writes down the window's problems too, so the kind tells.
        where: event.kind.startsWith("renderer-") ? "window" : "app",
        count: 1,
        firstAt: event.recordedAt,
        lastAt: event.recordedAt,
        versions: [event.appVersion],
        stack: scrubText(event.error.stack ?? event.error.message, scrub),
      });
    }
  }
  return [...problems.values()];
}

/** The latest time a problem happened, as a report with nothing private in it. */
export function problemReport(
  log: string,
  id: string,
  environment: CrashReportEnvironment,
  scrub: ScrubOptions,
): CrashReport | null {
  const same = parseEvents(log).filter((event) => identify(event).id === id);
  const event = same.at(-1);
  if (!event) return null;
  const { type, title } = identify(event);
  return {
    ...buildCrashReport(
      event,
      {
        report: true,
        category: type === "crash" ? "crash" : "error",
        title,
        fingerprint: id,
      },
      { ...environment, appVersion: event.appVersion },
      { ...scrub, id },
    ),
    occurrences: same.length,
  };
}
