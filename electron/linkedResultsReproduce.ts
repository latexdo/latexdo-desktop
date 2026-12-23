// Reproduces the results a PDF carries: fetches the authors' repository, runs
// their commands in Docker and compares the values.
//
// The PDF, the repository and the commands are all untrusted.
// - Commands only ever run in a container without network, privileges or any
//   host folder except a disposable copy of the repository. There is no fallback.
// - The repository is fetched into a bare Git directory the container never sees,
//   so nothing the container writes can influence Git on this computer.
// - The container can replace files in its copy with links to host files, so
//   every read and write there is checked and happens after it has been removed.
// - The reported values are withheld from the scripts, so an unchanged file
//   cannot pass for a reproduced result.

import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, readdir, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { resolveExecutable } from "./compiler.js";
import {
  hashInputs,
  isRecord,
  linkedResultsFile,
  parseLinkedResults,
  projectFile,
  readIfPresent,
  type ParsedResult,
} from "./linkedResults.js";
import { compareValues } from "./resultValues.js";
import { runProcess, type ProcessResult } from "./runProcess.js";

const maxCommands = 20;
const imageRepository = "latexdo-reproduce";
const maxFolderCandidates = 50;
const staleWorkspaceMs = 24 * 60 * 60 * 1000;
const imagePattern = /^[a-z0-9][A-Za-z0-9._/:@-]{0,254}$/;
const commitPattern = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

const defaultImages: Record<string, string> = {
  ".py": "python:3.12-slim",
  ".r": "r-base:latest",
  ".jl": "julia:1",
  ".js": "node:22-slim",
  ".mjs": "node:22-slim",
  ".sh": "debian:stable-slim",
};

export type ReproductionVerdict = "same" | "close" | "different" | "failed" | "not-run";

export interface ReproducedResult {
  name: string;
  reported: string;
  reproduced?: string;
  verdict: ReproductionVerdict;
  detail?: string;
  /** Fetched files that are not the ones the authors recorded. */
  differentInputs: string[];
}

export type ReproductionOutcome =
  | { status: "cancelled" }
  | { status: "done"; results: ReproducedResult[]; output: string };

export interface ReproductionPlan {
  repository: string;
  /** Chosen by the authors; otherwise found in the repository or guessed. */
  image?: string;
  commands: string[];
  document: Record<string, unknown>;
  results: ParsedResult[];
}

export interface ReproductionOptions {
  docker: string;
  /** A folder Docker can mount, used only for disposable copies. */
  workspaceRoot: string;
  onProgress?: (message: string) => void;
  /** Tests fetch from a local folder. */
  gitProtocol?: "https" | "file";
}

class StepFailure extends Error {
  constructor(
    message: string,
    readonly output = "",
  ) {
    super(message);
  }
}

export function repositoryUrl(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 500) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password
      ? url.href
      : null;
  } catch {
    return null;
  }
}

const canRun = (result: ParsedResult) =>
  Boolean(result.command && result.inputs.length);

export function planReproduction(manifest: string): ReproductionPlan {
  // Commands run in a Linux container, whatever this computer is.
  const { document, results } = parseLinkedResults(manifest, "linux");
  const repository = repositoryUrl(document.repository);
  if (!repository) {
    throw new Error("The PDF gives no https address for its code.");
  }
  const { image } = document;
  if (image !== undefined && (typeof image !== "string" || !imagePattern.test(image))) {
    throw new Error("The PDF names a Docker image that is not valid.");
  }
  const commands = [...new Set(results.filter(canRun).map((r) => r.command!))];
  if (!commands.length) throw new Error("The PDF gives no commands to run.");
  if (commands.length > maxCommands) {
    throw new Error(`The PDF has more than ${maxCommands} commands.`);
  }
  return { repository, image, commands, document, results };
}

export function toolEnv(docker: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    // Docker's credential helpers sit beside it; apps opened from the Finder
    // do not have that folder on their PATH.
    PATH: [
      process.env.PATH,
      path.dirname(docker),
      "/usr/local/bin",
      "/opt/homebrew/bin",
    ]
      .filter(Boolean)
      .join(path.delimiter),
    GIT_TERMINAL_PROMPT: "0",
    GIT_LFS_SKIP_SMUDGE: "1",
    LC_ALL: "C",
  };
  delete env.GIT_ASKPASS;
  delete env.SSH_ASKPASS;
  return env;
}

/** Where Docker is installed, running or not. */
export async function locateDocker(): Promise<string> {
  const docker = await resolveExecutable([
    "docker",
    "/usr/local/bin/docker",
    "/opt/homebrew/bin/docker",
    "/Applications/Docker.app/Contents/Resources/bin/docker",
    "C:\\Program Files\\Docker\\Docker\\resources\\bin\\docker.exe",
  ]);
  if (!docker) {
    throw new Error(
      "Reproducing a paper needs Docker, which keeps its code away from your files. Install Docker Desktop, start it and try again.",
    );
  }
  return docker;
}

export async function findDocker(): Promise<string> {
  const docker = await locateDocker();
  const { code, output } = await runProcess(
    docker,
    ["version", "--format", "{{.Server.Os}}"],
    { cwd: os.tmpdir(), signal: AbortSignal.timeout(20_000), env: toolEnv(docker) },
  );
  if (code !== 0) throw new Error("Docker is not running. Start it and try again.");
  if (!/^linux$/m.test(output)) {
    throw new Error("Switch Docker to Linux containers and try again.");
  }
  return docker;
}

/** Git arguments for a bare directory that trust neither the repository nor its server. */
export function isolatedGitArguments(
  gitDirectory: string,
  args: readonly string[],
  protocol: "https" | "file" = "https",
): string[] {
  return [
    "protocol.allow=never",
    `protocol.${protocol}.allow=always`,
    `core.hooksPath=${os.devNull}`,
    "credential.helper=",
    "core.autocrlf=false",
    "core.fsmonitor=false",
  ]
    .flatMap((setting) => ["-c", setting])
    .concat(`--git-dir=${gitDirectory}`, args);
}

/** What keeps a container's code away from this computer and the network. */
export function containerIsolation(name: string): string[] {
  return [
    "--rm",
    "--init",
    ...["--name", name],
    ...["--network", "none"],
    ...["--cap-drop", "ALL"],
    ...["--security-opt", "no-new-privileges"],
    ...["--pids-limit", "1024"],
    ...["--memory", String(Math.floor(os.totalmem() / 2))],
    ...["--cpu-shares", "512"],
  ];
}

export function removeContainer(
  docker: string,
  name: string,
  env: NodeJS.ProcessEnv,
): Promise<unknown> {
  // Detached: it must finish even when the app is quitting.
  return new Promise((resolve) => {
    const child = spawn(docker, ["rm", "-f", name], {
      env,
      detached: true,
      windowsHide: true,
      stdio: "ignore",
    });
    child.on("error", resolve).on("close", resolve);
  });
}

/** Images of runs in progress, with their repository and tag. */
const imagesInUse = new Set<string>();

/** A name for a new image, protected until `removeImage`. */
export function newImageTag(repository: string): string {
  const tag = `${repository}:${randomUUID()}`;
  imagesInUse.add(tag);
  return tag;
}

export async function removeImage(docker: string, tag: string): Promise<void> {
  await runProcess(docker, ["image", "rm", "-f", tag], {
    cwd: os.tmpdir(),
    env: toolEnv(docker),
    signal: AbortSignal.timeout(60_000),
  }).catch(() => undefined);
  imagesInUse.delete(tag);
}

/** Images take gigabytes, and quitting during a run leaves its image behind. */
export async function removeLeftoverImages(
  docker: string,
  repository: string,
): Promise<void> {
  const listed = await runProcess(
    docker,
    [
      ...["image", "ls", "--filter", `reference=${repository}`],
      ...["--format", "{{.Repository}}:{{.Tag}}"],
    ],
    { cwd: os.tmpdir(), env: toolEnv(docker), signal: AbortSignal.timeout(20_000) },
  ).catch(() => null);
  if (listed?.code !== 0) return;
  for (const line of listed.output.split("\n")) {
    const tag = line.trim();
    if (tag.startsWith(`${repository}:`) && !imagesInUse.has(tag)) {
      await removeImage(docker, tag);
    }
  }
}

let active: AbortController | null = null;

export function cancelReproduction(): boolean {
  active?.abort();
  return Boolean(active);
}

/** Leftovers of a run that ended with the app. */
async function removeStaleWorkspaces(workspaceRoot: string): Promise<void> {
  for (const name of await readdir(workspaceRoot).catch(() => [])) {
    const folder = path.join(workspaceRoot, name);
    const info = await stat(folder).catch(() => null);
    if (info && Date.now() - info.mtimeMs > staleWorkspaceMs) {
      await rm(folder, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}

interface Checkout {
  gitDirectory: string;
  work: string;
  commit: string;
  files: string[];
}

class Reproduction {
  private readonly env: NodeJS.ProcessEnv;
  private readonly output: string[] = [];
  private readonly images = new Set<string>();

  constructor(
    private readonly plan: ReproductionPlan,
    private readonly options: ReproductionOptions,
    private readonly root: string,
    private readonly signal: AbortSignal,
  ) {
    this.env = toolEnv(options.docker);
  }

  private async exec(
    file: string,
    args: readonly string[],
    failure: string,
    options: { cwd?: string; inputFile?: string } = {},
  ): Promise<ProcessResult> {
    this.signal.throwIfAborted();
    const result = await runProcess(file, args, {
      cwd: this.root,
      signal: this.signal,
      env: this.env,
      ...options,
    });
    this.signal.throwIfAborted();
    if (result.code !== 0) throw new StepFailure(failure, result.output);
    return result;
  }

  private git(
    gitDirectory: string,
    args: readonly string[],
    failure: string,
    cwd?: string,
  ): Promise<ProcessResult> {
    return this.exec(
      "git",
      isolatedGitArguments(gitDirectory, args, this.options.gitProtocol),
      failure,
      { cwd },
    );
  }

  private async fetch(commit: string | undefined, index: number): Promise<Checkout> {
    const gitDirectory = path.join(this.root, `repository-${index}.git`);
    const work = path.join(this.root, `work-${index}`);
    await mkdir(work);
    await this.git(gitDirectory, ["init", "-q", "--bare"], "Git could not start.");
    const { repository } = this.plan;
    const unavailable = `Could not fetch ${repository}. It may be private or no longer there.`;
    if (commit) {
      try {
        await this.git(
          gitDirectory,
          ["fetch", "-q", "--depth=1", "--no-tags", "--", repository, commit],
          unavailable,
        );
      } catch (error) {
        if (!(error instanceof StepFailure)) throw error;
        // Some servers only hand out branches, not single commits.
        await this.git(
          gitDirectory,
          ["fetch", "-q", "--no-tags", "--", repository, "+refs/heads/*:refs/heads/*"],
          unavailable,
        );
        await this.git(
          gitDirectory,
          ["cat-file", "-e", `${commit}^{commit}`],
          `The repository has no commit ${commit.slice(0, 10)}, which the PDF refers to.`,
        );
      }
    } else {
      await this.git(
        gitDirectory,
        [
          "fetch",
          "-q",
          "--depth=1",
          "--no-tags",
          "--",
          repository,
          "+HEAD:refs/heads/latest",
        ],
        unavailable,
      );
    }
    const target = commit ?? "refs/heads/latest";
    await this.git(
      gitDirectory,
      [`--work-tree=${work}`, "checkout", "-q", "-f", target, "--", "."],
      "The repository could not be unpacked.",
      work,
    );
    return { gitDirectory, work, commit: target, files: await this.listFiles(work) };
  }

  /** Regular files only, without following links. */
  private async listFiles(folder: string): Promise<string[]> {
    const entries = await readdir(folder, { recursive: true, withFileTypes: true });
    return entries
      .filter((entry) => entry.isFile())
      .map((entry) =>
        path
          .relative(folder, path.join(entry.parentPath, entry.name))
          .split(path.sep)
          .join("/"),
      );
  }

  /** The paper may be in a subfolder: find where the recorded files fit best. */
  private async findPaperFolder(
    { work, files }: Checkout,
    results: readonly ParsedResult[],
  ): Promise<string> {
    const inputs = new Set(
      results.flatMap((r) => r.inputs).map((input) => path.posix.normalize(input)),
    );
    const matches = new Map<string, number>();
    for (const file of files) {
      for (const input of inputs) {
        if (file !== input && !file.endsWith(`/${input}`)) continue;
        const folder = file.slice(0, -input.length);
        matches.set(folder, (matches.get(folder) ?? 0) + 1);
      }
    }
    const candidates = [...matches]
      .sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)
      .slice(0, maxFolderCandidates);
    let best: { folder: string; score: number } | null = null;
    for (const [folder, found] of candidates) {
      const hashes = await hashInputs(path.join(work, folder), results);
      const same = results.flatMap((result) =>
        result.inputs.filter(
          (input) =>
            hashes.get(input) && hashes.get(input) === result.recorded?.inputs[input],
        ),
      ).length;
      const score = same * 10_000 + found;
      if (!best || score > best.score) best = { folder, score };
    }
    if (!best) {
      throw new StepFailure(
        "The repository has none of the scripts or data named in the PDF.",
      );
    }
    return best.folder.replace(/\/$/, "");
  }

  private async build(context: string, args: string[]): Promise<string> {
    const tag = newImageTag(imageRepository);
    this.images.add(tag);
    this.options.onProgress?.(
      "Building the authors' environment. This can take a while.",
    );
    await this.exec(
      this.options.docker,
      ["build", "--tag", tag, ...args],
      "The authors' environment could not be built.",
      { inputFile: context },
    );
    return tag;
  }

  private async findImage(
    checkout: Checkout,
    folder: string,
    results: readonly ParsedResult[],
  ): Promise<string> {
    if (this.plan.image) return this.plan.image;
    const inPaperOrRoot = (name: string) =>
      [folder, ""].find((place) =>
        checkout.files.includes(path.posix.join(place, name)),
      );

    const dockerfileFolder = inPaperOrRoot("Dockerfile");
    if (dockerfileFolder !== undefined) {
      // Sent as an archive, so links in the repository cannot reach host files.
      const context = path.join(this.root, `context-${randomUUID()}.tar`);
      await this.git(
        checkout.gitDirectory,
        [
          "archive",
          "--format=tar",
          "-o",
          context,
          `${checkout.commit}:${dockerfileFolder}`,
        ],
        "The repository could not be prepared for Docker.",
      );
      return await this.build(context, ["-"]);
    }

    const extensions = new Set(
      results.map((result) => path.extname(result.inputs[0]!).toLowerCase()),
    );
    const extension = [...extensions][0]!;
    const image = extensions.size === 1 ? defaultImages[extension] : undefined;
    if (!image) {
      throw new StepFailure(
        `The authors give no environment. A Dockerfile in the repository, or "image" in ${linkedResultsFile}, would tell how to run it.`,
      );
    }
    const requirementsFolder = inPaperOrRoot("requirements.txt");
    if (extension === ".py" && requirementsFolder !== undefined) {
      const requirements = await readIfPresent(
        await projectFile(
          checkout.work,
          path.join(requirementsFolder, "requirements.txt"),
        ),
      );
      const dockerfile = path.join(this.root, `Dockerfile-${randomUUID()}`);
      const encoded = Buffer.from(requirements ?? "").toString("base64");
      // A Dockerfile on standard input has no build context at all.
      const lines = encoded.match(/.{1,1000}/g) ?? [];
      await writeFile(
        dockerfile,
        [
          `FROM ${image}`,
          ...lines.map((line) => `RUN printf %s ${line} >> /tmp/requirements.b64`),
          "RUN base64 -d /tmp/requirements.b64 > /tmp/requirements.txt && pip install --no-cache-dir -r /tmp/requirements.txt",
          "",
        ].join("\n"),
      );
      return await this.build(dockerfile, ["-"]);
    }
    return image;
  }

  private async runInContainer(
    image: string,
    { work }: Checkout,
    folder: string,
    command: string,
  ): Promise<ProcessResult> {
    const name = `latexdo-reproduce-${randomUUID()}`;
    const user =
      process.getuid && process.getgid
        ? ["--user", `${process.getuid()}:${process.getgid()}`]
        : [];
    const remove = () => void removeContainer(this.options.docker, name, this.env);
    this.signal.addEventListener("abort", remove, { once: true });
    try {
      return await this.exec(
        this.options.docker,
        [
          "run",
          ...containerIsolation(name),
          ...user,
          ...["--env", "HOME=/tmp"],
          ...["--volume", `${work}:/work`],
          ...["--workdir", path.posix.join("/work", folder)],
          ...["--entrypoint", "/bin/sh"],
          image,
          "-c",
          command,
        ],
        `${command} failed.`,
      );
    } finally {
      this.signal.removeEventListener("abort", remove);
      // Before anything reads the folder it could still be changing.
      await removeContainer(this.options.docker, name, this.env);
    }
  }

  /** The authors' file without the values, for scripts that fill it in. */
  private async writeBlankResults(work: string, folder: string): Promise<string> {
    const entries = this.plan.document.results as Record<string, unknown>;
    const blank = Object.fromEntries(
      Object.entries(entries)
        .filter(([, entry]) => isRecord(entry))
        .map(([name, entry]) => {
          const {
            value: _value,
            recorded: _recorded,
            ...rest
          } = entry as Record<string, unknown>;
          // Another paper's value is something the scripts may need to read.
          const cited = rest.source && !rest.script && !rest.data;
          return [name, cited ? { value: _value, ...rest } : rest];
        }),
    );
    // The folder itself may have been replaced by a link in an earlier command.
    await projectFile(work, folder || ".");
    const target = path.join(work, folder, linkedResultsFile);
    // Never write through a link the repository or a command left here.
    await rm(target, { recursive: true, force: true });
    await writeFile(
      target,
      JSON.stringify({ ...this.plan.document, results: blank }, null, 2),
      { flag: "wx" },
    );
    return target;
  }

  private async runGroup(
    commit: string | undefined,
    results: readonly ParsedResult[],
    index: number,
  ): Promise<ReproducedResult[]> {
    this.options.onProgress?.(`Fetching ${this.plan.repository}`);
    const checkout = await this.fetch(commit, index);
    const folder = await this.findPaperFolder(checkout, results);
    const paper = path.join(checkout.work, folder);
    const image = await this.findImage(checkout, folder, results);
    const hashes = await hashInputs(paper, results);

    const reproduced: ReproducedResult[] = [];
    for (const command of new Set(results.map((result) => result.command!))) {
      const expected = results.filter((result) => result.command === command);
      const base = (result: ParsedResult) => ({
        name: result.name,
        reported: result.value,
        differentInputs: result.inputs.filter(
          (input) => hashes.get(input) !== result.recorded?.inputs[input],
        ),
      });
      try {
        const missing = expected
          .flatMap((result) => result.inputs)
          .find((input) => !hashes.get(input));
        if (missing)
          throw new StepFailure(`The repository does not include ${missing}.`);
        const target = await this.writeBlankResults(checkout.work, folder);
        this.options.onProgress?.(`Running ${command}`);
        const { output } = await this.runInContainer(image, checkout, folder, command);
        this.log(command, output);
        await projectFile(checkout.work, path.relative(checkout.work, target));
        const text = await readIfPresent(target);
        const after = new Map(
          parseLinkedResults(text ?? "").results.map((result) => [result.name, result]),
        );
        for (const result of expected) {
          const value = after.get(result.name)?.value;
          reproduced.push(
            value === undefined
              ? {
                  ...base(result),
                  verdict: "failed",
                  detail: "The command finished without writing a value.",
                }
              : {
                  ...base(result),
                  reproduced: value,
                  verdict: compareValues(result.value, value),
                },
          );
        }
      } catch (error) {
        this.signal.throwIfAborted();
        const detail = this.describeFailure(command, error);
        reproduced.push(
          ...expected.map((result) => ({
            ...base(result),
            verdict: "failed" as const,
            detail,
          })),
        );
      }
    }
    return reproduced;
  }

  private log(title: string, output: string): void {
    if (output.trim()) this.output.push(`$ ${title}\n${output.trim()}`);
  }

  private describeFailure(title: string, error: unknown): string {
    if (error instanceof StepFailure) this.log(title, error.output);
    return error instanceof Error ? error.message : String(error);
  }

  async run(): Promise<ReproductionOutcome> {
    // Results recorded at different commits need different versions of the code.
    const groups = new Map<string | undefined, ParsedResult[]>();
    for (const result of this.plan.results.filter(canRun)) {
      const recorded = result.recorded?.commit;
      const commit = recorded && commitPattern.test(recorded) ? recorded : undefined;
      groups.set(commit, [...(groups.get(commit) ?? []), result]);
    }
    const reproduced = new Map<string, ReproducedResult>();
    let index = 0;
    for (const [commit, results] of groups) {
      let group: ReproducedResult[];
      try {
        group = await this.runGroup(commit, results, index);
      } catch (error) {
        this.signal.throwIfAborted();
        const detail = this.describeFailure(this.plan.repository, error);
        group = results.map((result) => ({
          name: result.name,
          reported: result.value,
          verdict: "failed",
          detail,
          differentInputs: [],
        }));
      }
      for (const result of group) reproduced.set(result.name, result);
      index += 1;
    }
    return {
      status: "done",
      output: this.output.join("\n\n"),
      results: this.plan.results.map(
        (result) =>
          reproduced.get(result.name) ?? {
            name: result.name,
            reported: result.value,
            verdict: "not-run",
            detail:
              result.source && !result.inputs.length
                ? `Taken from ${result.source}.`
                : "The PDF does not say how to compute it.",
            differentInputs: [],
          },
      ),
    };
  }

  async cleanUp(): Promise<void> {
    for (const image of this.images) {
      await removeImage(this.options.docker, image);
    }
    await rm(this.root, { recursive: true, force: true }).catch(() => undefined);
  }
}

/** The caller must have shown the plan and got consent. */
export async function reproduceResults(
  plan: ReproductionPlan,
  options: ReproductionOptions,
): Promise<ReproductionOutcome> {
  if (active) throw new Error("Another paper is already being reproduced.");
  const controller = new AbortController();
  active = controller;
  const root = path.join(options.workspaceRoot, randomUUID());
  const reproduction = new Reproduction(plan, options, root, controller.signal);
  try {
    await removeStaleWorkspaces(options.workspaceRoot);
    await removeLeftoverImages(options.docker, imageRepository);
    await mkdir(root, { recursive: true });
    return await reproduction.run();
  } catch (error) {
    if (controller.signal.aborted) return { status: "cancelled" };
    throw error;
  } finally {
    await reproduction.cleanUp();
    active = null;
  }
}
