import { execFileSync, spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  commandForScript,
  escapeLatexValue,
  parseLinkedResults,
  readLinkedResults,
  recordLinkedResults,
  renderLinkedResultsTex,
  syncLinkedResultsTex,
} from "./linkedResults.js";

let root: string;
const at = (name: string) => path.join(root, name);
const write = (target: string, content: string) => writeFile(target, content);
const save = (results: unknown, extra = {}) =>
  writeFile(at("latexdo-results.json"), JSON.stringify({ ...extra, results }));
const saved = async () =>
  JSON.parse(await readFile(at("latexdo-results.json"), "utf8"));
const statuses = async () =>
  Object.fromEntries(
    (await readLinkedResults(root)).results.map((r) => [r.name, r.status]),
  );

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "latexdo-results-"));
  await mkdir(at("code"));
  await writeFile(at("code/eval.py"), "print(94.2)");
  await writeFile(at("test.csv"), "a,b");
});
afterEach(() => rm(root, { recursive: true, force: true }));

describe("parsing", () => {
  it("reads full entries and bare values, and reports the unusable ones", () => {
    const { results, problems } = parseLinkedResults(
      JSON.stringify({
        results: {
          acc: { value: "94.20", script: "e.py", data: ["d.csv", "d.csv"] },
          runs: 5,
          "bad name": 1,
          "a:b": 1,
          empty: {},
          paths: { value: 1, data: [3] },
        },
      }),
    );
    expect(results).toMatchObject([
      { name: "acc", value: "94.20", inputs: ["e.py", "d.csv"] },
      { name: "runs", value: "5", inputs: [] },
    ]);
    expect(problems).toHaveLength(4);
  });

  it.each(["{", "[]", "{}", '{"results": []}'])("rejects %s", (text) => {
    expect(parseLinkedResults(text)).toMatchObject({ results: [], problems: [/./] });
  });
});

describe("commands", () => {
  it("guesses from the extension and quotes the path", () => {
    expect(commandForScript("a b/it's.py", "darwin")).toBe("python3 'a b/it'\\''s.py'");
    expect(commandForScript("it's.py", "win32")).toBe("python 'it''s.py'");
    expect(commandForScript("-c.R", "linux")).toBe("Rscript './-c.R'");
    expect(commandForScript("main.cpp")).toBeUndefined();
  });

  it("prefers run, and refuses commands that could hide part of themselves", () => {
    const parse = (run: unknown) =>
      parseLinkedResults(
        JSON.stringify({ results: { a: { value: 1, script: "a.py", run } } }),
      );
    expect(parse("make eval").results[0].command).toBe("make eval");
    for (const run of ["", "a\nb", "a\u202eb", 3]) {
      expect(parse(run)).toMatchObject({ results: [], problems: [/run/] });
    }
  });
});

describe("status", () => {
  it("notices a different run command", async () => {
    await save({ acc: { value: 1, script: "code/eval.py", run: "x --seed 1" } });
    await recordLinkedResults(root, ["acc"], write);
    const { results } = await saved();
    results.acc.run = "x --seed 2";
    await save(results);
    expect(await statuses()).toEqual({ acc: "outdated" });
  });

  it("follows a result from unrecorded to outdated", async () => {
    await save(
      { acc: { value: "94.2", script: "code/eval.py", data: "test.csv", unit: "%" } },
      { note: "keep" },
    );
    expect(await statuses()).toEqual({ acc: "unrecorded" });

    await recordLinkedResults(root, ["acc"], write, () => new Date(0));
    expect(await statuses()).toEqual({ acc: "current" });
    const document = await saved();
    expect(document).toMatchObject({
      note: "keep",
      results: {
        acc: { unit: "%", recorded: { recordedAt: "1970-01-01T00:00:00.000Z" } },
      },
    });
    expect(document.results.acc.recorded).not.toHaveProperty("commit");

    await writeFile(at("test.csv"), "a,b,c");
    expect((await readLinkedResults(root)).results[0]).toMatchObject({
      status: "outdated",
      affectedInputs: ["test.csv"],
    });

    document.results.acc.value = "95.0";
    await save(document.results);
    expect(await statuses()).toEqual({ acc: "changed" });
  });

  it("notices when an input is added or removed", async () => {
    await save({ acc: { value: 1, script: "code/eval.py" } });
    await recordLinkedResults(root, ["acc"], write);
    const { results } = await saved();
    results.acc.data = "test.csv";
    await save(results);
    expect(await statuses()).toEqual({ acc: "outdated" });
  });

  it("does not read inputs outside the paper folder", async () => {
    const outside = await mkdtemp(path.join(os.tmpdir(), "latexdo-outside-"));
    try {
      await writeFile(path.join(outside, "secret"), "x");
      await symlink(path.join(outside, "secret"), at("link"));
      await save({
        up: { value: 1, data: "../secret" },
        link: { value: 1, data: "link" },
        gone: { value: 1, data: "gone.csv" },
        none: { value: 1 },
      });
      expect(await statuses()).toEqual({
        up: "missing-input",
        link: "missing-input",
        gone: "missing-input",
        none: "untraced",
      });
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });

  it("reports a paper without linked results", async () => {
    expect(await readLinkedResults(root)).toEqual({
      exists: false,
      results: [],
      problems: [],
    });
  });
});

describe("recording", () => {
  it("stores the commit and whether the inputs differ from it", async () => {
    const git = (...args: string[]) =>
      execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], {
        cwd: root,
      });
    git("init", "-q");
    git("add", ".");
    git("-c", "commit.gpgsign=false", "commit", "-qm", "x");
    await save({ acc: { value: 1, script: "code/eval.py" } });
    await recordLinkedResults(root, ["acc"], write);
    const clean = (await saved()).results.acc.recorded;
    expect(clean.commit).toMatch(/^[0-9a-f]{40}/);
    expect(clean).not.toHaveProperty("uncommittedChanges");

    await writeFile(at("code/eval.py"), "changed");
    await recordLinkedResults(root, ["acc"], write);
    expect((await saved()).results.acc.recorded.uncommittedChanges).toBe(true);
  });

  it("writes nothing when one of the results cannot be recorded", async () => {
    await save({
      ok: { value: 1, script: "code/eval.py" },
      gone: { value: 1, script: "gone.py" },
      none: 1,
    });
    const writer = vi.fn(write);
    for (const name of ["gone", "none", "unknown"]) {
      await expect(recordLinkedResults(root, ["ok", name], writer)).rejects.toThrow(
        name,
      );
    }
    expect(writer).not.toHaveBeenCalled();
  });
});

describe("generated LaTeX", () => {
  it("only writes when a value changed", async () => {
    const writer = vi.fn(write);
    await syncLinkedResultsTex(root, writer);
    expect(writer).not.toHaveBeenCalled();
    await save({ acc: 1 });
    await syncLinkedResultsTex(root, writer);
    await syncLinkedResultsTex(root, writer);
    expect(writer).toHaveBeenCalledTimes(1);
    await writeFile(at("latexdo-results.json"), "{ half written");
    await syncLinkedResultsTex(root, writer);
    expect(writer).toHaveBeenCalledTimes(1);
  });

  it("embeds the results in the PDF only when asked", async () => {
    const tex = () => readFile(at("latexdo-results.tex"), "utf8");
    await save({ acc: 1 });
    await syncLinkedResultsTex(root, write);
    expect(await tex()).not.toContain("embedfile");
    await save({ acc: 1 }, { embed: true });
    await syncLinkedResultsTex(root, write);
    expect(await tex()).toContain("\\embedfile[");
  });

  it("never replaces a file LatexDo did not write", async () => {
    await save({ acc: 1 });
    await writeFile(at("latexdo-results.tex"), "mine");
    await expect(syncLinkedResultsTex(root, write)).rejects.toThrow("not generated");
    expect(await readFile(at("latexdo-results.tex"), "utf8")).toBe("mine");
  });

  it("escapes values as plain text", () => {
    expect(escapeLatexValue("94%\n\\input{x}_$")).toBe(
      "94\\% \\textbackslash{}input\\{x\\}\\_\\$",
    );
  });

  const hasLatex = spawnSync("pdflatex", ["--version"]).status === 0;
  it.skipIf(!hasLatex)(
    "compiles in text, headings, captions and math",
    async () => {
      await writeFile(
        at("latexdo-results.tex"),
        renderLinkedResultsTex([
          { name: "acc.test_1", value: "94.2%" },
          {
            name: "delta",
            value: "-0.3",
            baseline: "zero",
            recorded: { recordedAt: "2026-12-22T10:00:00.000Z" },
          },
          { name: "zero", value: "0.10" },
        ]),
      );
      await writeFile(
        at("main.tex"),
        String.raw`\documentclass{article}
\input{latexdo-results}
\begin{document}
\section{Got \result{acc.test_1}}
\begin{figure}\caption{At \result{acc.test_1}}\end{figure}
$\result{delta}$ and \result{absent}
\edef\shown{\result{delta} \resultdate{delta} \resultdiff{delta}}\typeout{EXPANDED[\shown]}
\end{document}`,
      );
      const run = spawnSync(
        "pdflatex",
        ["-interaction=nonstopmode", "-halt-on-error", "main.tex"],
        { cwd: root, encoding: "utf8" },
      );
      expect(run.stdout).toContain("EXPANDED[-0.3 2026-12-22 -0.40]");
      expect(run.status).toBe(0);
    },
    60_000,
  );
});
