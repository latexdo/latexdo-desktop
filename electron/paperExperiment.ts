// Runs the experiment of any paper, with a plan the AI assistant wrote.
//
// The paper, its repository and the assistant's Dockerfile and command are all
// untrusted. Code only runs in a container without network, privileges or any
// folder of this computer. There is no fallback. Building the image has network
// access, because that is where packages and datasets are downloaded.
// The repository stays in a bare Git directory: nothing in it is ever checked
// out here, so its links and hooks have nothing to act on.

import { randomUUID } from "node:crypto";
import { mkdir, readdir, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { resolveExecutable } from "./compiler.js";
import {
  containerIsolation,
  findDocker,
  isolatedGitArguments,
  locateDocker,
  newImageTag,
  removeContainer,
  removeImage,
  removeLeftoverImages,
  repositoryUrl,
  toolEnv,
} from "./linkedResultsReproduce.js";
import { runProcess, type ProcessResult } from "./runProcess.js";

const maxPages = 80;
const maxPaperLength = 400_000;
const maxListedFiles = 3000;
const maxFileLength = 30_000;
const maxFilesPerRead = 8;
const maxOutputLength = 256 * 1024;
const maxDockerfileLength = 20_000;
const maxCommandLength = 2000;
/** Corrected plans that may run after the person approved the first one. */
export const maxCorrections = 3;
const staleMs = 7 * 24 * 60 * 60 * 1000;
const dockerStartMs = 3 * 60_000;
const imageRepository = "latexdo-experiment";
const dockerfileName = "Dockerfile.latexdo";

export interface ExperimentPaper {
  paperId: string;
  fileName: string;
  text: string;
  /** Repositories the paper mentions, the likeliest first. */
  repositories: string[];
}

export interface ExperimentFile {
  path: string;
  text: string;
}

export interface ExperimentCode {
  commit: string;
  files: Array<{ path: string; size: number }>;
  /** True when the repository has more files than are listed. */
  truncated: boolean;
  /** The files that usually say how to run it. */
  documents: ExperimentFile[];
  /** What the container will be, such as "linux/arm64". */
  platform: string;
}

export interface ExperimentCommand {
  dockerfile: string;
  command: string;
}

export type ExperimentPhase = "docker" | "build" | "run";

export type ExperimentRun =
  | { status: "cancelled" }
  | { status: "done"; output: string }
  | { status: "failed"; phase: ExperimentPhase; message: string; output: string };

export type ExperimentProgress =
  | { kind: "phase"; phase: ExperimentPhase }
  | { kind: "log"; text: string };

const repositoryPattern =
  /(?:https?:\/\/)?(?:www\.)?((?:github\.com|gitlab\.com|bitbucket\.org|codeberg\.org)\/[\w.-]+\/[\w.-]+)/gi;
const ownCodePattern =
  /\b(?:our|the|all|source)\s+(?:source\s+)?(?:code|implementation|models?)\b|\bcode\b.{0,60}\b(?:available|released?|found)\b|\bavailable\s+at\b|\bwe\s+(?:release|open-source|publish)/i;

/** Links first: text often breaks an address over two lines. */
export function findRepositories(text: string, links: readonly string[]): string[] {
  const scores = new Map<string, { url: string; score: number }>();
  const add = (address: string, score: number) => {
    const url = `https://${address.replace(/[.,;:]+$/, "").replace(/\.git$/i, "")}`;
    // GitHub's own pages, not repositories.
    if (/github\.com\/(?:features|orgs|topics|sponsors|marketplace)\//i.test(url))
      return;
    const key = url.toLowerCase();
    const known = scores.get(key);
    if (known) known.score += score;
    else scores.set(key, { url, score });
  };
  for (const link of links) {
    for (const match of link.matchAll(repositoryPattern)) add(match[1]!, 2);
  }
  for (const match of text.matchAll(repositoryPattern)) {
    const before = text.slice(Math.max(0, match.index - 160), match.index);
    const early = match.index < 6000 ? 3 : 0;
    add(match[1]!, 1 + early + (ownCodePattern.test(before) ? 5 : 0));
  }
  return [...scores.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, 20)
    .map(({ url }) => url);
}

interface PdfPage {
  getTextContent(): Promise<{ items: Array<{ str?: string; hasEOL?: boolean }> }>;
  getAnnotations(): Promise<Array<{ url?: unknown }>>;
}

export async function readPaper(
  data: Uint8Array,
): Promise<Pick<ExperimentPaper, "text" | "repositories">> {
  const pdfjs = (await import("pdfjs-dist/legacy/build/pdf.mjs")) as unknown as {
    getDocument(parameters: Record<string, unknown>): {
      promise: Promise<{ numPages: number; getPage(page: number): Promise<PdfPage> }>;
      destroy(): Promise<void>;
    };
  };
  const task = pdfjs.getDocument({
    data,
    useSystemFonts: false,
    isEvalSupported: false,
    disableFontFace: true,
    useWorkerFetch: false,
    verbosity: 0,
  });
  try {
    const document = await task.promise;
    const links: string[] = [];
    let text = "";
    for (let number = 1; number <= Math.min(document.numPages, maxPages); number += 1) {
      const page = await document.getPage(number);
      const { items } = await page.getTextContent();
      text += `${items.map((item) => (item.str ?? "") + (item.hasEOL ? "\n" : "")).join("")}\n\n`;
      for (const { url } of await page.getAnnotations()) {
        if (typeof url === "string") links.push(url);
      }
      if (text.length > maxPaperLength) break;
    }
    text = text.slice(0, maxPaperLength);
    if (text.replace(/\s/g, "").length < 500) {
      throw new Error("This PDF has no readable text. It may be a scan.");
    }
    return { text, repositories: findRepositories(text, links) };
  } finally {
    await task.destroy();
  }
}

const keyDocuments = [
  /^readme(?:\.\w+)?$/i,
  /^dockerfile$/i,
  /^requirements[\w.-]*\.txt$/i,
  /^environment\.ya?ml$/i,
  /^pyproject\.toml$/i,
  /^setup\.(?:py|cfg)$/i,
  /^makefile$/i,
  /^package\.json$/i,
  /^(?:project\.toml|description)$/i,
];

class RunFailure extends Error {
  constructor(
    readonly phase: ExperimentPhase,
    message: string,
    readonly output = "",
  ) {
    super(message);
  }
}

/** Colima and Docker Desktop can be started; anything else is up to the person. */
async function startDocker(docker: string, signal: AbortSignal): Promise<void> {
  const env = toolEnv(docker);
  const colima = await resolveExecutable([
    "colima",
    "/opt/homebrew/bin/colima",
    "/usr/local/bin/colima",
  ]);
  const start = colima
    ? { file: colima, args: ["start"] }
    : process.platform === "darwin"
      ? { file: "/usr/bin/open", args: ["-g", "-a", "Docker"] }
      : null;
  if (!start) return;
  const limit = AbortSignal.any([signal, AbortSignal.timeout(dockerStartMs)]);
  await runProcess(start.file, start.args, { cwd: os.tmpdir(), signal: limit, env });
}

/** Docker, started when it is installed but not running. */
export async function readyDocker(signal: AbortSignal): Promise<string> {
  const docker = await locateDocker();
  try {
    return await findDocker();
  } catch {
    // Not running yet.
  }
  await startDocker(docker, signal);
  // Docker Desktop answers some time after it has been opened.
  const deadline = Date.now() + (process.platform === "darwin" ? 90_000 : 0);
  for (;;) {
    signal.throwIfAborted();
    try {
      return await findDocker();
    } catch (error) {
      if (Date.now() >= deadline) throw error;
    }
    await wait(2000, undefined, { signal });
  }
}

export function checkExperimentCommand({
  dockerfile,
  command,
}: ExperimentCommand): void {
  if (!dockerfile.trim() || dockerfile.length > maxDockerfileLength) {
    throw new Error("The plan has no usable Dockerfile.");
  }
  if (!/^\s*FROM\s+\S/im.test(dockerfile)) {
    throw new Error("The Dockerfile does not start from an image.");
  }
  // This would replace the program that reads the Dockerfile.
  if (/^\s*#\s*syntax\s*=/im.test(dockerfile)) {
    throw new Error('The Dockerfile must not have a "syntax" line.');
  }
  // One visible line, so the confirmation shows exactly what will run.
  if (
    !command.trim() ||
    command.length > maxCommandLength ||
    /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(command)
  ) {
    throw new Error("The plan needs a one-line command.");
  }
}

/** Leftovers of runs that ended with the app. */
export async function removeOldExperiments(workspaceRoot: string): Promise<void> {
  for (const name of await readdir(workspaceRoot).catch(() => [])) {
    const folder = path.join(workspaceRoot, name);
    const info = await stat(folder).catch(() => null);
    if (info && Date.now() - info.mtimeMs > staleMs) {
      await rm(folder, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}

export interface PaperExperimentOptions {
  /** A folder for disposable files. */
  workspaceRoot: string;
  /** Tests use a stand-in for Docker and fetch from a local folder. */
  docker?: string;
  gitProtocol?: "https" | "file";
}

/** One paper: its code, and the runs made from it. */
export class PaperExperiment {
  /** Corrections still allowed without asking the person again. */
  correctionsLeft = 0;
  repository = "";
  private readonly root: string;
  private code: { gitDirectory: string; files: Set<string> } | null = null;
  private active: AbortController | null = null;

  constructor(private readonly options: PaperExperimentOptions) {
    this.root = path.join(options.workspaceRoot, `experiment-${randomUUID()}`);
  }

  get busy(): boolean {
    return this.active !== null;
  }

  cancel(): boolean {
    this.active?.abort();
    return this.busy;
  }

  async dispose(): Promise<void> {
    this.cancel();
    await rm(this.root, { recursive: true, force: true }).catch(() => undefined);
  }

  /** One thing at a time, all of it stopped by `cancel`. */
  private async exclusive<T>(work: (signal: AbortSignal) => Promise<T>): Promise<T> {
    if (this.active) throw new Error("This paper is already being worked on.");
    const controller = new AbortController();
    this.active = controller;
    try {
      await mkdir(this.root, { recursive: true });
      return await work(controller.signal);
    } finally {
      this.active = null;
    }
  }

  private async git(
    gitDirectory: string,
    args: readonly string[],
    failure: string,
    signal: AbortSignal,
    options: { env?: NodeJS.ProcessEnv; maxOutputLength?: number } = {},
  ): Promise<string> {
    signal.throwIfAborted();
    const { code, output } = await runProcess(
      "git",
      isolatedGitArguments(gitDirectory, args, this.options.gitProtocol),
      {
        cwd: this.root,
        signal,
        maxOutputLength: options.maxOutputLength,
        env: { ...toolEnv(this.options.docker ?? "docker"), ...options.env },
      },
    );
    signal.throwIfAborted();
    if (code !== 0) throw new Error(failure);
    return output;
  }

  fetchCode(repository: string): Promise<ExperimentCode> {
    return this.exclusive(async (signal) => {
      this.code = null;
      this.correctionsLeft = 0;
      const gitDirectory = path.join(this.root, `${randomUUID()}.git`);
      await this.git(
        gitDirectory,
        ["init", "-q", "--bare"],
        "Git could not start.",
        signal,
      );
      await this.git(
        gitDirectory,
        [
          ...["fetch", "-q", "--depth=1", "--no-tags", "--"],
          repository,
          "+HEAD:refs/heads/latest",
        ],
        `Could not download ${repository}. It may be private or no longer there.`,
        signal,
      );
      const commit = await this.git(
        gitDirectory,
        ["rev-parse", "refs/heads/latest"],
        "The repository is empty.",
        signal,
      );
      const listing = await this.git(
        gitDirectory,
        ["ls-tree", "-r", "-l", "-z", "refs/heads/latest"],
        "The repository could not be read.",
        signal,
        { maxOutputLength: 32 * 1024 * 1024 },
      );
      // "<mode> blob <hash> <size>\t<path>", regular files only.
      const files = listing.split("\0").flatMap((line) => {
        const match = /^100\d{3} blob \S+\s+(\d+)\t([\s\S]+)$/.exec(line);
        return match ? [{ path: match[2]!, size: Number(match[1]) }] : [];
      });
      if (!files.length) throw new Error("The repository has no files.");
      this.repository = repository;
      this.code = { gitDirectory, files: new Set(files.map((file) => file.path)) };
      const depth = (file: string) => file.split("/").length;
      const documents = files
        .filter(({ path: file }) =>
          keyDocuments.some((pattern) => pattern.test(path.posix.basename(file))),
        )
        .sort((a, b) => depth(a.path) - depth(b.path))
        .slice(0, maxFilesPerRead)
        .map((file) => file.path);
      return {
        commit: commit.trim(),
        files: files.slice(0, maxListedFiles),
        truncated: files.length > maxListedFiles,
        documents: await this.read(documents, signal),
        platform: `linux/${process.arch === "x64" ? "amd64" : process.arch}`,
      };
    });
  }

  readFiles(paths: readonly string[]): Promise<ExperimentFile[]> {
    return this.exclusive((signal) =>
      this.read(paths.slice(0, maxFilesPerRead), signal),
    );
  }

  private async read(
    paths: readonly string[],
    signal: AbortSignal,
  ): Promise<ExperimentFile[]> {
    const { code } = this;
    if (!code) throw new Error("Download the code first.");
    const read: ExperimentFile[] = [];
    for (const file of paths) {
      if (!code.files.has(file)) {
        read.push({ path: file, text: "(There is no such file.)" });
        continue;
      }
      const content = await this.git(
        code.gitDirectory,
        ["cat-file", "blob", `refs/heads/latest:${file}`],
        `${file} could not be read.`,
        signal,
        { maxOutputLength: 4 * 1024 * 1024 },
      );
      read.push({
        path: file,
        text: content.includes("\0")
          ? "(Not a text file.)"
          : content.length > maxFileLength
            ? `${content.slice(0, maxFileLength)}\n(cut off here)`
            : content,
      });
    }
    return read;
  }

  /** The repository and the plan's Dockerfile as an archive, without unpacking it. */
  private async buildContext(dockerfile: string, signal: AbortSignal): Promise<string> {
    const { gitDirectory } = this.code!;
    const id = randomUUID();
    const env = {
      GIT_INDEX_FILE: path.join(this.root, `${id}.index`),
      // Changing the index needs a work tree, though none of it is used.
      GIT_WORK_TREE: this.root,
    };
    const failure = "The code could not be prepared for Docker.";
    const git = (args: string[]) =>
      this.git(gitDirectory, args, failure, signal, { env });
    const source = path.join(this.root, `${id}.dockerfile`);
    await writeFile(source, dockerfile);
    // Otherwise the repository could leave files out of the archive.
    await mkdir(path.join(gitDirectory, "info"), { recursive: true });
    await writeFile(
      path.join(gitDirectory, "info", "attributes"),
      "* -export-ignore -export-subst\n",
    );
    await git(["read-tree", "refs/heads/latest"]);
    const blob = (
      await git(["hash-object", "-w", "--no-filters", "--", source])
    ).trim();
    if (this.code!.files.has(".dockerignore")) {
      await git(["update-index", "--force-remove", "--", ".dockerignore"]);
    }
    await git([
      ...["update-index", "--add", "--cacheinfo"],
      `100644,${blob},${dockerfileName}`,
    ]);
    const tree = (await git(["write-tree"])).trim();
    const context = path.join(this.root, `${id}.tar`);
    await git(["archive", "--format=tar", "-o", context, tree]);
    return context;
  }

  /** The caller must have shown the plan and got consent. */
  async run(
    plan: ExperimentCommand,
    onProgress: (progress: ExperimentProgress) => void,
  ): Promise<ExperimentRun> {
    checkExperimentCommand(plan);
    if (!this.code) throw new Error("Download the code first.");
    return await this.exclusive(async (signal) => {
      const id = randomUUID();
      const tag = newImageTag(imageRepository);
      const container = `latexdo-experiment-${id}`;
      let docker: string | null = null;
      let context: string | null = null;
      const remove = () => {
        if (docker) void removeContainer(docker, container, toolEnv(docker));
      };
      signal.addEventListener("abort", remove, { once: true });
      const exec = async (
        phase: ExperimentPhase,
        args: string[],
        failure: string,
        inputFile?: string,
      ): Promise<ProcessResult> => {
        signal.throwIfAborted();
        onProgress({ kind: "phase", phase });
        const result = await runProcess(docker!, args, {
          cwd: this.root,
          signal,
          env: toolEnv(docker!),
          inputFile,
          maxOutputLength,
          onOutput: (text) => onProgress({ kind: "log", text }),
        });
        signal.throwIfAborted();
        if (result.code !== 0) {
          // 137: killed, which is nearly always the memory limit.
          const reason = result.code === 137 ? " It probably ran out of memory." : "";
          throw new RunFailure(phase, `${failure}${reason}`, result.output);
        }
        return result;
      };
      try {
        onProgress({ kind: "phase", phase: "docker" });
        try {
          docker = this.options.docker ?? (await readyDocker(signal));
        } catch (error) {
          signal.throwIfAborted();
          throw new RunFailure(
            "docker",
            error instanceof Error ? error.message : String(error),
          );
        }
        await removeLeftoverImages(docker, imageRepository);
        context = await this.buildContext(plan.dockerfile, signal);
        await exec(
          "build",
          ["build", "--tag", tag, "--file", dockerfileName, "-"],
          "The Docker environment could not be built.",
          context,
        );
        const { output } = await exec(
          "run",
          [
            "run",
            ...containerIsolation(container),
            // Python holds its output back otherwise, and the log stays empty.
            ...["--env", "PYTHONUNBUFFERED=1"],
            ...["--entrypoint", "/bin/sh"],
            tag,
            "-c",
            plan.command,
          ],
          "The experiment stopped with an error.",
        );
        return { status: "done", output };
      } catch (error) {
        if (signal.aborted) return { status: "cancelled" };
        if (!(error instanceof RunFailure)) throw error;
        const { phase, message, output } = error;
        return { status: "failed", phase, message, output };
      } finally {
        signal.removeEventListener("abort", remove);
        if (context) await rm(context, { force: true }).catch(() => undefined);
        if (docker) {
          const env = toolEnv(docker);
          await removeContainer(docker, container, env);
          await removeImage(docker, tag);
        }
      }
    });
  }
}

export function experimentRepository(value: string): string {
  const text = value.trim();
  const url = repositoryUrl(/^[a-z]+:\/\//i.test(text) ? text : `https://${text}`);
  if (!url)
    throw new Error("Give the https address of the code, such as a GitHub link.");
  // A link to a folder or file inside a repository still names the repository.
  return url.replace(
    /^(https:\/\/(?:www\.)?(?:github\.com|gitlab\.com|codeberg\.org)\/[^/]+\/[^/?#]+)[/?#].*$/i,
    "$1",
  );
}
