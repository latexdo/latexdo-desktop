// @vitest-environment node
/*
 * The app and the report server each decide what a crash report may contain.
 * When they disagree, a real crash is refused and nobody hears about it, so
 * every kind the app reports goes through the server's own parser here.
 */
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { DiagnosticEvent, DiagnosticKind } from "./diagnostics.js";
import { serializeError } from "./diagnostics.js";
import { buildCrashReport, triageDiagnostic } from "./crashReportTriage.js";

interface ServerModule {
  parseSubmission: (body: unknown) => {
    report: {
      kind: string;
      error: { message: string; stack?: string };
      environment: { commit?: string; builtAt?: string };
    };
  };
  isRegression: (
    environment: { appVersion: string; builtAt?: string },
    fix: { fixedIn: string | null; fixedAt: number | null },
  ) => boolean;
}
// Loaded by path: the server is its own package, outside this TypeScript project.
const server = (await import(
  /* @vite-ignore */ fileURLToPath(
    new URL("../collaborations/reports/src/report.ts", import.meta.url),
  )
)) as ServerModule;

const environment = {
  appVersion: "1.0.0",
  platform: "win32",
  arch: "x64",
  osVersion: "10.0.26100",
  electron: "43.8.3",
  chrome: "150.0.0",
  node: "24.0.0",
  commit: "15105ca33c3151ea492a824cfde905688f213d0d",
  builtAt: "2026-11-22T17:50:00.000Z",
};

function submit(kind: DiagnosticKind, error: Error, context?: Record<string, unknown>) {
  const event: DiagnosticEvent = {
    schemaVersion: 1,
    recordedAt: "2026-12-01T10:00:00.000Z",
    kind,
    severity: "error",
    processType: "main",
    appVersion: "1.0.0",
    platform: "win32",
    arch: "x64",
    pid: 1,
    error: serializeError(error),
    ...(context ? { context } : {}),
  };
  const verdict = triageDiagnostic(event);
  if (!verdict.report) throw new Error(`The app dropped it: ${verdict.reason}`);
  const report = buildCrashReport(event, verdict, environment, { id: randomUUID() });
  const body = JSON.parse(
    JSON.stringify({ report, reporter: randomUUID() }),
  ) as unknown;
  return server.parseSubmission(body).report;
}

function appError(message: string, name = "TypeError", frames = 1): Error {
  const error = new Error(message);
  error.name = name;
  error.stack = [
    `${name}: ${message}`,
    ...Array.from(
      { length: frames },
      (_, index) => `    at fn${index} (latexdo://app/assets/index-abc123.js:1:1)`,
    ),
  ].join("\n");
  return error;
}

describe("what the app sends, the server accepts", () => {
  const kinds: Array<[DiagnosticKind, Record<string, unknown>?]> = [
    ["fatal-startup"],
    ["uncaught-exception"],
    ["unhandled-rejection"],
    ["request-error", { source: "project:open" }],
    ["previous-session-crash"],
    ["renderer-load-failure"],
    ["renderer-process-gone", { reason: "crashed", exitCode: 5 }],
    ["child-process-gone", { reason: "oom", type: "GPU" }],
    ["renderer-error"],
    ["renderer-unhandled-rejection"],
    ["renderer-react-error", { componentStack: "at Editor" }],
  ];
  it.each(kinds)("%s", (kind, context) => {
    expect(submit(kind, appError("x is undefined"), context).kind).toBe(kind);
  });

  it("a broken installation, though it reads like a network problem", () => {
    const report = submit(
      "renderer-unhandled-rejection",
      appError("Failed to fetch dynamically imported module: latexdo://app/a.js"),
    );
    expect(report.error.message).toContain("dynamically imported module");
  });

  it("a stack longer than the limit, cut instead of refused", () => {
    const error = appError("deep");
    error.stack = `TypeError: deep\n    at ${"f".repeat(20_000)} (latexdo://app/assets/index-abc123.js:1:1)`;
    expect(submit("uncaught-exception", error).error.stack).toHaveLength(12_000);
  });

  it("which build crashed", () => {
    expect(submit("uncaught-exception", appError("x")).environment).toMatchObject({
      commit: environment.commit,
      builtAt: environment.builtAt,
    });
  });
});

describe("isRegression", () => {
  const fixedAt = Date.parse("2026-12-01T00:00:00Z");
  const before = "2026-11-22T00:00:00Z";
  const after = "2026-12-05T00:00:00Z";
  it.each([
    ["an older version", { appVersion: "1.0.0" }, "1.1.0", false],
    ["a newer version", { appVersion: "1.2.0" }, "1.1.0", true],
    ["the fixed version", { appVersion: "1.1.0" }, "1.1.0", true],
    ["an older build of it", { appVersion: "1.1.0", builtAt: before }, "1.1.0", false],
    ["a newer build of it", { appVersion: "1.1.0", builtAt: after }, "1.1.0", true],
    ["no version, newer build", { appVersion: "1.0.0", builtAt: after }, null, true],
    ["no version, unknown build", { appVersion: "1.0.0" }, null, false],
  ])("%s", (_name, reported, fixedIn, expected) => {
    expect(server.isRegression(reported, { fixedIn, fixedAt })).toBe(expected);
  });
});
