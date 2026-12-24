// @vitest-environment node
import { mkdir, mkdtemp, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { createServer, type AddressInfo, type Socket } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  getGitRepositoryContext,
  GitNotFoundError,
  readGitDiffPreview,
  readStructuredGitHistory,
  readStructuredGitStatus,
  repoPathForProjectPath,
  runGitBuffer,
  runGitText,
} from "./git.js";

let root: string;
const git = (...args: string[]) => runGitText(root, args);
const write = (name: string, text: string) => writeFile(path.join(root, name), text);
beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "latexdo-git-statuses-"));
  await git("init", "--initial-branch=main");
  await git("config", "user.name", "Test Author");
  await git("config", "user.email", "tests@example.invalid");
  await git("config", "commit.gpgsign", "false");
  await write("main.tex", "one\n");
  await git("add", "--all");
  await git("commit", "-m", "First");
});
afterEach(() => rm(root, { recursive: true, force: true }));

describe("what Source Control says about a file", () => {
  it("marks a file both sides changed as a conflict", async () => {
    await git("switch", "-c", "other");
    await write("main.tex", "theirs\n");
    await git("commit", "-am", "Theirs");
    await git("switch", "main");
    await write("main.tex", "ours\n");
    await git("commit", "-am", "Ours");
    await expect(git("merge", "other")).rejects.toThrow();
    expect(JSON.stringify(await readStructuredGitStatus(root))).toContain("conflict");
  });

  it("knows new files from changed ones", async () => {
    await write("new.tex", "new\n");
    await write("main.tex", "two\n");
    const status = JSON.stringify(await readStructuredGitStatus(root));
    expect(status).toContain("untracked");
    expect(status).toContain("modified");
  });

  it.skipIf(process.platform === "win32")(
    "notices a file replaced by a link",
    async () => {
      await write("target.tex", "x\n");
      await unlink(path.join(root, "main.tex"));
      await symlink("target.tex", path.join(root, "main.tex"));
      expect(JSON.stringify(await readStructuredGitStatus(root))).toContain(
        "type-changed",
      );
    },
  );
});

describe("history labels", () => {
  it("shows tags, remote branches and a detached HEAD", async () => {
    await git("tag", "v1.0");
    await git("update-ref", "refs/remotes/origin/main", "HEAD");
    await git("checkout", "--detach");
    const refs = (await readStructuredGitHistory(root)).commits[0].refs;
    expect(refs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "HEAD", kind: "head", current: true }),
        expect.objectContaining({ name: "v1.0", kind: "tag" }),
        expect.objectContaining({ name: "origin/main", kind: "remote-branch" }),
        expect.objectContaining({ name: "main", kind: "local-branch" }),
      ]),
    );
  });
});

describe("limits", () => {
  it("does not load an enormous difference into the window", async () => {
    await write("main.tex", "a long line of text for the paper\n".repeat(200_000));
    expect(await readGitDiffPreview(root, "main.tex")).toBe(
      "Diff is too large to preview. Open the editor diff instead.",
    );
  });

  it("stops a command that takes too long and says what to check", async () => {
    // Accepts the connection and never answers, so Git cannot finish first.
    const sockets: Socket[] = [];
    const silent = createServer((socket) => {
      sockets.push(socket.on("error", () => undefined));
    });
    await new Promise<void>((resolve) => silent.listen(0, "127.0.0.1", resolve));
    const { port } = silent.address() as AddressInfo;
    try {
      await expect(
        runGitBuffer(root, ["ls-remote", `git://127.0.0.1:${port}/paper`], {
          timeoutMs: 200,
        }),
      ).rejects.toThrow(/took too long and was stopped/);
    } finally {
      sockets.forEach((socket) => socket.destroy());
      silent.close();
    }
  });

  it("never reaches files outside the open project", async () => {
    await mkdir(path.join(root, "paper"));
    const context = await getGitRepositoryContext(path.join(root, "paper"));
    expect(() => repoPathForProjectPath(context!, "../main.tex")).toThrow(
      "outside the open project",
    );
  });

  it("says Git is missing when it is not installed", async () => {
    const before = process.env.PATH;
    process.env.PATH = path.join(root, "nothing-here");
    try {
      await expect(runGitBuffer(root, ["status"])).rejects.toBeInstanceOf(
        GitNotFoundError,
      );
    } finally {
      process.env.PATH = before;
    }
  });
});
