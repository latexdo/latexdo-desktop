import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addBaselines, linkResult } from "./linkedResultsEdit.js";
import { isRunningLinkedResults } from "./linkedResultsRun.js";
import { LinkedResultsMcp } from "./mcpServer.js";
import { mcpSetupCommands } from "./mcpSetup.js";
import { lockFolder } from "./resultsLock.js";

let root: string;
let server: LinkedResultsMcp;
let sent: Array<Record<string, any>>;
const at = (name: string) => path.join(root, name);
const write = (target: string, content: string) => writeFile(target, content);
const results = async () =>
  JSON.parse(await readFile(at("latexdo-results.json"), "utf8")).results;

async function request(method: string, params: object = {}) {
  await server.receive(JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }));
  return sent.pop()!;
}
async function call(name: string, args: object = {}) {
  const { result } = await request("tools/call", { name, arguments: args });
  const { text } = result.content[0];
  return result.isError ? { error: text } : JSON.parse(text);
}

beforeEach(async () => {
  root = await realpath(await mkdtemp(path.join(os.tmpdir(), "latexdo-mcp-")));
  sent = [];
  server = new LinkedResultsMcp(root, (message) => sent.push(message as never), {
    version: "1.2.3",
    waitMs: 10_000,
  });
});
afterEach(async () => {
  await server.close();
  await rm(root, { recursive: true, force: true });
});

describe("the MCP protocol", () => {
  it("answers clients that still shake hands", async () => {
    const { result } = await request("initialize", { protocolVersion: "2025-06-18" });
    expect(result).toMatchObject({
      protocolVersion: "2025-06-18",
      serverInfo: { name: "latexdo", version: "1.2.3" },
    });
    const unknown = await request("initialize", { protocolVersion: "1999-01-01" });
    expect(unknown.result.protocolVersion).toBe("2025-11-25");
    const list = await request("tools/list");
    expect(list.result.tools).toHaveLength(7);
    expect(list.result).not.toHaveProperty("resultType");
  });

  it("answers current clients, which name the version each time", async () => {
    const meta = (version: string) => ({
      _meta: { "io.modelcontextprotocol/protocolVersion": version },
    });
    const { result } = await request("server/discover", meta("2026-07-28"));
    expect(result).toMatchObject({
      resultType: "complete",
      supportedVersions: ["2026-07-28"],
    });
    const list = await request("tools/list", meta("2026-07-28"));
    expect(list.result).toMatchObject({ resultType: "complete", cacheScope: "public" });
    const { error } = await request("tools/list", meta("1900-01-01"));
    expect(error).toMatchObject({ code: -32022, data: { requested: "1900-01-01" } });
  });

  it("reports mistakes and ignores notifications", async () => {
    await server.receive("not json");
    expect(sent.pop()).toMatchObject({ id: null, error: { code: -32700 } });
    expect((await request("nope")).error.code).toBe(-32601);
    expect((await request("tools/call", { name: "toString" })).error.code).toBe(-32602);
    await server.receive('{"jsonrpc":"2.0","method":"notifications/initialized"}');
    expect(sent).toEqual([]);
  });
});

describe.skipIf(process.platform === "win32")("the tools", () => {
  const script = (value: string) =>
    `printf '{"results":{"acc":{"value":"${value}"}}}' > latexdo-results.json`;

  it("links, runs and updates a result once it is accepted", async () => {
    await writeFile(at("eval.sh"), script("95.5"));
    await call("link_result", { name: "acc", value: "94.2", script: "eval.sh" });
    const listed = await call("list_results");
    expect(listed.results[0]).toMatchObject({ status: "unrecorded" });
    const run = await call("run_results", { commands: [listed.results[0].command] });
    expect(run).toMatchObject({
      status: "review",
      proposals: [{ name: "acc", oldValue: "94.2", newValue: "95.5" }],
    });
    expect((await results()).acc.value).toBe("94.2");
    const accepted = await call("accept_results", { runId: run.runId, names: ["acc"] });
    expect(accepted.results[0]).toMatchObject({ value: "95.5", status: "current" });
    expect(
      (await call("accept_results", { runId: run.runId, names: ["acc"] })).error,
    ).toBe("This run has no values to accept.");
  });

  it("only runs commands the file has, in the folder it was started in", async () => {
    await writeFile(at("eval.sh"), "");
    await call("link_result", { name: "acc", value: "1", script: "eval.sh" });
    expect((await call("run_results", { commands: ["rm -rf x"] })).error).toContain(
      "No result",
    );
    expect((await call("list_results", { folder: ".." })).error).toContain("escapes");
    expect((await call("list_results", { folders: "x" })).error).toContain('"folders"');
    expect((await call("list_results", { folder: "none" })).error).toContain("no none");
  });

  it("returns early from a slow run, which can be stopped", async () => {
    server = new LinkedResultsMcp(root, (message) => sent.push(message as never), {
      waitMs: 100,
    });
    await writeFile(at("eval.sh"), "sleep 30");
    await call("link_result", { name: "acc", value: "1", script: "eval.sh" });
    const [{ command }] = (await call("list_results")).results;
    const run = await call("run_results", { commands: [command] });
    expect(run.status).toBe("running");
    expect((await call("link_result", { name: "b", value: "1" })).error).toContain(
      "Wait",
    );
    const deadline = Date.now() + 8000;
    let state = await call("wait_for_results", { runId: run.runId, stop: true });
    while (state.status === "running" && Date.now() < deadline) {
      state = await call("wait_for_results", { runId: run.runId });
    }
    expect(state.status).toBe("cancelled");
  });

  it("stops the scripts when the call is cancelled", async () => {
    await writeFile(at("eval.sh"), "sleep 30");
    await call("link_result", { name: "acc", value: "1", script: "eval.sh" });
    const [{ command }] = (await call("list_results")).results;
    const pending = request("tools/call", {
      name: "run_results",
      arguments: { commands: [command] },
    });
    await expect.poll(() => isRunningLinkedResults(root)).toBe(true);
    await server.receive(
      '{"jsonrpc":"2.0","method":"notifications/cancelled","params":{"requestId":1}}',
    );
    expect(await pending).toBeUndefined();
    expect(isRunningLinkedResults(root)).toBe(false);
  });
});

describe("baselines", () => {
  const pdf = {
    fileName: "Smith & Co (2024).pdf",
    sha256: "abc",
    manifest: JSON.stringify({
      repository: "https://example.org/smith",
      results: { acc: { value: "91.0%", script: "a.py" }, text: "n/a" },
    }),
  };

  it("keeps another paper's value, its source and the difference", async () => {
    await linkResult(root, { name: "ours", value: "94.2%", script: "e.py" }, write);
    const { names, report } = await addBaselines(
      root,
      pdf,
      [{ result: "acc", compareWith: "ours" }],
      write,
    );
    expect(names).toEqual(["Smith-Co-2024.acc"]);
    expect(report.results).toMatchObject([
      { name: "ours", baseline: names[0], difference: "+3.2" },
      { name: names[0], value: "91.0%", status: "cited", source: pdf.fileName },
    ]);
    const tex = await readFile(at("latexdo-results.tex"), "utf8");
    expect(tex).toContain("latexdo.diff.ours\\endcsname{+3.2}");
    // Adding it again replaces it.
    await addBaselines(root, pdf, [{ result: "acc" }], write);
    expect(Object.keys(await results())).toEqual(["ours", names[0]]);
  });

  it("starts the file for a new paper, and never replaces your own result", async () => {
    await addBaselines(root, pdf, [{ result: "text" }], write);
    expect(Object.keys(await results())).toEqual(["Smith-Co-2024.text"]);
    await linkResult(root, { name: "Smith-Co-2024.acc", value: "1" }, write);
    const before = await readFile(at("latexdo-results.json"), "utf8");
    for (const [choice, message] of [
      [{ result: "acc" }, "its own result"],
      [{ result: "nope" }, "no result"],
      [{ result: "text", compareWith: "nope" }, "no result"],
    ] as const) {
      await expect(addBaselines(root, pdf, [choice], write)).rejects.toThrow(message);
    }
    await expect(linkResult(root, { name: "a b", value: "1" }, write)).rejects.toThrow(
      "usable",
    );
    await expect(linkResult(root, { name: "new" }, write)).rejects.toThrow(
      "needs a value",
    );
    expect(await readFile(at("latexdo-results.json"), "utf8")).toBe(before);
  });
});

it("shares the lock with other programs and forgets crashed ones", () => {
  const unlock = lockFolder(root);
  expect(isRunningLinkedResults(root)).toBe(true);
  expect(() => lockFolder(root)).toThrow("already");
  unlock();
  expect(isRunningLinkedResults(root)).toBe(false);
});

it.skipIf(process.platform === "win32")("quotes the setup commands", () => {
  const { claude, codex } = mcpSetupCommands({
    executable: "/Apps/It's here/LatexDo",
    script: "/a/mcpServer.js",
    platform: "darwin",
  });
  const shell = spawnSync("sh", ["-c", `claude() { printf '%s|' "$@"; }; ${claude}`], {
    encoding: "utf8",
  });
  expect(shell.stdout).toBe(
    "mcp|add|latexdo|--scope|user|-e|ELECTRON_RUN_AS_NODE=1|--|/Apps/It's here/LatexDo|/a/mcpServer.js|",
  );
  expect(codex).toContain("--env ELECTRON_RUN_AS_NODE=1 -- ");
});
