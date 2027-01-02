import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { recordLinkedResults, syncLinkedResultsTex } from "./linkedResults.js";
import { compareWithFolder, readPdfResults } from "./linkedResultsPdf.js";

let root: string;
const at = (name: string) => path.join(root, name);
const write = (target: string, content: string) => writeFile(target, content);
const has = (tool: string) => spawnSync(tool, ["--version"]).status === 0;
const hasEmbedfile = () =>
  spawnSync("kpsewhich", ["embedfile.sty"], { encoding: "utf8" }).stdout?.trim();

async function build(engine: string, embed: boolean): Promise<Uint8Array> {
  await writeFile(
    at("latexdo-results.json"),
    JSON.stringify({
      embed,
      repository: "https://example.org/code",
      results: {
        acc: { value: "94.2%", script: "eval.py", data: ["a.csv", "b.csv"] },
        bare: 1,
      },
    }),
  );
  await recordLinkedResults(root, ["acc"], write);
  await syncLinkedResultsTex(root, write);
  const run = spawnSync(
    engine,
    ["-interaction=nonstopmode", "-halt-on-error", "main.tex"],
    { cwd: root, encoding: "utf8" },
  );
  expect(run.status, run.stdout).toBe(0);
  return new Uint8Array(await readFile(at("main.pdf")));
}

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "latexdo-pdf-results-"));
  for (const name of ["eval.py", "a.csv", "b.csv"]) await writeFile(at(name), name);
  await writeFile(
    at("main.tex"),
    String.raw`\documentclass{article}
\input{latexdo-results}
\usepackage{hyperref}
\begin{document}\result{acc}\end{document}`,
  );
});
afterEach(() => rm(root, { recursive: true, force: true }));

describe("linked results in a PDF", () => {
  it.skipIf(!has("pdflatex") || !hasEmbedfile())(
    "compares what the PDF carries with the open folder",
    async () => {
      const pdf = await build("pdflatex", true);
      await writeFile(at("a.csv"), "edited");
      await rm(at("b.csv"));
      await writeFile(at("latexdo-results.json"), '{"results":{"acc":"90%"}}');
      expect(await compareWithFolder(await readPdfResults(pdf), root)).toMatchObject({
        repository: "https://example.org/code",
        reproducible: true,
        local: [{ name: "acc", value: "90%" }],
        problems: [],
        results: [
          {
            name: "acc",
            value: "94.2%",
            changedAfterRecording: false,
            inputs: [
              { path: "eval.py", match: "same" },
              { path: "a.csv", match: "different" },
              { path: "b.csv", match: "missing" },
            ],
          },
          { name: "bare", value: "1", inputs: [] },
        ],
      });
    },
    60_000,
  );

  it.skipIf(!has("pdflatex"))(
    "explains a PDF without them",
    async () => {
      const pdf = await build("pdflatex", false);
      await expect(readPdfResults(pdf)).rejects.toThrow("no linked results");
    },
    60_000,
  );

  it.skipIf(!has("xelatex"))(
    "still compiles with XeLaTeX, which cannot embed them",
    async () => {
      const pdf = await build("xelatex", true);
      await expect(readPdfResults(pdf)).rejects.toThrow("no linked results");
    },
    60_000,
  );
});
