/* eslint-disable @typescript-eslint/no-explicit-any */
// What the editor suggests and shows on hover in a LaTeX file.
import { renderHook } from "@testing-library/react";
import * as monaco from "monaco-editor";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultSettings } from "../features/settings/settings";
import type { AppCtx07 } from "./appContext";
import { useAppMonacoSetup } from "./useAppMonacoSetup";

const verify = vi.hoisted(() => vi.fn());
vi.mock("../features/citations/citationVerification", async (original) => ({
  ...(await original<object>()),
  verifyCitationCached: verify,
}));

const project = "0b8ff5a2-95b5-4d1c-9a4a-2f3f3c1f7a10";
const file = (relativePath: string) => ({
  type: "file",
  name: relativePath.split("/").at(-1)!,
  path: `/p/${relativePath}`,
  relativePath,
});
const text = (relativePath: string, content: string) => ({
  ...file(relativePath),
  kind: "text",
  content,
  savedContent: content,
});

let completions: monaco.languages.CompletionItemProvider[];
let hovers: monaco.languages.HoverProvider[];
const api = { readFile: vi.fn(), fileExists: vi.fn(), readAsset: vi.fn() };

function setup(source: string, overrides: Record<string, any> = {}) {
  const model = monaco.editor.createModel(source, "latex");
  const end = model.getPositionAt(source.length);
  const editor = { getModel: () => model, getPosition: vi.fn(() => end) };
  const ctx: any = {
    activePathRef: { current: "/p/main.tex" },
    citationCitedKeysRef: { current: new Set() },
    citationEntriesByKeyRef: { current: new Map() },
    citationEntriesRef: { current: [] },
    citationProjectFilesRef: { current: [] },
    documentsRef: { current: [text("main.tex", source)] },
    editorRef: { current: editor },
    figurePreviewCacheRef: { current: new Map() },
    installedExtensionSnippetsRef: { current: [] },
    mathPreviewForegrounds: {},
    projectEntriesRef: { current: [file("main.tex")] },
    projectIdRef: { current: project },
    settingsRef: { current: defaultSettings },
    ...overrides,
  };
  // Providers register once per page: this is a new page.
  delete (globalThis as any).__latexdoMonacoProviderGeneration;
  completions = [];
  hovers = [];
  const { result } = renderHook(() => useAppMonacoSetup(ctx as AppCtx07));
  result.current.configureMonaco(monaco as any);
  const token = { isCancellationRequested: false } as any;
  return {
    ctx,
    model,
    editor,
    token,
    async suggest(position = end) {
      const all: monaco.languages.CompletionItem[] = [];
      for (const provider of completions) {
        const list = await provider.provideCompletionItems(
          model,
          position,
          { triggerKind: 0 },
          token,
        );
        all.push(...(list?.suggestions ?? []));
      }
      return all;
    },
    async hover(column: number, line = 1) {
      for (const provider of hovers) {
        const hover: any = await provider.provideHover(
          model,
          new monaco.Position(line, column),
          token,
        );
        if (hover) return hover.contents.map((item: any) => item.value).join("\n");
      }
      return null;
    },
  };
}
const labels = (items: monaco.languages.CompletionItem[]) =>
  items.map(({ label }) => (typeof label === "string" ? label : label.label));
const named = (items: monaco.languages.CompletionItem[], name: string) =>
  items[labels(items).indexOf(name)];

beforeEach(() => {
  // The editor asks for the system's colors and contrast.
  window.matchMedia = vi.fn(() => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })) as unknown as typeof window.matchMedia;

  vi.spyOn(monaco.languages, "registerCompletionItemProvider").mockImplementation(
    (language, provider) => {
      if (language === "latex") completions.push(provider);
      return { dispose: vi.fn() };
    },
  );
  vi.spyOn(monaco.languages, "registerHoverProvider").mockImplementation(
    (language, provider) => {
      if (language === "latex") hovers.push(provider);
      return { dispose: vi.fn() };
    },
  );
  verify.mockReset().mockResolvedValue(null);
  api.readFile.mockReset().mockResolvedValue("");
  api.fileExists.mockReset().mockResolvedValue(false);
  api.readAsset.mockReset().mockResolvedValue(new Uint8Array([1, 2, 3]));
  window.latexdo = api as unknown as typeof window.latexdo;
});
afterEach(() => {
  for (const model of monaco.editor.getModels()) model.dispose();
  vi.restoreAllMocks();
});

describe("completing an argument", () => {
  it("offers environments, the project's own too, and writes the end", async () => {
    const h = setup("\\begin{", {
      documentsRef: {
        current: [
          text("main.tex", "\\begin{"),
          text("defs.tex", "\\newenvironment{remarkbox}{}{}"),
        ],
      },
    });
    const items = await h.suggest();
    expect(labels(items)).toEqual(expect.arrayContaining(["figure", "remarkbox"]));
    expect(named(items, "figure").insertText).toContain("\\end{");
    expect(JSON.stringify(named(items, "remarkbox"))).toContain("Used in this project");
  });

  it("puts the open environment first after \\end{", async () => {
    const items = await setup("\\begin{table}\ntext\n\\end{").suggest();
    const first = [...items].sort((a, b) =>
      (a.sortText ?? "").localeCompare(b.sortText ?? ""),
    )[0];
    expect(labels([first])).toEqual(["table"]);
    expect(first.insertText).not.toContain("\\end");
  });

  it.each([
    ["\\usepackage{", "amsmath"],
    ["\\documentclass{", "article"],
  ])("%s offers %s", async (source, name) => {
    expect(labels(await setup(source).suggest())).toContain(name);
  });

  it("offers only the project files that fit", async () => {
    const entries = ["main.tex", "ch/intro.tex", "fig/plot.png"].map(file);
    const projectEntriesRef = { current: entries };
    const input = labels(await setup("\\input{", { projectEntriesRef }).suggest());
    expect(input.join()).toContain("ch/intro");
    expect(input.join()).not.toContain("plot");
    const figures = labels(
      await setup("\\includegraphics{", { projectEntriesRef }).suggest(),
    );
    expect(figures.join()).toContain("plot");
    expect(figures.join()).not.toContain("intro");
  });

  it("offers the project's own commands", async () => {
    const source = "\\newcommand{\\mymodel}[1]{#1}\n\\my";
    expect(labels(await setup(source).suggest())).toContain("\\mymodel");
  });
});

describe("completing a reference", () => {
  const projectEntriesRef = { current: [file("main.tex"), file("closed.tex")] };

  it("offers labels from open and closed files, each once", async () => {
    api.readFile.mockResolvedValue("\\label{fig:a} \\label{tab:b}");
    const source = "\\label{fig:a}\\ref{";
    const items = await setup(source, { projectEntriesRef }).suggest();
    expect(labels(items)).toEqual(["fig:a", "tab:b"]);
    expect(api.readFile).toHaveBeenCalledWith(project, "closed.tex");
  });

  it("skips a file it cannot read", async () => {
    api.readFile.mockRejectedValue(new Error("gone"));
    const items = await setup("\\label{eq:x}\\ref{", { projectEntriesRef }).suggest();
    expect(labels(items)).toEqual(["eq:x"]);
  });

  it("offers nothing once the person typed on, or without a project", async () => {
    const h = setup("\\label{eq:x}\\ref{", { projectEntriesRef });
    api.readFile.mockImplementation(async () => {
      h.token.isCancellationRequested = true;
      return "\\label{late}";
    });
    expect(await h.suggest()).toEqual([]);
    expect(await h.suggest()).toEqual([]);
    const none = { projectIdRef: { current: "" } };
    expect(await setup("\\ref{", none).suggest()).toEqual([]);
    expect(await setup("\\cite{", none).suggest()).toEqual([]);
  });
});

it("suggests citations from the scanned bibliography", async () => {
  const bib = "@article{doe2020, title={Gardens}, author={Doe, A.}, year={2020}}";
  const h = setup("\\cite{", {
    citationProjectFilesRef: { current: [{ path: "refs.bib", content: bib }] },
    projectEntriesRef: { current: [file("main.tex"), file("refs.bib")] },
  });
  expect(labels(await h.suggest())).toContain("doe2020");
  h.token.isCancellationRequested = true;
  expect(await h.suggest()).toEqual([]);
});

describe("hovering", () => {
  const entry = {
    key: "doe2020",
    type: "article",
    title: "Gardens",
    author: "Doe, A.",
    year: "2020",
    fields: {},
  };

  it("describes a citation, even when checking it fails", async () => {
    verify.mockRejectedValue(new Error("offline"));
    const h = setup("See \\cite{doe2020,unknown}.", {
      citationEntriesByKeyRef: { current: new Map([["doe2020", entry]]) },
    });
    expect(await h.hover(13)).toContain("Gardens");
    expect(verify).toHaveBeenCalledWith(entry);
    expect(await h.hover(21)).toBeNull();
    expect(await h.hover(2)).toBeNull();
  });

  it("shows a figure, reading it only once", async () => {
    api.fileExists.mockImplementation(async (_p, name) => name === "plot.png");
    const h = setup("\\includegraphics{plot.png}");
    expect(await h.hover(20)).toContain("data:image/png");
    expect(await h.hover(20)).toContain("plot.png");
    expect(api.readAsset).toHaveBeenCalledOnce();
  });

  it("tries the next name when a figure cannot be read", async () => {
    api.fileExists.mockResolvedValue(true);
    api.readAsset.mockRejectedValue(new Error("damaged"));
    expect(await setup("\\includegraphics{plot.png}").hover(20)).toContain(
      "Figure not found",
    );
  });

  it("points to the compiled PDF for a PDF figure, and names a missing one", async () => {
    api.fileExists.mockImplementation(async (_p, name) => name === "plot.pdf");
    expect(await setup("\\includegraphics{plot.pdf}").hover(20)).toContain(
      "preview in the compiled PDF",
    );
    api.fileExists.mockRejectedValue(new Error("offline"));
    expect(await setup("\\includegraphics{plot.pdf}").hover(20)).toContain("not found");
  });

  it("does not look outside the project", async () => {
    expect(await setup("\\includegraphics{../../secret.png}").hover(20)).toMatch(
      /Cannot resolve|not found/,
    );
    expect(api.readAsset).not.toHaveBeenCalled();
    const none = { projectIdRef: { current: "" } };
    expect(await setup("\\includegraphics{plot.png}", none).hover(20)).toBeNull();
  });
});

describe("equation preview", () => {
  it.each([
    ["light", "#1f2937"],
    ["dark", "#abcdef"],
  ] as const)("writes in the ink of the %s theme", async (appearanceMode, ink) => {
    const { hover } = setup("$x^2$", {
      mathPreviewForegrounds: { [defaultSettings.colorTheme]: "#abcdef" },
      settingsRef: { current: { ...defaultSettings, appearanceMode } },
    });
    expect(decodeURIComponent((await hover(3))!)).toContain(`color:${ink}`);
  });
});
