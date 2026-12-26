// Both editors' completion of \cite{…} and \ref{…} from the paper's index.
import * as monaco from "monaco-editor";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerLatexCompletions as registerInViewer } from "../../latexdo/src/editor/registerLatexCompletions";
import type { LatexIndex } from "./latexIndex";
import { registerLatexCompletions } from "./registerLatexCompletions";

const index = {
  citedKeys: ["lee2021"],
  citations: [
    {
      key: "doe2020",
      type: "article",
      title: "Gardens",
      author: "Doe, A.",
      year: "2020",
      journal: "Soil",
    },
    { key: "lee2021", type: "book", title: "Rivers", author: "Lee, B.", year: "2021" },
  ],
  labels: [
    {
      key: "fig:map",
      kind: "figure",
      line: 9,
      sourceFile: "main.tex",
      caption: "The map",
    },
    {
      key: "sec:end",
      kind: "section",
      line: 20,
      sourceFile: "end.tex",
      title: "The end",
    },
  ],
} as unknown as LatexIndex;

beforeEach(() => {
  window.matchMedia = vi.fn(() => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })) as unknown as typeof window.matchMedia;
});
afterEach(() => vi.restoreAllMocks());

describe.each([
  ["the app's editor", registerLatexCompletions],
  ["the viewer's editor", registerInViewer as typeof registerLatexCompletions],
])("%s", (_name, register) => {
  async function complete(line: string) {
    const spy = vi
      .spyOn(monaco.languages, "registerCompletionItemProvider")
      .mockReturnValue({ dispose: vi.fn() });
    register(() => index);
    const provider = spy.mock.lastCall![1];
    const model = monaco.editor.createModel(line, "latex");
    const list = await provider.provideCompletionItems(
      model,
      new monaco.Position(1, line.length + 1),
      { triggerKind: 0 },
      {} as monaco.CancellationToken,
    );
    model.dispose();
    return list!.suggestions;
  }

  it("offers the bibliography inside \\cite{}", async () => {
    const items = await complete("See \\cite{");
    expect(items.map((item) => item.insertText).sort()).toEqual(["doe2020", "lee2021"]);
    const doe = JSON.stringify(items.find((item) => item.insertText === "doe2020"));
    expect(doe).toContain("Gardens");
    expect(doe).toContain("2020");
  });

  it("offers labels with where they are inside \\ref{}", async () => {
    const items = await complete("See \\ref{");
    expect(items.map((item) => item.insertText)).toEqual(["fig:map", "sec:end"]);
    expect(items[0].detail).toBe("figure · main.tex · line 9");
    expect(JSON.stringify(items[0].documentation)).toContain("The map");
    expect(JSON.stringify(items[1].documentation)).toContain("The end");
  });

  it("replaces what was typed so far, and only that", async () => {
    const [item] = await complete("See \\ref{fig");
    const range = "insert" in item.range ? item.range.replace : item.range;
    expect([range.startColumn, range.endColumn]).toEqual([10, 13]);
  });

  it("stays quiet in ordinary text", async () => {
    expect(await complete("Plain text")).toEqual([]);
  });
});
