import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { groupProblems, problemReport, readLogTail } from "./problemLog.js";

const scrub = { homeDir: "/Users/ada", userName: "ada" };
const event = (more: object = {}, error: object = {}) =>
  JSON.stringify({
    schemaVersion: 1,
    recordedAt: "2026-12-20T10:00:00.000Z",
    kind: "renderer-error",
    severity: "error",
    processType: "main",
    appVersion: "1.9.0",
    error: {
      name: "TypeError",
      message: "a is undefined",
      stack: "TypeError: a is undefined\n    at draw (/Users/ada/app/panel.js:4:2)",
      ...error,
    },
    ...more,
  });

let folder: string;
beforeEach(async () => {
  folder = await mkdtemp(path.join(os.tmpdir(), "latexdo-problems-"));
});
afterEach(() => rm(folder, { recursive: true, force: true }));

describe("problem log", () => {
  it("groups repeats, newest first, without anything private", () => {
    const log = [
      event(),
      event(
        { kind: "previous-session-crash", severity: "fatal" },
        { stack: undefined },
      ),
      event({ recordedAt: "2026-12-24T10:00:00.000Z", appVersion: "2.0.0" }),
      event({ severity: "info", kind: "pending-update" }),
      "not json",
      '{"schemaVersion":1',
    ].join("\n");
    const problems = groupProblems(log, scrub);
    expect(problems).toMatchObject([
      {
        title: "TypeError: a is undefined",
        type: "error",
        where: "window",
        count: 2,
        firstAt: "2026-12-20T10:00:00.000Z",
        lastAt: "2026-12-24T10:00:00.000Z",
        versions: ["2.0.0", "1.9.0"],
      },
      { title: "LatexDo closed unexpectedly", type: "crash", where: "app", count: 1 },
    ]);
    expect(JSON.stringify(problems)).not.toContain("ada");
    const report = problemReport(
      log,
      problems[0].id,
      { appVersion: "2.0.1" } as never,
      scrub,
    );
    expect(report).toMatchObject({
      occurrences: 2,
      environment: { appVersion: "2.0.0" },
    });
    expect(JSON.stringify(report)).not.toContain("ada");
    expect(problemReport(log, "nope", {} as never, scrub)).toBeNull();
  });

  it("measures freezes, and leaves out what is harmless", () => {
    const freeze = (durationMs: number, hidden = false) =>
      event(
        {
          kind: "renderer-freeze",
          severity: "warning",
          context: { durationMs, hidden },
        },
        {
          name: "Freeze",
          message: `The interface paused for ${durationMs} ms.`,
          stack: undefined,
        },
      );
    const log = [
      freeze(1930),
      freeze(480),
      freeze(60_000, true),
      event({}, { name: "Canceled", message: "Canceled" }),
      event(
        {},
        { name: "RenderingCancelledException", message: "Rendering cancelled" },
      ),
      event({}, { message: "ResizeObserver loop completed" }),
    ].join("\n");
    expect(groupProblems(log, scrub)).toMatchObject([
      {
        type: "freeze",
        title: "The window froze for a moment",
        count: 2,
        longest: 1930,
      },
    ]);
  });

  it("reads only the end of a long log, from the start of a line", async () => {
    const file = path.join(folder, "runtime.jsonl");
    expect(await readLogTail(file)).toBe("");
    await writeFile(file, `${"x".repeat(2_000_000)}\n${event()}\n`);
    expect(await readLogTail(file)).toBe(`${event()}\n`);
  });
});
