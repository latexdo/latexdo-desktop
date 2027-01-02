import { gzipSync } from "node:zlib";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { arxivIdOf, mainTexFile, safeEntryPath, sourceFiles } from "./arxivSource.js";
import { pdfToLatex } from "./pdfToLatex.js";

function tar(files: Record<string, string>, kind = "0"): Uint8Array {
  const blocks = Object.entries(files).flatMap(([name, content]) => {
    const header = Buffer.alloc(512);
    const data = Buffer.from(content);
    header.write(name, 0);
    header.write(data.length.toString(8).padStart(11, "0"), 124);
    header.write(kind, 156);
    header.write("ustar", 257);
    const body = Buffer.alloc(Math.ceil(data.length / 512) * 512);
    data.copy(body);
    return [header, body];
  });
  return new Uint8Array(Buffer.concat([...blocks, Buffer.alloc(1024)]));
}
const paper = "\\documentclass{article}\\begin{document}Hi\\end{document}";

afterEach(() => vi.unstubAllGlobals());

describe("the source of an arXiv paper", () => {
  it("knows an arXiv PDF by its name or its stamp, not by a citation", () => {
    expect(arxivIdOf("1706.03762v7.pdf", "")).toBe("1706.03762v7");
    expect(arxivIdOf("2401.00001 (1).pdf", "")).toBe("2401.00001");
    expect(arxivIdOf("a.pdf", "arXiv:1706.03762v7 [cs.CL] 2 Aug 2023")).toBe(
      "1706.03762v7",
    );
    expect(arxivIdOf("a.pdf", "see arXiv:1706.03762v7, 2017")).toBeNull();
  });

  it("keeps files inside the folder, and leaves out what could run", () => {
    expect(safeEntryPath("./figs/a.png")).toBe("figs/a.png");
    for (const name of ["../a", "/etc/a", "a/../../b", ".git/config", "latexmkrc"])
      expect(safeEntryPath(name)).toBeNull();
    expect(sourceFiles(tar({ "../x.tex": paper, "ok.tex": paper }))).toHaveLength(1);
    // A symbolic link.
    expect(sourceFiles(tar({ "link.tex": "" }, "2"))).toEqual([]);
  });

  it("finds the paper among its parts", () => {
    const files = sourceFiles(
      gzipSync(
        tar({
          "intro.tex": "Hello",
          "fig/standalone.tex": "\\documentclass{standalone}",
          "ms.tex": paper,
        }),
      ),
    );
    expect(mainTexFile(files)).toBe("ms.tex");
    expect(sourceFiles(Buffer.from("%PDF-1.5"))).toEqual([]);
    expect(sourceFiles(gzipSync(paper))[0].path).toBe("main.tex");
  });

  it("makes a project with the original beside it, or leaves nothing", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "latexdo-pdf-"));
    try {
      vi.stubGlobal("fetch", () =>
        Promise.resolve(new Response(Buffer.from(gzipSync(tar({ "ms.tex": paper }))))),
      );
      const folder = path.join(root, "paper");
      const data = new TextEncoder().encode("%PDF-1.4 broken");
      const request = { fileName: "1706.03762.pdf", firstPage: "", data };
      expect(await pdfToLatex(folder, request, "test")).toMatchObject({
        relativePath: "ms.tex",
        from: "arxiv",
      });
      expect(await readFile(path.join(folder, "original.pdf"), "utf8")).toContain(
        "PDF",
      );
      // A folder that exists is never filled or removed.
      await expect(pdfToLatex(folder, request, "test")).rejects.toThrow();
      expect((await readdir(folder)).sort()).toEqual(["ms.tex", "original.pdf"]);
      await expect(
        pdfToLatex(path.join(root, "b"), { ...request, fileName: "b.pdf" }, "test"),
      ).rejects.toThrow();
      expect(await readdir(root)).toEqual(["paper"]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
