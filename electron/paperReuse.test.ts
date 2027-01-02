import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  recordLinkedResults,
  readLinkedResults,
  syncLinkedResultsTex,
} from "./linkedResults.js";
import { isAnonymousLatex, publicRepositoryUrl } from "./paperReuse.js";
import { valueDifference } from "./resultValues.js";

let root: string;
const at = (name: string) => path.join(root, name);
const write = (target: string, content: string) => writeFile(target, content);
const document = async () =>
  JSON.parse(await readFile(at("latexdo-results.json"), "utf8"));
const save = (extra = {}) =>
  writeFile(
    at("latexdo-results.json"),
    JSON.stringify({ ...extra, results: { acc: { value: "9", script: "e.py" } } }),
  );
const tex = () => readFile(at("latexdo-results.tex"), "utf8");

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "latexdo-reuse-"));
  await writeFile(at("e.py"), "x");
  await writeFile(at("main.tex"), "\\documentclass{article}\\author{A. Person}");
  execFileSync("git", ["init", "-q"], { cwd: root });
  execFileSync("git", ["remote", "add", "origin", "git@github.com:lab/paper.git"], {
    cwd: root,
  });
});
afterEach(() => rm(root, { recursive: true, force: true }));

describe("making a paper reusable", () => {
  it("happens when results are recorded", async () => {
    await save();
    expect((await readLinkedResults(root)).embedding).toBe("off");
    const report = await recordLinkedResults(root, ["acc"], write);
    expect(report).toMatchObject({
      embedding: "on",
      repository: "https://github.com/lab/paper.git",
    });
    expect(await tex()).toContain("\\embedfile[");
  });

  it("respects the authors' own choices", async () => {
    await save({ embed: false });
    await recordLinkedResults(root, ["acc"], write);
    expect(await document()).toMatchObject({ embed: false });
    expect(await document()).not.toHaveProperty("repository");
    await save({ repository: "https://example.org/archive" });
    await recordLinkedResults(root, ["acc"], write);
    expect((await document()).repository).toBe("https://example.org/archive");
  });

  it("never names the authors of an anonymous paper", async () => {
    await mkdir(at("sections"));
    await writeFile(at("sections/front.tex"), "\\author{Anonymous Author(s)}");
    await save();
    await recordLinkedResults(root, ["acc"], write);
    expect(await document()).not.toHaveProperty("embed");
    expect(await document()).not.toHaveProperty("repository");

    // Also when it was switched on for an earlier, public version.
    await save({ embed: true });
    await syncLinkedResultsTex(root, write);
    expect(await tex()).not.toContain("embedfile");
    expect(await readLinkedResults(root)).toMatchObject({
      embedding: "anonymous",
      anonymousFile: "sections/front.tex",
    });
    await save({ embed: "always" });
    await syncLinkedResultsTex(root, write);
    expect(await tex()).toContain("\\embedfile[");
  });
});

it.each([
  ["\\documentclass[sigconf,review,anonymous]{acmart}", true],
  ["\\documentclass[review]{elsarticle}", false],
  ["\\usepackage[review]{cvpr}", true],
  ["\\usepackage{neurips_2026}", true],
  ["\\usepackage[final]{neurips_2026}", false],
  ["\\usepackage[accepted]{icml2026}", false],
  ["\\usepackage{iclr2027_conference,times}", true],
  ["\\usepackage{iclr2027_conference,times}\\iclrfinalcopy", false],
  ["% \\documentclass[anonymous]{acmart}\n\\documentclass{acmart}", false],
  ["\\author{\\IEEEauthorblockN{Anonymous}}", true],
  ["We anonymized the data.", false],
])("knows whether %j hides its authors", (source, expected) => {
  expect(isAnonymousLatex(source)).toBe(expected);
});

it.each([
  ["https://user:secret@github.com/a/b.git", "https://github.com/a/b.git"],
  ["git@github.com:a/b.git", "https://github.com/a/b.git"],
  ["ssh://git@gitlab.com/a/b", "https://gitlab.com/a/b"],
  ["git@git.internal.corp:a/b.git", undefined],
  ["/Users/someone/repo", undefined],
])("turns the remote %s into a public address", (remote, expected) => {
  expect(publicRepositoryUrl(remote)).toBe(expected);
});

it.each([
  ["94.2%", "91%", "+3.2"],
  ["0.3", "0.1", "+0.2"],
  ["88.1", "90", "-1.9"],
  ["5.0", "5", "0.0"],
  ["1.04", "1.1", "-0.06"],
  ["2e-3", "1e-3", "+0.001"],
  ["94.2%", "91", undefined],
  ["94.2 ± 0.3", "91", undefined],
  ["1,234", "1,000", undefined],
])("subtracts the baseline: %s and %s", (value, baseline, expected) => {
  expect(valueDifference(value, baseline)).toBe(expected);
});
