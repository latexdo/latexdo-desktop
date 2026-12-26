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
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { recordLinkedResults } from "./linkedResults.js";
import { compareValues } from "./resultValues.js";
import {
  cancelReproduction,
  findDocker,
  planReproduction,
  repositoryUrl,
  reproduceResults,
  type ReproductionOutcome,
} from "./linkedResultsReproduce.js";

let root: string;
let repository: string;
let docker: string;
const at = (...parts: string[]) => path.join(root, ...parts);
const inPaper = (name: string) => path.join(repository, "paper", name);
const write = (target: string, content: string) => writeFile(target, content);

function git(...args: string[]): string {
  return execFileSync(
    "git",
    [
      ...["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false"],
      ...args,
    ],
    { cwd: repository, encoding: "utf8" },
  );
}

/** Acts like the docker command, but runs in the mounted folder directly. */
const fakeDocker = `#!${process.execPath}
const fs = require("fs");
const { spawnSync } = require("child_process");
const args = process.argv.slice(2);
fs.appendFileSync(__dirname + "/docker.log", JSON.stringify(args) + "\\n");
if (args[0] === "build") fs.writeFileSync(__dirname + "/context", fs.readFileSync(0));
if (args[0] !== "run") process.exit(0);
const after = (flag) => args[args.indexOf(flag) + 1];
const cwd = after("--workdir").replace("/work", after("--volume").replace(/:\\/work$/, ""));
const run = spawnSync("/bin/sh", ["-c", args.at(-1)], { cwd, stdio: "inherit" });
process.exit(run.status ?? 1);
`;

const calls = async () =>
  (await readFile(at("docker.log"), "utf8"))
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as string[]);

/** A repository with the paper in a subfolder, and what its PDF would carry. */
async function publish(
  results: Record<string, Record<string, unknown>>,
  extra: Record<string, unknown> = {},
): Promise<string> {
  await writeFile(
    inPaper("latexdo-results.json"),
    JSON.stringify({ repository: "https://example.org/code", ...extra, results }),
  );
  git("add", "-A");
  git("commit", "-qm", "paper");
  await recordLinkedResults(
    path.join(repository, "paper"),
    Object.keys(results),
    write,
  );
  return await readFile(inPaper("latexdo-results.json"), "utf8");
}

async function reproduce(manifest: string, dockerPath = docker) {
  const plan = { ...planReproduction(manifest), repository: `file://${repository}` };
  const outcome: ReproductionOutcome = await reproduceResults(plan, {
    docker: dockerPath,
    workspaceRoot: at("workspaces"),
    gitProtocol: "file",
  });
  if (outcome.status !== "done") throw new Error(outcome.status);
  return outcome;
}

const node = (script: string) => `"${process.execPath}" ${script}`;
/** Fills in values, keeping whatever the file already says. */
const fill = (values: Record<string, unknown>) =>
  `const fs = require("fs"); const f = "latexdo-results.json";
   const d = JSON.parse(fs.readFileSync(f)); const v = ${JSON.stringify(values)};
   for (const k in v) d.results[k].value = v[k];
   fs.writeFileSync(f, JSON.stringify(d));`;

beforeEach(async () => {
  // Colima and Docker Desktop only share some folders, always including home.
  const base = process.env.LATEXDO_TEST_DOCKER ? os.homedir() : os.tmpdir();
  root = await mkdtemp(path.join(base, ".latexdo-reproduce-"));
  repository = at("repository");
  await mkdir(path.join(repository, "paper"), { recursive: true });
  git("init", "-q");
  docker = at("docker");
  await writeFile(docker, fakeDocker);
  await chmod(docker, 0o755);
});
// Stopping starts a detached "docker rm" that may still be writing its log here.
afterEach(() =>
  rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }),
);

describe("planning", () => {
  it("accepts only plain https repositories", () => {
    expect(repositoryUrl("https://github.com/a/b")).toBe("https://github.com/a/b");
    for (const bad of [
      "http://a.org/b",
      "file:///etc",
      "ssh://a/b",
      "ext::sh -c id",
      "--upload-pack=x",
      "https://user:pw@a.org/b",
      3,
    ]) {
      expect(repositoryUrl(bad)).toBeNull();
    }
  });

  it("uses Linux commands and refuses unusable manifests", () => {
    const manifest = (extra: object, result: object = { value: 1, script: "a.py" }) =>
      JSON.stringify({
        repository: "https://a.org/b",
        results: { a: result },
        ...extra,
      });
    expect(planReproduction(manifest({})).commands).toEqual(["python3 'a.py'"]);
    expect(() => planReproduction(manifest({ image: "--privileged" }))).toThrow(
      "image",
    );
    expect(() => planReproduction(manifest({ repository: "x" }))).toThrow("https");
    expect(() => planReproduction(manifest({}, { value: 1 }))).toThrow("no commands");
  });

  it.each([
    ["94.20%", "94.2 %", "same"],
    ["94.2%", "94.5%", "close"],
    ["94.2%", "94.2", "different"],
    ["94.2%", "80%", "different"],
    ["0", "0.0001", "different"],
    ["1e-3", "0.001", "same"],
    ["0.9 ± 0.1", "0.9 ± 0.2", "different"],
    ["yes", "yes", "same"],
  ])("compares %s with %s as %s", (reported, reproduced, verdict) => {
    expect(compareValues(reported, reproduced)).toBe(verdict);
  });
});

describe.skipIf(process.platform === "win32")("reproducing", () => {
  it("runs the recorded commit in an isolated container and compares values", async () => {
    await writeFile(inPaper("eval.js"), fill({ acc: "94.2%", f1: 0.5 }));
    await writeFile(inPaper("other.js"), "");
    const manifest = await publish(
      {
        acc: { value: "94.2%", script: "eval.js", run: node("eval.js") },
        f1: { value: "0.9", script: "eval.js", run: node("eval.js") },
        silent: { value: "7", script: "other.js", run: node("other.js") },
        typed: { value: "3", data: "eval.js" },
      },
      { image: "node:22" },
    );
    // Later work in the repository must not matter.
    await writeFile(inPaper("eval.js"), fill({ acc: "1%", f1: 1 }));
    git("commit", "-qam", "later");

    const { results } = await reproduce(manifest);
    expect(results).toMatchObject([
      { name: "acc", reproduced: "94.2%", verdict: "same", differentInputs: [] },
      { name: "f1", reported: "0.9", reproduced: "0.5", verdict: "different" },
      // An untouched file must not count as reproduced.
      { name: "silent", verdict: "failed", detail: expect.stringContaining("without") },
      { name: "typed", verdict: "not-run" },
    ]);

    const run = (await calls()).find((args) => args[0] === "run")!;
    const joined = run.join(" ");
    for (const flag of [
      "--network none",
      "--cap-drop ALL",
      "--security-opt no-new-privileges",
      "--pids-limit",
      "--memory",
    ]) {
      expect(joined).toContain(flag);
    }
    expect(run.filter((arg) => arg === "--volume")).toHaveLength(1);
    expect(joined).not.toMatch(/--privileged|docker\.sock|\.git:/);
    expect(await readdir(at("workspaces"))).toEqual([]);
  });

  it("builds the repository's Dockerfile, and removes the image afterwards", async () => {
    await writeFile(path.join(repository, "Dockerfile"), "FROM scratch # marker");
    await writeFile(inPaper("eval.js"), fill({ acc: 1 }));
    const manifest = await publish({
      acc: { value: 1, script: "eval.js", run: node("eval.js") },
    });
    expect((await reproduce(manifest)).results[0].verdict).toBe("same");
    expect(await readFile(at("context"), "utf8")).toContain("FROM scratch # marker");
    const tag = (await calls()).find((args) => args[0] === "build")![2];
    expect(await calls()).toContainEqual(["image", "rm", "-f", tag]);
  });

  it("installs requirements.txt for a Python paper", async () => {
    await writeFile(inPaper("requirements.txt"), "numpy==2.0.0\n");
    await writeFile(inPaper("eval.py"), "");
    const manifest = await publish({
      acc: { value: 1, script: "eval.py", run: "true" },
    });
    await reproduce(manifest);
    const dockerfile = await readFile(at("context"), "utf8");
    expect(dockerfile).toMatch(/^FROM python:/);
    expect(dockerfile).toContain(Buffer.from("numpy==2.0.0\n").toString("base64"));
  });

  it("never writes or reads through links out of the copy", async () => {
    await writeFile(at("host-file"), '{"results":{"a":1,"b":1}}');
    // One link comes with the repository, the other is made by the command.
    await writeFile(inPaper("a.js"), "");
    const relink = `require("fs").rmSync("latexdo-results.json"); require("fs").symlinkSync(${JSON.stringify(at("host-file"))}, "latexdo-results.json");`;
    await writeFile(inPaper("b.js"), relink);
    const manifest = await publish(
      {
        b: { value: 1, script: "b.js", run: node("b.js") },
        a: { value: 1, script: "a.js", run: node("a.js") },
      },
      { image: "node:22" },
    );
    await rm(inPaper("latexdo-results.json"));
    await symlink(at("host-file"), inPaper("latexdo-results.json"));
    git("add", "-A");
    git("commit", "-qm", "link");
    const linked = JSON.parse(manifest);
    for (const name of ["a", "b"]) {
      linked.results[name].recorded.commit = git("rev-parse", "HEAD").trim();
    }
    const { results } = await reproduce(JSON.stringify(linked));
    expect(results.map((result) => result.verdict)).toEqual(["failed", "failed"]);
    expect(await readFile(at("host-file"), "utf8")).toBe('{"results":{"a":1,"b":1}}');
  });

  it("explains a missing commit, missing data and a failing command", async () => {
    await writeFile(inPaper("eval.js"), 'console.log("boom"); process.exit(2)');
    const manifest = await publish(
      { acc: { value: 1, script: "eval.js", run: node("eval.js") } },
      { image: "node:22" },
    );
    const failed = await reproduce(manifest);
    expect(failed.results[0]).toMatchObject({ verdict: "failed" });
    expect(failed.output).toContain("boom");

    const other = JSON.parse(manifest);
    other.results.acc.data = "big.csv";
    expect((await reproduce(JSON.stringify(other))).results[0].detail).toContain(
      "big.csv",
    );
    other.results.acc.recorded.commit = "0".repeat(40);
    expect((await reproduce(JSON.stringify(other))).results[0].detail).toContain(
      "no commit 0000000000",
    );
  });

  it("can be stopped, and removes the container", async () => {
    await writeFile(
      inPaper("eval.js"),
      `require("fs").writeFileSync(${JSON.stringify(at("started"))}, ""); setInterval(() => {}, 1000);`,
    );
    const manifest = await publish(
      { acc: { value: 1, script: "eval.js", run: node("eval.js") } },
      { image: "node:22" },
    );
    const outcome = reproduce(manifest).catch((error: Error) => error.message);
    await vi.waitFor(() => readFile(at("started")), { timeout: 10_000 });
    expect(cancelReproduction()).toBe(true);
    expect(await outcome).toBe("cancelled");
    expect((await calls()).some((args) => args[0] === "rm")).toBe(true);
    expect(await readdir(at("workspaces"))).toEqual([]);
    expect(cancelReproduction()).toBe(false);
  }, 20_000);
});

// Needs a running Docker and downloads an image:
// LATEXDO_TEST_DOCKER=1 npx vitest run electron/linkedResultsReproduce.test.ts
describe.skipIf(!process.env.LATEXDO_TEST_DOCKER)("in real Docker", () => {
  it("reproduces a value and keeps the code away from this computer", async () => {
    await writeFile(at("secret"), "host secret");
    await writeFile(
      inPaper("eval.py"),
      `import json, os, socket
def attempt(action):
    try:
        action()
        return "allowed"
    except Exception:
        return "blocked"
d = json.load(open("latexdo-results.json"))
r = d["results"]
r["acc"]["value"] = "94.2%"
r["leak"]["value"] = str(r["acc"].get("recorded"))
r["net"]["value"] = attempt(lambda: socket.create_connection(("1.1.1.1", 443), 3))
r["host"]["value"] = attempt(lambda: open(${JSON.stringify(at("secret"))}).read())
r["home"]["value"] = attempt(lambda: os.listdir(${JSON.stringify(os.homedir())}))
r["git"]["value"] = attempt(lambda: os.listdir("/work/.git"))
r["mount"]["value"] = attempt(lambda: os.stat("/var/run/docker.sock"))
caps = [l for l in open("/proc/self/status") if l.startswith("CapEff")][0]
r["caps"]["value"] = str(int(caps.split()[1], 16))
json.dump(d, open("latexdo-results.json", "w"))
`,
    );
    const expected = {
      acc: "94.2%",
      leak: "None",
      net: "blocked",
      host: "blocked",
      home: "blocked",
      git: "blocked",
      mount: "blocked",
      caps: "0",
    };
    const manifest = await publish(
      Object.fromEntries(
        Object.entries(expected).map(([name, value]) => [
          name,
          { value, script: "eval.py" },
        ]),
      ),
    );
    const { results, output } = await reproduce(manifest, await findDocker());
    expect(
      Object.fromEntries(results.map((r) => [r.name, r.reproduced ?? r.detail])),
      output,
    ).toEqual(expected);
    expect(await readdir(at("workspaces"))).toEqual([]);
  }, 300_000);
});
