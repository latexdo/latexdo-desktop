import { describe, expect, it, vi } from "vitest";
import * as monaco from "monaco-editor";
import { registerWordCompletion } from "./registerWordCompletion";
import { InlineCompletionCache } from "../inlineCompletion/inlineCompletionCache";
import { ProjectProse } from "./projectProse";
import { sortDictionary } from "./wordCompletion";

function setup(
  enabled = true,
  others: string[] = [],
  suggestions = new InlineCompletionCache(),
  mayOpen = () => true,
) {
  const register = vi.spyOn(monaco.languages, "registerCompletionItemProvider");
  const disposable = registerWordCompletion({
    monaco,
    isEnabled: () => enabled,
    getOtherDocuments: () => others,
    prose: new ProjectProse(),
    suggestions,
    mayOpen,
    loadDictionary: async () =>
      sortDictionary([
        { word: "result", key: "result", tier: 0 },
        { word: "research", key: "research", tier: 1 },
        { word: "receive", key: "receive", tier: 1 },
        ...["we", "that", "the", "authors", "all", "often"].map((word) => ({
          word,
          key: word,
          tier: 0,
        })),
      ]),
  });
  const provider = register.mock.calls[0][1] as monaco.languages.CompletionItemProvider;
  const languages = register.mock.calls.map(([language]) => language);
  register.mockRestore();
  return { provider, disposable, languages };
}

async function complete(
  provider: monaco.languages.CompletionItemProvider,
  text: string,
  column = text.length + 1,
) {
  const model = monaco.editor.createModel(text, "latex");
  const list = await provider.provideCompletionItems(
    model,
    new monaco.Position(1, column),
    { triggerKind: monaco.languages.CompletionTriggerKind.Invoke },
    new monaco.CancellationTokenSource().token,
  );
  model.dispose();
  return list;
}

describe("registerWordCompletion", () => {
  it("serves prose languages and can be disposed", () => {
    const { disposable, languages } = setup();
    expect(languages).toEqual(["latex", "markdown", "plaintext"]);
    disposable.dispose();
  });

  it("suggests project words, then dictionary words, in that order", async () => {
    const { provider, disposable } = setup(true, ["resilience resilience"]);
    const list = await complete(provider, "The res");
    expect(list?.suggestions.slice(0, 2).map((item) => item.label)).toEqual([
      "resilience",
      "results",
    ]);
    expect(list?.suggestions[0]).toMatchObject({
      detail: "Word in this project",
      sortText: "0000",
    });
    expect(list?.suggestions.find((item) => item.label === "research")?.detail).toBe(
      "English word",
    );
    expect(list?.incomplete).toBe(true);
    disposable.dispose();
  });

  it("replaces the whole word when the cursor is inside it", async () => {
    const { provider, disposable } = setup();
    const list = await complete(provider, "resxyz", 4);
    const range = list?.suggestions[0].range as monaco.IRange;
    expect(range.startColumn).toBe(1);
    expect(range.endColumn).toBe(7);
    const model = monaco.editor.createModel("resxyz", "latex");
    const result = list!.suggestions.find((item) => item.label === "result")!;
    model.applyEdits([
      { range: result.range as monaco.IRange, text: result.insertText },
    ]);
    expect(model.getValue()).toBe("result");
    model.dispose();
    disposable.dispose();
  });

  it("shares dictionary loading and ignores stale, cancelled, or disabled requests", async () => {
    let enabled = true;
    let finish!: (words: ReturnType<typeof sortDictionary>) => void;
    const loadDictionary = vi.fn(
      () =>
        new Promise<ReturnType<typeof sortDictionary>>((resolve) => {
          finish = resolve;
        }),
    );
    const register = vi.spyOn(monaco.languages, "registerCompletionItemProvider");
    const disposable = registerWordCompletion({
      monaco,
      isEnabled: () => enabled,
      getOtherDocuments: () => [],
      prose: new ProjectProse(),
      loadDictionary,
    });
    const provider = register.mock.calls[0][1];
    register.mockRestore();
    const model = monaco.editor.createModel("res", "latex");
    const token = new monaco.CancellationTokenSource();
    const request = () =>
      provider.provideCompletionItems(
        model,
        new monaco.Position(1, 4),
        { triggerKind: monaco.languages.CompletionTriggerKind.Invoke },
        token.token,
      );
    const first = request();
    const second = request();
    finish(sortDictionary([{ word: "result", key: "result", tier: 0 }]));
    expect((await first)?.suggestions.map((item) => item.label)).toContain("result");
    expect((await second)?.suggestions.map((item) => item.label)).toContain("result");
    expect(loadDictionary).toHaveBeenCalledTimes(1);
    const stale = request();
    model.setValue("other");
    expect((await stale)?.suggestions).toEqual([]);
    model.setValue("res");
    const disabled = request();
    enabled = false;
    expect((await disabled)?.suggestions).toEqual([]);
    enabled = true;
    const cancelled = request();
    token.cancel();
    expect((await cancelled)?.suggestions).toEqual([]);
    token.dispose();
    model.dispose();
    disposable.dispose();
  });

  it("stays quiet when off, in commands, and for one letter", async () => {
    const off = setup(false);
    expect((await complete(off.provider, "res"))?.suggestions).toEqual([]);
    off.disposable.dispose();
    const { provider, disposable } = setup();
    expect((await complete(provider, String.raw`\cite{res`))?.suggestions).toEqual([]);
    expect((await complete(provider, "r"))?.suggestions).toEqual([]);
    disposable.dispose();
  });

  it("closes the list over a finished word, so Enter starts a new line", async () => {
    const { provider, disposable } = setup();
    expect((await complete(provider, "It is shown that the"))?.suggestions).toEqual([]);
    disposable.dispose();
  });

  it("does not open for a last letter, nor in formulas, code or the preamble", async () => {
    const { provider, disposable } = setup();
    const labels = async (text: string) => {
      const model = monaco.editor.createModel(text.replaceAll("|", ""), "latex");
      const list = await provider.provideCompletionItems(
        model,
        model.getPositionAt(text.indexOf("|")),
        { triggerKind: monaco.languages.CompletionTriggerKind.Invoke },
        new monaco.CancellationTokenSource().token,
      );
      model.dispose();
      return list?.suggestions.map((item) => item.label);
    };
    expect(await labels("This is one of th|")).toEqual([]);
    expect(await labels("\\begin{align}\n  res|\n\\end{align}")).toEqual([]);
    expect(await labels("res|\n\\begin{document}\n\\end{document}")).toEqual([]);
    expect(await labels("\\title{The res|}\n\\begin{document}")).toContain("research");
    expect(await labels("\\begin{tabular}{l}\n  The res|")).toContain("research");
    disposable.dispose();
  });

  it("offers a few likely words, never names of packages", async () => {
    const { provider, disposable } = setup(true, [
      "\\documentclass{resume}\n\\newlength\\x resizebox\n\\begin{document}\nresin\n\\end{document}",
    ]);
    const list = await complete(provider, "The res");
    const labels = list!.suggestions.map((item) => item.label);
    expect(labels).toContain("resin");
    expect(labels).not.toContain("resizebox");
    expect(labels.length).toBeLessThanOrEqual(8);
    disposable.dispose();
  });

  it("leaves the place to the AI's grey text, but still points out a slip", async () => {
    const { provider, disposable } = setup(true, [], undefined, () => false);
    expect((await complete(provider, "The new res"))?.suggestions).toEqual([]);
    const list = await complete(provider, "We often that the authors recieve");
    expect(list?.suggestions[0].label).toBe("receive");
    disposable.dispose();
  });

  it("corrects a slip in English text, never a name or another language", async () => {
    const { provider, disposable } = setup();
    const list = await complete(provider, "We often that the authors recieve");
    expect(list?.suggestions[0]).toMatchObject({
      label: "receive",
      detail: "Spelling",
      filterText: "recieve",
    });
    for (const text of [
      "We often that the authors Recieve",
      "Nous avons montré que les auteurs recieve",
      "recieve",
    ])
      expect((await complete(provider, text))?.suggestions).toEqual([]);
    disposable.dispose();
  });

  it("puts the word the AI suggests first", async () => {
    const suggestions = new InlineCompletionCache();
    suggestions.set("The new ", "", "resonator works.");
    const { provider, disposable } = setup(true, [], suggestions);
    const list = await complete(provider, "The new res");
    expect(list?.suggestions[0]).toMatchObject({
      label: "resonator",
      detail: "AI suggestion",
    });
    expect(list?.suggestions[1].label).toBe("results");
    disposable.dispose();
  });
});
