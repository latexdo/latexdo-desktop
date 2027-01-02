import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readLinkedResults, recordLinkedResults } from "./linkedResults.js";
import {
  fetchPaper,
  folderNameForRepository,
  paperRepository,
} from "./linkedResultsOpen.js";
import {
  acceptLinkedResults,
  planLinkedResultsRun,
  runLinkedResults,
} from "./linkedResultsRun.js";

let root: string;
let origin: string;
const write = (target: string, content: string) => writeFile(target, content);
const git = (cwd: string, ...args: string[]) =>
  execFileSync(
    "git",
    [
      ...["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false"],
      ...args,
    ],
    { cwd },
  );

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "latexdo-open-"));
  origin = path.join(root, "origin");
  await mkdir(path.join(origin, "paper"), { recursive: true });
  await mkdir(path.join(origin, "older"));
  git(origin, "init", "-q");
});
afterEach(() => rm(root, { recursive: true, force: true }));

describe.skipIf(process.platform === "win32")("reusing a paper from its PDF", () => {
  it("gives a reader the paper and code to change and run", async () => {
    const paper = path.join(origin, "paper");
    await writeFile(
      path.join(origin, "older/latexdo-results.json"),
      '{"results":{"acc":1}}',
    );
    await writeFile(path.join(paper, "main.tex"), "\\result{acc}");
    await writeFile(
      path.join(paper, "eval.sh"),
      `VALUE=94.2\nprintf '{"results":{"acc":{"value":"%s"}}}' $VALUE > latexdo-results.json\n`,
    );
    await writeFile(
      path.join(paper, "latexdo-results.json"),
      JSON.stringify({
        repository: "https://example.org/lab/great-paper.git",
        results: { acc: { value: "94.2", script: "eval.sh" } },
      }),
    );
    await recordLinkedResults(paper, ["acc"], write);
    git(origin, "add", "-A");
    git(origin, "commit", "-qm", "paper");
    const manifest = await readFile(path.join(paper, "latexdo-results.json"), "utf8");
    expect(folderNameForRepository(paperRepository(manifest))).toBe("great-paper");

    // The reader's side.
    const copy = path.join(root, "great-paper");
    const fetched = await fetchPaper(manifest, copy, {
      repository: `file://${origin}`,
      gitProtocol: "file",
    });
    expect(fetched).toEqual({
      status: "done",
      paper: path.join(copy, "paper"),
      found: true,
    });
    const mine = path.join(copy, "paper");
    expect((await readLinkedResults(mine)).results[0]!.status).toBe("current");
    const script = path.join(mine, "eval.sh");
    await writeFile(script, (await readFile(script, "utf8")).replace("94.2", "95.5"));
    expect((await readLinkedResults(mine)).results[0]!.status).toBe("outdated");
    const outcome = await runLinkedResults(
      mine,
      await planLinkedResultsRun(mine, ["acc"]),
      write,
      { shell: { file: "/bin/sh", args: ["-c"] } },
    );
    if (outcome.status !== "review") throw new Error(JSON.stringify(outcome));
    const report = await acceptLinkedResults(mine, outcome.runId, ["acc"], write);
    expect(report.results[0]).toMatchObject({ value: "95.5", status: "current" });
    expect(await readFile(path.join(mine, "latexdo-results.tex"), "utf8")).toContain(
      "95.5",
    );
  });

  it("opens the code when the paper is not in the repository", async () => {
    await writeFile(path.join(origin, "eval.py"), "x");
    git(origin, "add", "-A");
    git(origin, "commit", "-qm", "code");
    const copy = path.join(root, "copy");
    expect(
      await fetchPaper('{"results":{"acc":1}}', copy, {
        repository: `file://${origin}`,
        gitProtocol: "file",
      }),
    ).toEqual({ status: "done", paper: copy, found: false });
  });

  it("leaves nothing behind when it fails, and never touches an existing folder", async () => {
    const copy = path.join(root, "copy");
    const missing = { repository: `file://${root}/none`, gitProtocol: "file" as const };
    await expect(fetchPaper("{}", copy, missing)).rejects.toThrow("Could not fetch");
    expect(existsSync(copy)).toBe(false);
    // Only https is allowed outside tests.
    await expect(
      fetchPaper("{}", copy, { repository: `file://${origin}` }),
    ).rejects.toThrow("Could not fetch");
    await mkdir(copy);
    await writeFile(path.join(copy, "mine"), "");
    await expect(fetchPaper("{}", copy, missing)).rejects.toThrow("already exists");
    expect(existsSync(path.join(copy, "mine"))).toBe(true);
  });
});

it("needs an https address and makes a safe folder name", () => {
  expect(() => paperRepository('{"repository":"ext::sh","results":{}}')).toThrow(
    "https",
  );
  expect(folderNameForRepository("https://a.org/x/..%2F..%2Fetc")).toBe("etc");
  expect(folderNameForRepository("https://a.org/")).toBe("paper");
});
