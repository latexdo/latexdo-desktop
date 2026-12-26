import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readLinkedResults } from "./linkedResults.js";
import {
  acceptLinkedResults,
  cancelAllLinkedResultsRuns,
  cancelLinkedResultsRun,
  isRunningLinkedResults,
  planLinkedResultsRun,
  runLinkedResults,
  type LinkedResultsRunOutcome,
} from "./linkedResultsRun.js";

let root: string;
const at = (name: string) => path.join(root, name);
const write = (target: string, content: string) => writeFile(target, content);
const json = () => readFile(at("latexdo-results.json"), "utf8");
const save = (results: unknown) =>
  writeFile(at("latexdo-results.json"), JSON.stringify({ results }));
const shell = { file: "/bin/sh", args: ["-c"] };
const node = `"${process.execPath}"`;
const run = async (...names: string[]) =>
  runLinkedResults(root, await planLinkedResultsRun(root, names), write, { shell });
const writes = (results: unknown) =>
  `require("fs").writeFileSync("latexdo-results.json", ${JSON.stringify(JSON.stringify({ results }))});`;

function review(outcome: LinkedResultsRunOutcome) {
  if (outcome.status !== "review") throw new Error(JSON.stringify(outcome));
  return outcome;
}

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "latexdo-run-"));
  await save({
    acc: { value: "94.2", script: "eval.js", run: `${node} eval.js`, unit: "%" },
    f1: { value: "0.90", script: "eval.js", run: `${node} eval.js` },
    other: { value: "1", script: "other.js", run: `${node} other.js` },
  });
  await writeFile(at("other.js"), "");
});
afterEach(() => rm(root, { recursive: true, force: true }));

// The commands use a POSIX shell.
describe.skipIf(process.platform === "win32")("running linked results", () => {
  it("proposes values without changing the paper, then stores only the accepted ones", async () => {
    // Writes bare values and drops every other field.
    await writeFile(
      at("eval.js"),
      writes({ acc: 95.1, f1: "0.90", other: 2, extra: 3 }),
    );
    const before = await json();
    const outcome = review(await run("acc"));
    expect(outcome.proposals).toEqual([
      { name: "acc", oldValue: "94.2", newValue: "95.1" },
      { name: "f1", oldValue: "0.90", newValue: "0.90" },
      { name: "extra", newValue: "3" },
    ]);
    expect(outcome.ignored).toEqual(["other"]);
    expect(await json()).toBe(before);

    const report = await acceptLinkedResults(
      root,
      outcome.runId,
      ["acc", "extra"],
      write,
    );
    expect(report.results).toMatchObject([
      { name: "acc", value: "95.1", status: "current" },
      { name: "f1", value: "0.90", status: "unrecorded" },
      { name: "other", value: "1", status: "unrecorded" },
      { name: "extra", value: "3", status: "untraced" },
    ]);
    expect(JSON.parse(await json()).results.acc).toMatchObject({ unit: "%" });
    expect(await readFile(at("latexdo-results.tex"), "utf8")).toContain("95.1");
    await expect(
      acceptLinkedResults(root, outcome.runId, ["f1"], write),
    ).rejects.toThrow("earlier run");
  });

  it("shows a result as outdated when its script was edited during the run", async () => {
    await writeFile(
      at("eval.js"),
      `${writes({ acc: 1, f1: 1 })} require("fs").appendFileSync("eval.js", "//");`,
    );
    const { runId } = review(await run("acc"));
    await acceptLinkedResults(root, runId, ["acc"], write);
    expect((await readLinkedResults(root)).results[0].status).toBe("outdated");
  });

  it.each([
    [
      "the script fails",
      `${writes({ acc: 5 })} console.log("boom"); process.exit(3)`,
      /3/,
    ],
    ["nothing is written", "", /without writing/],
    ["a value is missing", writes({ acc: 5 }), /"f1"/],
    [
      "the file is broken",
      `require("fs").writeFileSync("latexdo-results.json", "{")`,
      /JSON/,
    ],
  ])("keeps the old values when %s", async (_name, script, message) => {
    await writeFile(at("eval.js"), script);
    const before = await json();
    const outcome = await run("acc");
    expect(outcome).toMatchObject({
      status: "failed",
      message: expect.stringMatching(message),
    });
    if (script.includes("boom")) expect(outcome).toMatchObject({ output: "boom\n" });
    expect(await json()).toBe(before);
    expect(isRunningLinkedResults(root)).toBe(false);
  });

  it("stops the script and everything it started", async () => {
    await writeFile(
      at("eval.js"),
      `${writes({ acc: 5 })}
       const child = require("child_process").spawn("sleep", ["60"], { stdio: "inherit" });
       require("fs").writeFileSync("pid", String(child.pid));
       setInterval(() => {}, 1000);`,
    );
    const before = await json();
    const outcome = run("acc");
    const pid = await vi.waitFor(
      async () => {
        const text = await readFile(at("pid"), "utf8");
        expect(text).toMatch(/^\d+$/);
        return Number(text);
      },
      { timeout: 10_000 },
    );
    await expect(run("acc")).rejects.toThrow("already");
    expect(cancelLinkedResultsRun(root)).toBe(true);
    expect(await outcome).toEqual({ status: "cancelled" });
    expect(await json()).toBe(before);
    await vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow());
  }, 20_000);

  it("lets quitting wait until the paper's own file is back", async () => {
    expect(cancelAllLinkedResultsRuns()).toBeNull();
    await writeFile(
      at("eval.js"),
      `${writes({ acc: 5 })} require("fs").writeFileSync("ran", ""); setInterval(() => {}, 1000);`,
    );
    const before = await json();
    const outcome = run("acc");
    await vi.waitFor(() => readFile(at("ran")), { timeout: 10_000 });
    expect(await json()).not.toBe(before);
    await cancelAllLinkedResultsRuns();
    expect(await json()).toBe(before);
    expect(isRunningLinkedResults(root)).toBe(false);
    expect(await outcome).toEqual({ status: "cancelled" });
  }, 20_000);

  it("refuses results that cannot be computed or traced", async () => {
    await save({ bare: 1, noInput: { value: 1, run: "true" } });
    await expect(run("bare")).rejects.toThrow('"run"');
    await expect(run("noInput")).rejects.toThrow("no script or data");
    await expect(run("absent")).rejects.toThrow("absent");
  });
});
