import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createExtensionStore,
  describeRun,
  isPaperPath,
  packDownload,
  readAnswer,
  readCatalog,
  readPaperFolder,
} from "./extensions.js";

const code = "export default () => ({ summary: 'ok' });";
const entry = (changes: Record<string, unknown> = {}) => ({
  id: "my-tool",
  name: "My Tool",
  description: "Does one thing.",
  author: "ada",
  iconSvg: "<path/>",
  options: [{ id: "data", label: "Data", type: "file", accept: [".csv"] }],
  sha256: createHash("sha256").update(code).digest("hex"),
  code,
  ...changes,
});
const catalog = (...extensions: unknown[]) => ({ version: 1, extensions });

let root: string;
beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "latexdo-extensions-"));
});
afterEach(() => rm(root, { recursive: true, force: true }));

describe("the catalog", () => {
  it("leaves out what is not right", () => {
    const wrong = [
      entry({ id: "../up" }),
      entry({ id: "changed", code: `${code} ` }),
      entry({ id: "nameless", name: "" }),
      entry({ id: "odd-option", options: [{ id: "a", label: "A", type: "password" }] }),
      entry({ id: "no-choices", options: [{ id: "a", label: "A", type: "choice" }] }),
      null,
    ];
    expect(readCatalog(catalog(entry(), ...wrong)).map(({ id }) => id)).toEqual([
      "my-tool",
    ]);
    expect(() => readCatalog({ version: 2, extensions: [] })).toThrow(
      "could not be read",
    );
  });

  it("never hands out the code, and works offline from its copy", async () => {
    const copyPath = () => path.join(root, "kept", "extensions.json");
    const fetchCatalog = vi.fn().mockResolvedValueOnce(catalog(entry()));
    const online = createExtensionStore({ copyPath, fetchCatalog });
    expect((await online.list())[0]).not.toHaveProperty("code");

    fetchCatalog.mockRejectedValue(new Error("offline"));
    const offline = createExtensionStore({ copyPath, fetchCatalog });
    expect((await offline.list()).map(({ id }) => id)).toEqual(["my-tool"]);
    expect((await offline.get("my-tool")).code).toBe(code);
    await expect(offline.get("gone")).rejects.toThrow("no longer available");
    const fresh = createExtensionStore({ copyPath: () => root, fetchCatalog });
    await expect(fresh.list()).rejects.toThrow("offline");
  });
});

describe("the paper", () => {
  it("holds its files, without hidden ones and links", async () => {
    await mkdir(path.join(root, ".git"));
    await mkdir(path.join(root, "figures"));
    await writeFile(path.join(root, ".git", "config"), "secret");
    await writeFile(path.join(root, "main.tex"), "text");
    await writeFile(path.join(root, "figures", "plot.png"), "png");
    await symlink(os.homedir(), path.join(root, "home"));
    const { paper } = await readPaperFolder(root, "main.tex");
    expect(paper).toEqual({
      main: "main.tex",
      files: [
        { path: "figures/plot.png", size: 3 },
        { path: "main.tex", size: 4, text: "text" },
      ],
    });
    await expect(readPaperFolder(root, "other.tex")).rejects.toThrow("main .tex");
  });

  it("has the references LatexDo built out of sight", async () => {
    const job = path.join(root, ".latexdo", "build", "job-1");
    await mkdir(job, { recursive: true });
    await writeFile(path.join(job, "main.bbl"), "built");
    await writeFile(path.join(root, "main.tex"), "text");
    const { paper, places } = await readPaperFolder(root, "main.tex");
    expect(paper.files[0]).toEqual({ path: "main.bbl", size: 5, text: "built" });
    expect(places.get("main.bbl")).toBe(path.join(job, "main.bbl"));
  });
});

describe("an answer", () => {
  const paper = {
    main: "main.tex",
    files: [
      { path: "a.png", size: 1 },
      { path: "main.tex", size: 1, text: "x" },
    ],
  };

  it("cannot leave the paper or touch hidden files", () => {
    for (const bad of [
      "../x",
      "/etc/x",
      "a/../../x",
      "C:/x",
      "a\\x",
      "",
      "a//b",
      ".git/hooks/pre-commit",
      "a/.latexmkrc",
      "a:b",
    ]) {
      expect(isPaperPath(bad), bad).toBe(false);
      expect(() => readAnswer({ summary: "", edits: { [bad]: "x" } }, paper)).toThrow(
        "cannot use",
      );
    }
    expect(isPaperPath("tables/results.tex")).toBe(true);
    for (const bad of [
      null,
      {},
      { summary: "", edits: { "main.tex": true } },
      { summary: "", download: { files: { "missing.png": true } } },
    ])
      expect(() => readAnswer(bad, paper)).toThrow("cannot use");
  });

  it("is described by what it changes and leaves out", () => {
    const answer = readAnswer(
      {
        summary: "Done",
        notes: [
          { path: "main.tex", line: 2, text: "Look" },
          { path: "/etc", text: "Hm" },
          4,
        ],
        edits: { "new.tex": "n" },
        download: { name: "../my paper.zip", files: { "main.tex": "y" } },
      },
      paper,
    );
    expect(describeRun(answer, paper)).toEqual({
      summary: "Done",
      notes: [
        { path: "main.tex", line: 2, text: "Look" },
        { path: "", line: 0, text: "Hm" },
      ],
      changes: [
        { path: "main.tex", before: "x", after: "y" },
        { path: "new.tex", before: null, after: "n" },
      ],
      leftOut: ["a.png"],
      saveName: "my-paper.zip",
      canApply: true,
    });
  });

  it("is packed as a zip that other programs can read", async () => {
    await writeFile(path.join(root, "a.png"), "image");
    const places = new Map([["a.png", path.join(root, "a.png")]]);
    const files = { "a.png": true as const, "été/main.tex": "text ".repeat(99) };
    const zip = path.join(root, "out.zip");
    await writeFile(zip, await packDownload({ name: "out.zip", files }, places));
    const read = execFileSync(
      "python3",
      [
        "-c",
        "import sys,zipfile,json; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; print(json.dumps({n:z.read(n).decode() for n in z.namelist()}))",
        zip,
      ],
      { encoding: "utf8" },
    );
    expect(JSON.parse(read)).toEqual({
      "a.png": "image",
      "été/main.tex": files["été/main.tex"],
    });
    const single = await packDownload(
      { name: "a.txt", files: { "a.txt": "hi" } },
      places,
    );
    expect(single.toString()).toBe("hi");
  });
});
