import { execFileSync } from "node:child_process";
import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import {
  checkExperimentCommand,
  experimentRepository,
  PaperExperiment,
  removeOldExperiments,
  type ExperimentProgress,
} from "./paperExperiment.js";
import { findRepositories } from "./repositories.js";

let root: string;
let repository: string;
const at = (...parts: string[]) => path.join(root, ...parts);
const plan = { dockerfile: "FROM python:3.12-slim\nCOPY . /app\n", command: "echo hi" };

/** Records its arguments; "build" keeps its context and "run" runs the command here. */
const fakeDocker = `#!${process.execPath}
const fs = require("fs");
const { spawnSync } = require("child_process");
const args = process.argv.slice(2);
fs.appendFileSync(__dirname + "/docker.log", JSON.stringify(args) + "\\n");
if (args[0] === "build") {
  fs.writeFileSync(__dirname + "/context.tar", fs.readFileSync(0));
  console.log("Step 1");
  process.exit(fs.existsSync(__dirname + "/no-build") ? 1 : 0);
}
if (args[1] === "ls") console.log("latexdo-experiment:left-behind\\nsomeone-elses:image");
if (args[0] !== "run") process.exit(0);
const run = spawnSync("/bin/sh", ["-c", args.at(-1)], { cwd: __dirname, stdio: "inherit" });
process.exit(run.status ?? 1);
`;

const git = (...args: string[]) =>
  execFileSync(
    "git",
    [
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@t",
      "-c",
      "commit.gpgsign=false",
      ...args,
    ],
    { cwd: repository, encoding: "utf8" },
  );

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "latexdo-experiment-"));
  repository = at("repository");
  await mkdir(path.join(repository, "src"), { recursive: true });
  const files: Record<string, string> = {
    "README.md": "Run src/eval.py",
    "src/eval.py": "print(1)",
    "src/long.txt": "x".repeat(40_000),
    "data.bin": "a\0b",
    ".dockerignore": "*",
    ".gitattributes": "src export-ignore",
  };
  for (const [name, text] of Object.entries(files)) {
    await writeFile(path.join(repository, name), text);
  }
  await symlink("/etc/passwd", path.join(repository, "link"));
  git("init", "-q");
  git("add", "-A");
  git("commit", "-qm", "code");
  await writeFile(at("docker"), fakeDocker);
  await chmod(at("docker"), 0o755);
});
afterEach(() => rm(root, { recursive: true, force: true }));

const open = () =>
  new PaperExperiment({
    workspaceRoot: at("workspaces"),
    docker: at("docker"),
    gitProtocol: "file",
  });

it("lists and reads the code without following links", async () => {
  const experiment = open();
  await expect(experiment.readFiles(["README.md"])).rejects.toThrow("Download");
  const code = await experiment.fetchCode(`file://${repository}`);
  expect(code.commit).toMatch(/^[0-9a-f]{40}$/);
  expect(code.files.map((file) => file.path)).not.toContain("link");
  expect(code.files).toContainEqual({ path: "src/eval.py", size: 8 });
  expect(code.documents).toEqual([{ path: "README.md", text: "Run src/eval.py" }]);
  const read = await experiment.readFiles([
    "link",
    "--help",
    "data.bin",
    "src/long.txt",
  ]);
  expect(read.map(({ text }) => text.slice(-30))).toEqual([
    "(There is no such file.)",
    "(There is no such file.)",
    "(Not a text file.)",
    expect.stringContaining("(cut off here)"),
  ]);
  await experiment.dispose();
  expect(await readdir(at("workspaces"))).toEqual([]);
});

it("builds from the whole repository and runs it isolated", async () => {
  const experiment = open();
  await experiment.fetchCode(`file://${repository}`);
  const seen: ExperimentProgress[] = [];
  const run = await experiment.run(plan, (progress) => seen.push(progress));
  expect(run).toEqual({ status: "done", output: "hi\n" });
  expect(
    seen.flatMap((event) => (event.kind === "phase" ? [event.phase] : [])),
  ).toEqual(["docker", "build", "run"]);
  const context = execFileSync("tar", ["-tf", at("context.tar")], { encoding: "utf8" });
  expect(context).toContain("src/eval.py");
  expect(context).toContain("Dockerfile.latexdo");
  expect(context).not.toContain(".dockerignore");
  const calls = (await readFile(at("docker.log"), "utf8"))
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as string[]);
  const command = calls.find(([name]) => name === "run")!;
  expect(command.join(" ")).toContain("--network none --cap-drop ALL");
  expect(command).not.toContain("--volume");
  const removed = calls.filter((args) => args[1] === "rm").map((args) => args[3]);
  // One that quitting during a run left behind, then this run's own.
  expect(removed).toEqual(["latexdo-experiment:left-behind", command.at(-3)]);
  await experiment.dispose();
});

it("reports which phase failed, and can be cancelled", async () => {
  const experiment = open();
  await expect(experiment.run(plan, () => {})).rejects.toThrow("Download");
  await experiment.fetchCode(`file://${repository}`);
  expect(
    await experiment.run({ ...plan, command: "echo no; exit 137" }, () => {}),
  ).toMatchObject({
    status: "failed",
    phase: "run",
    output: "no\n",
    message: expect.stringContaining("memory"),
  });
  const running = experiment.run({ ...plan, command: "sleep 30" }, (progress) => {
    if (progress.kind === "phase" && progress.phase === "run") {
      setTimeout(() => experiment.cancel(), 100);
    }
  });
  await expect(experiment.readFiles([])).rejects.toThrow("already");
  expect(await running).toEqual({ status: "cancelled" });
  await writeFile(at("no-build"), "");
  expect(await experiment.run(plan, () => {})).toMatchObject({ phase: "build" });
  await experiment.dispose();
});

it("refuses plans that hide something", () => {
  expect(() => checkExperimentCommand(plan)).not.toThrow();
  for (const bad of [
    { ...plan, dockerfile: "" },
    { ...plan, dockerfile: "RUN x" },
    { ...plan, dockerfile: "# syntax=evil/frontend\nFROM a" },
    { ...plan, command: "a\nb" },
    { ...plan, command: "a\u202eb" },
  ]) {
    expect(() => checkExperimentCommand(bad)).toThrow();
  }
});

it("puts the paper's own repository first", () => {
  const text = `${"x".repeat(7000)} We compare with github.com/other/baseline. ${"y".repeat(300)} Our code is available at https://github.com/us/paper.`;
  expect(findRepositories(text, ["https://github.com/other/baseline.git"])).toEqual([
    "https://github.com/us/paper",
    "https://github.com/other/baseline",
  ]);
  expect(experimentRepository("github.com/a/b/tree/main/src")).toBe(
    "https://github.com/a/b",
  );
  expect(() => experimentRepository("file:///etc")).toThrow("https");
});

it("keeps recent leftovers of other runs", async () => {
  await mkdir(at("workspaces", "new"), { recursive: true });
  await removeOldExperiments(at("workspaces"));
  expect(await readdir(at("workspaces"))).toEqual(["new"]);
});
