// @vitest-environment node
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { runGitText } from "./git.js";
import { parseGitAction, runGitAction } from "./gitActions.js";
import { exportPaperVersion, listPaperVersions } from "./paperVersions.js";

let base: string;
let repository: string;
let paper: string;
const git = (...args: string[]) => runGitText(repository, args);

beforeEach(async () => {
  base = await mkdtemp(path.join(os.tmpdir(), "latexdo-versions-"));
  repository = path.join(base, "work");
  paper = path.join(repository, "paper");
  await mkdir(paper, { recursive: true });
  await git("init", "--initial-branch=main");
  await git("config", "user.name", "Test Author");
  await git("config", "user.email", "tests@example.invalid");
  await git("config", "commit.gpgsign", "false");
  await git("config", "tag.gpgsign", "false");
  await writeFile(path.join(paper, "main.tex"), "first\n");
  await writeFile(path.join(repository, "private.txt"), "other work\n");
});
afterEach(() => rm(base, { recursive: true, force: true }));

const save = (tag: string, title: string, notes?: string) =>
  runGitAction(paper, parseGitAction({ kind: "create-version", tag, title, notes }));

it("commits the paper's folder, names it and lists it", async () => {
  await git("add", "private.txt");
  await save("submitted", "Submitted", "# not a comment\n\nSecond paragraph");
  // Work staged elsewhere in the repository is not part of the paper.
  expect(await git("show", "--name-only", "--format=", "HEAD")).toBe(
    "paper/main.tex\n",
  );
  await save("same", "Same text");
  await git("tag", "light");
  await git("tag", "a-file", "HEAD:paper/main.tex");

  const versions = await listPaperVersions(paper);
  expect(versions.map(({ name }) => name).sort()).toEqual([
    "light",
    "same",
    "submitted",
  ]);
  const head = (await git("rev-parse", "HEAD")).trim();
  const submitted = versions.find(({ name }) => name === "submitted")!;
  expect(submitted).toMatchObject({
    title: "Submitted",
    notes: "# not a comment\n\nSecond paragraph",
    author: "Test Author",
    commit: head,
  });
  // Nothing had changed, so there was nothing to commit.
  expect(versions.every(({ commit }) => commit === head)).toBe(true);
});

it("leaves everything as it was when the name is taken", async () => {
  await save("v1", "V1");
  await writeFile(path.join(paper, "main.tex"), "second\n");
  await expect(save("v1", "V1 again")).rejects.toThrow("already a version");
  expect((await git("status", "--porcelain")).split("\n")[0]).toBe(" M paper/main.tex");
  expect(() => save("--delete", "x")).toThrow("valid");
});

it("saves only the paper's files, as they were", async () => {
  await save("v1", "V1");
  const { commit } = (await listPaperVersions(paper))[0]!;
  await writeFile(path.join(paper, "main.tex"), "second\n");
  const target = path.join(base, "v1.zip");
  await exportPaperVersion(paper, commit, target);
  const zip = (await readFile(target)).toString("latin1");
  expect(zip.startsWith("PK")).toBe(true);
  expect(zip).toContain("main.tex");
  expect(zip).not.toContain("private.txt");
  await expect(exportPaperVersion(paper, "--output=x", target)).rejects.toThrow();
});

it("shares a version with the remote", async () => {
  await save("v1", "V1");
  const push = () =>
    runGitAction(paper, parseGitAction({ kind: "push-version", tag: "v1" }));
  await expect(push()).rejects.toThrow("Publish");
  const remote = path.join(base, "remote.git");
  await git("init", "--bare", remote);
  await git("remote", "add", "origin", remote);
  await push();
  expect(await runGitText(remote, ["tag", "--list"])).toBe("v1\n");
});
