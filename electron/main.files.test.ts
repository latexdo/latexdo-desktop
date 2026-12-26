// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any */
// People's files, Git versions and linked results through the main process, and
// what it does with requests that make no sense.
import { execFile as realExecFile } from "node:child_process";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bootMain, H, type MainBoot, teardownMain } from "./__tests__/mainHarness.js";

const paper = vi.hoisted(() => ({
  manifest: "",
  findDocker: vi.fn(),
  reproduceResults: vi.fn(),
  fetchPaper: vi.fn(),
}));
vi.mock("./linkedResultsPdf.js", async (original) => ({
  ...(await original<object>()),
  readPdfResults: async () => paper.manifest,
}));
vi.mock("./linkedResultsReproduce.js", async (original) => ({
  ...(await original<object>()),
  findDocker: paper.findDocker,
  reproduceResults: paper.reproduceResults,
}));
vi.mock("./linkedResultsOpen.js", async (original) => ({
  ...(await original<object>()),
  fetchPaper: paper.fetchPaper,
}));
vi.mock("electron", async () =>
  (await import("./__tests__/mainHarness.js")).electronModule(),
);
vi.mock("./terminal.js", async () =>
  (await import("./__tests__/mainMocks.js")).terminalMock(),
);
vi.mock("./peerCollabIpc.js", async () =>
  (await import("./__tests__/mainMocks.js")).peerCollabMock(),
);
vi.mock("./buildInfo.js", async () =>
  (await import("./__tests__/mainMocks.js")).buildInfoMock(),
);
vi.mock("./ai/aiIpc.js", async () =>
  (await import("./__tests__/mainMocks.js")).aiIpcMock(),
);
vi.mock("./voiceStt.js", async () =>
  (await import("./__tests__/mainMocks.js")).voiceMock(),
);
vi.mock("./compiler.js", async (importOriginal) =>
  (await import("./__tests__/mainMocks.js")).compilerMock(await importOriginal()),
);
vi.mock("./docxImport.js", async () =>
  (await import("./__tests__/mainMocks.js")).docxMock(),
);
vi.mock("./pdfImport/index.js", async () =>
  (await import("./__tests__/mainMocks.js")).pdfImportMock(),
);
vi.mock("./synctex.js", async () =>
  (await import("./__tests__/mainMocks.js")).synctexMock(),
);
vi.mock("./orcid.js", async (importOriginal) =>
  (await import("./__tests__/mainMocks.js")).orcidMock(await importOriginal()),
);
vi.mock("node:child_process", async (importOriginal) =>
  (await import("./__tests__/mainWrappers.js")).wrapChildProcess(
    await importOriginal(),
  ),
);
vi.mock("node:fs", async (importOriginal) =>
  (await import("./__tests__/mainWrappers.js")).wrapFs(await importOriginal()),
);
vi.mock("node:fs/promises", async (importOriginal) =>
  (await import("./__tests__/mainWrappers.js")).wrapFsPromises(await importOriginal()),
);
vi.mock("./git.js", async (importOriginal) =>
  (await import("./__tests__/mainWrappers.js")).wrapGit(await importOriginal()),
);
vi.mock("./diagnostics.js", async (importOriginal) =>
  (await import("./__tests__/mainWrappers.js")).wrapDiagnostics(await importOriginal()),
);
vi.mock("./updatePending.js", async (importOriginal) =>
  (await import("./__tests__/mainWrappers.js")).overridable(
    await importOriginal<typeof import("./updatePending.js")>(),
    "pending",
    ["resolvePendingUpdate", "pendingUpdateAttemptLimitReached"],
  ),
);
vi.mock("./updateExperience.js", async (importOriginal) =>
  (await import("./__tests__/mainWrappers.js")).overridable(
    await importOriginal<typeof import("./updateExperience.js")>(),
    "experience",
    ["recordConfirmedUpdate", "recordLaunchedVersion"],
  ),
);
vi.mock("./releaseNotes.js", async (importOriginal) =>
  (await import("./__tests__/mainWrappers.js")).overridable(
    await importOriginal<typeof import("./releaseNotes.js")>(),
    "releaseNotes",
    ["resolveReleaseNotes", "resolveReleaseNotesRange"],
  ),
);

let boot: MainBoot;
let folder: string;
let id: string;
const at = (...names: string[]) => path.join(folder, ...names);
const text = (...names: string[]) => readFile(at(...names), "utf8");
const execFile = promisify(realExecFile);
const git = async (...args: string[]) =>
  (
    await execFile("git", [
      "-C",
      folder,
      "-c",
      "user.name=Ada",
      "-c",
      "user.email=ada@example.org",
      "-c",
      "commit.gpgsign=false",
      "-c",
      "tag.gpgsign=false",
      ...args,
    ])
  ).stdout;

beforeEach(async () => {
  for (const mock of [paper.findDocker, paper.reproduceResults, paper.fetchPaper])
    mock.mockReset();
  boot = await bootMain();
  folder = path.join(boot.root, "thesis");
  await mkdir(folder);
  await writeFile(at("main.tex"), "\\documentclass{article}\nOne\n");
  H.open.mockResolvedValueOnce({ canceled: false, filePaths: [folder] });
  id = (await boot.call("project:open")).id;
});
afterEach(() => vi.restoreAllMocks());
afterAll(() => teardownMain());

describe("files and folders", () => {
  it("keeps every review comment when two windows save at once", async () => {
    const review = (comment: string) =>
      JSON.stringify({
        chats: [{ id: "c", comments: [{ id: comment, timestamp: 1, text: comment }] }],
        items: [],
      });
    const file = ".latexdo/review_data.json";
    await Promise.all(
      ["a", "b", "c"].map((name) => boot.call("file:write", id, file, review(name))),
    );
    const { chats } = JSON.parse(await text(file));
    expect(chats[0].comments.map((comment: any) => comment.text).sort()).toEqual([
      "a",
      "b",
      "c",
    ]);
  });

  it("does not write over review comments it cannot read", async () => {
    const file = ".latexdo/review_data.json";
    await mkdir(at(file), { recursive: true });
    await expect(boot.call("file:write", id, file, "{}")).rejects.toThrow();
    expect((await stat(at(file))).isDirectory()).toBe(true);
  });

  it("creates folders one level at a time and never replaces one", async () => {
    await expect(boot.call("folder:create", id, "a/b")).rejects.toThrow(
      "Create the parent folder first.",
    );
    expect(await boot.call("folder:create", id, "a")).toBe("a");
    await writeFile(at("a", "keep.tex"), "kept");
    expect(await boot.call("folder:create", id, "a")).toBe("a");
    expect(await text("a", "keep.tex")).toBe("kept");
    await expect(boot.call("folder:create", id, "main.tex/b")).rejects.toThrow();
  });

  it("never deletes the project folder itself, or leaves it", async () => {
    for (const target of [".", "..", "../other", "/etc/hosts", ""])
      await expect(boot.call("entry:trash", id, target)).rejects.toThrow();
    expect(H.trashItem).not.toHaveBeenCalled();
    expect(await readdir(folder)).toContain("main.tex");
  });

  it.each(["docx:import", "markdown:import", "pdf:import"])(
    "%s: nothing happens when the picker or the question of trust is cancelled",
    async (channel) => {
      expect(await boot.call(channel, id)).toBeNull();
      await expect(boot.call(channel, "1".repeat(16))).rejects.toThrow();
      const other = path.join(boot.root, "downloads");
      await mkdir(other);
      await writeFile(path.join(other, "a.file"), "x");
      H.open.mockResolvedValueOnce({
        canceled: false,
        filePaths: [path.join(other, "a.file")],
      });
      H.message.mockResolvedValue({ response: 1 });
      expect(await boot.call(channel, "")).toBeNull();
      expect(await readdir(other)).toEqual(["a.file"]);
      expect(H.docxImport).not.toHaveBeenCalled();
      expect(H.pdfImport).not.toHaveBeenCalled();
    },
  );
});

describe("versions of the paper", () => {
  beforeEach(async () => {
    await git("init", "-b", "main");
    await git("add", ".");
    await git("commit", "-m", "First");
    await git("tag", "-a", "submitted", "-m", "Sent to the journal");
  });

  it("lists them, and saves one as a zip only where I say", async () => {
    const [version] = await boot.call("git:versions", id);
    expect(version).toMatchObject({ name: "submitted", author: "Ada" });
    const commit = (await git("rev-parse", "HEAD")).trim();
    expect(await boot.call("git:export-version", id, commit, "v 1/é")).toBeNull();
    const [options] = H.save.mock.lastCall!.slice(-1);
    expect(options.defaultPath).toBe("v-1-é.zip");
    const target = path.join(boot.root, "v1.zip");
    H.save.mockResolvedValueOnce({ canceled: false, filePath: target });
    expect(await boot.call("git:export-version", id, commit, "v1")).toBe(target);
    expect((await readFile(target)).subarray(0, 2).toString()).toBe("PK");
    H.save.mockResolvedValueOnce({ canceled: false, filePath: target });
    await expect(
      boot.call("git:export-version", id, "--output=/tmp/x", "v1"),
    ).rejects.toThrow();
  });

  it("shows the changes of one file, staged or not", async () => {
    await writeFile(at("main.tex"), "\\documentclass{article}\nTwo\n");
    const patch = (area: string) => boot.call("git:patch", id, "main.tex", area);
    expect(JSON.stringify(await patch("changes"))).toContain("+Two");
    expect(JSON.stringify(await patch("staged"))).not.toContain("+Two");
    await git("add", ".");
    expect(JSON.stringify(await patch("staged"))).toContain("+Two");
    await expect(patch("everything")).rejects.toThrow("Invalid Git change area");
  });

  it("gives the history of one file", async () => {
    await writeFile(at("other.tex"), "x");
    await git("add", ".");
    await git("commit", "-m", "Another file");
    const history = await boot.call("git:history", id, "main.tex");
    expect(history.target).toBe("main.tex");
    expect(history.commits.map((commit: any) => commit.subject)).toEqual(["First"]);
  });
});

describe("the results in someone's PDF", () => {
  const manifest = {
    repository: "https://github.com/lab/paper",
    results: { acc: { value: "94%", data: "scores.csv", run: "python eval.py" } },
  };
  async function inspect(project: string | null = id) {
    paper.manifest = JSON.stringify(manifest);
    const file = path.join(boot.root, "their.pdf");
    await writeFile(file, "%PDF-1.7");
    H.open.mockResolvedValueOnce({ canceled: false, filePaths: [file] });
    return boot.call("results:inspect-pdf", project, project && "main.tex");
  }

  it("reads them, and refuses a file that is no PDF or is far too large", async () => {
    expect(await inspect()).toMatchObject({
      fileName: "their.pdf",
      inspectionId: expect.any(String),
    });
    expect(await inspect(null)).toMatchObject({ fileName: "their.pdf" });
    H.open.mockResolvedValueOnce({ canceled: false, filePaths: [folder] });
    await expect(boot.call("results:inspect-pdf", null, null)).rejects.toThrow(
      "128 MB",
    );
  });

  it("compares with mine after I choose the result", async () => {
    await writeFile(at("scores.csv"), "1");
    await writeFile(
      at("latexdo-results.json"),
      JSON.stringify({ results: { mine: { value: "95%", data: "scores.csv" } } }),
    );
    const { inspectionId } = await inspect();
    const add = (choices: unknown) =>
      boot.call("results:add-baselines", id, "main.tex", inspectionId, choices);
    for (const wrong of [[], "acc", [null], [{ result: 1, compareWith: "mine" }]])
      await expect(add(wrong)).rejects.toThrow();
    const names = await add([{ result: "acc", compareWith: "mine" }]);
    expect(names).toHaveLength(1);
    expect(await text("latexdo-results.json")).toContain("94%");
  });

  it("runs their code only in Docker, only after I said yes, and stops with the window", async () => {
    const { inspectionId } = await inspect(null);
    paper.findDocker.mockResolvedValue("/usr/bin/docker");
    H.message.mockResolvedValueOnce({ response: 1 });
    expect(await boot.call("results:reproduce", inspectionId)).toEqual({
      status: "cancelled",
    });
    expect(paper.reproduceResults).not.toHaveBeenCalled();
    const [question] = H.message.mock.lastCall!.slice(-1);
    expect(question).toMatchObject({ defaultId: 1, cancelId: 1 });
    expect(question.detail).toContain("https://github.com/lab/paper");
    expect(question.detail).toContain("python eval.py");

    H.message.mockResolvedValueOnce({ response: 0 });
    const { webContents } = boot.window;
    paper.reproduceResults.mockImplementation(async (_plan, { onProgress }) => {
      expect(webContents.listenerCount("destroyed")).toBeGreaterThan(0);
      onProgress({ step: "clone" });
      return { status: "done" };
    });
    const before = webContents.listenerCount("destroyed");
    expect(await boot.call("results:reproduce", inspectionId)).toEqual({
      status: "done",
    });
    expect(webContents.send).toHaveBeenCalledWith("results:reproduce-progress", {
      step: "clone",
    });
    expect(webContents.listenerCount("destroyed")).toBe(before);
    await expect(boot.call("results:reproduce", "another")).rejects.toThrow(
      "Choose the PDF again",
    );
  });

  it("downloads the paper into a folder of its own and opens it", async () => {
    const { inspectionId } = await inspect(null);
    expect(await boot.call("results:open-paper", inspectionId)).toBeNull();
    const parent = path.join(boot.root, "papers");
    await mkdir(path.join(parent, "paper"), { recursive: true });
    const chosen = { canceled: false, filePaths: [parent] };
    H.open.mockResolvedValueOnce(chosen);
    paper.fetchPaper.mockResolvedValueOnce({ status: "cancelled" });
    expect(await boot.call("results:open-paper", inspectionId)).toBeNull();
    H.open.mockResolvedValueOnce(chosen);
    paper.fetchPaper.mockImplementationOnce(async (_manifest, target: string) => {
      await mkdir(target);
      await writeFile(path.join(target, "main.tex"), "x");
      return { status: "done", paper: target, found: true };
    });
    const opened = await boot.call("results:open-paper", inspectionId);
    expect(opened.found).toBe(true);
    // The folder that was there already is left alone.
    expect(opened.project.rootPath).not.toBe(path.join(parent, "paper"));
    expect(await readdir(path.join(parent, "paper"))).toEqual([]);
  });
});

it("compares with a PDF picked from anywhere, but not with a folder", async () => {
  H.open.mockResolvedValueOnce({ canceled: false, filePaths: [folder] });
  await expect(boot.call("pdf-diff:pick-file")).rejects.toThrow("128 MB");
});

describe("requests that make no sense", () => {
  const nonsense: unknown[][] = [
    [{}],
    [null, null],
    ["../../etc", "../../etc/passwd"],
    [[], {}, 7],
    [Number.NaN, "x", { toString: 1 }, []],
    Array.from({ length: 9 }, () => "x"),
  ];

  it("changes no file, opens nothing and starts nothing, whatever a page sends", async () => {
    const files = async () => {
      const names = (await readdir(folder, { recursive: true })).sort();
      return JSON.stringify([names, await text("main.tex")]);
    };
    const before = await files();
    H.spawn = vi.fn(() => {
      throw new Error("nothing may start");
    }) as never;
    expect(H.handlers.size).toBeGreaterThan(90);
    for (const channel of H.handlers.keys()) {
      for (const args of nonsense) {
        await boot
          .call(channel, ...args)
          .catch((error: unknown) => expect(error, channel).toBeInstanceOf(Error));
      }
      const withProject = [id, "../outside.tex", "x"];
      await boot.call(channel, ...withProject).catch(() => undefined);
      await boot.call(channel, ...withProject.slice(0, 2)).catch(() => undefined);
    }
    expect(await files()).toBe(before);
    expect(await readdir(boot.root)).not.toContain("outside.tex");
    expect(H.trashItem).not.toHaveBeenCalled();
    // An address that makes no sense leads to LatexDo's own page, nowhere else.
    for (const [url] of H.external.mock.calls)
      expect(url).toBe("https://latexdo.org/downloads/");
    expect(H.quit).not.toHaveBeenCalled();
  });
});
