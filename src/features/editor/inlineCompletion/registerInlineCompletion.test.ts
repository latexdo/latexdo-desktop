import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as monaco from "monaco-editor";
import type { NextEditModelCompletionRequest } from "../nextEdit/nextEditModelClient";
import { ProjectProse } from "../wordCompletion/projectProse";
import { InlineCompletionCache } from "./inlineCompletionCache";
import { registerInlineCompletion } from "./registerInlineCompletion";

const prose = "Our experiments on three benchmarks show that the proposed method ";

monaco.languages.register({ id: "latex" });

/** An AI whose answers the test writes piece by piece. */
function fakeAi() {
  const calls: Array<{
    request: NextEditModelCompletionRequest;
    signal: AbortSignal;
    finish: (reply: string | null) => Promise<void>;
  }> = [];
  return {
    calls,
    complete: (request: NextEditModelCompletionRequest, signal: AbortSignal) =>
      new Promise<string | null>((resolve) => {
        calls.push({
          request,
          signal,
          finish: async (reply) => {
            resolve(reply);
            await vi.advanceTimersByTimeAsync(0);
          },
        });
      }),
  };
}

function setup({
  ai = null as ReturnType<typeof fakeAi> | null,
  words = false,
  language = "latex",
  project = "",
} = {}) {
  const state = { ai, words, focus: true, inSnippet: false };
  const register = vi.spyOn(monaco.languages, "registerInlineCompletionsProvider");
  const trigger = vi.fn();
  const projectProse = new ProjectProse();
  projectProse.setOtherTexts(() => [project]);
  const disposable = registerInlineCompletion({
    monaco,
    editor: {
      hasTextFocus: () => state.focus,
      trigger,
      getContribution: () => ({ isInSnippet: () => state.inSnippet }),
    } as never,
    getClient: () => state.ai,
    suggestsWords: () => state.words,
    cache: new InlineCompletionCache(),
    prose: projectProse,
  });
  const provider = register.mock.calls[0][1];
  register.mockRestore();
  const model = monaco.editor.createModel("", language);
  /** The grey text at "|" (or the end). */
  const grey = (text: string, list?: string, explicit = false) => {
    const offset = text.includes("|") ? text.indexOf("|") : text.length;
    model.setValue(text.replaceAll("|", ""));
    const position = model.getPositionAt(offset);
    const word = model.getWordUntilPosition(position);
    const result = provider.provideInlineCompletions(
      model,
      position,
      {
        triggerKind: explicit ? 1 : 0,
        selectedSuggestionInfo: list
          ? {
              text: list,
              range: new monaco.Range(
                position.lineNumber,
                word.startColumn,
                position.lineNumber,
                position.column,
              ),
            }
          : undefined,
      } as never,
      new monaco.CancellationTokenSource().token,
    ) as monaco.languages.InlineCompletions;
    return (result.items[0]?.insertText as string | undefined) ?? null;
  };
  return {
    state,
    grey,
    trigger,
    /** Times new text was brought on screen. */
    shown: () =>
      trigger.mock.calls.filter(
        ([, id]) => id === "editor.action.inlineSuggest.trigger",
      ).length,
    dispose: () => (disposable.dispose(), model.dispose()),
  };
}

const pause = () => vi.advanceTimersByTimeAsync(40);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("grey text without AI", () => {
  it("suggests the next words at once", () => {
    const { grey, state } = setup({ words: true });
    expect(grey("To the best of our ")).toBe("knowledge");
    expect(grey("To the best of our")).toBe(" knowledge");
    expect(grey("To the best of our know")).toBe("ledge");
    expect(grey("(To the best of our |)")).toBe("knowledge");
    state.words = false;
    expect(grey("To the best of our ")).toBeNull();
  });

  it("continues the entry selected in the list", () => {
    const { grey } = setup({ words: true });
    expect(grey("On the oth", "other")).toBe("other hand");
    expect(grey("On the \\oth", "\\other")).toBeNull();
    expect(grey("On the oth", "otherworldly")).toBeNull();
  });

  it("starts a sentence with a capital", () => {
    const { grey } = setup({
      words: true,
      project: "we go home. ".repeat(9),
    });
    expect(grey("It ends. ")).toMatch(/^We go home/);
  });

  it.each([
    ["in a formula", "Let $x$ and $To the best of our |$"],
    ["in an equation", "\\begin{equation}\nTo the best of our |\n\\end{equation}"],
    ["in a citation", "\\cite{To the best of our |}"],
    ["before other text", "To the best of our |words"],
    ["after a dash", "To the best of our-"],
  ])("stays quiet %s", (_where, text) => {
    expect(setup({ words: true }).grey(text)).toBeNull();
  });

  it("leaves Tab to a snippet that is being filled in", () => {
    const { grey, state } = setup({ words: true });
    state.inSnippet = true;
    expect(grey("To the best of our ")).toBeNull();
  });
});

describe("grey text with AI", () => {
  it("shows the first words while the rest is still being written", async () => {
    const ai = fakeAi();
    const { grey, trigger, shown } = setup({ ai });
    expect(grey(prose)).toBeNull();
    await pause();
    expect(ai.calls[0].request).toMatchObject({
      infill: { prefix: prose, suffix: "" },
    });
    ai.calls[0].request.onText!("outperforms ");
    expect(trigger).not.toHaveBeenCalled();
    ai.calls[0].request.onText!("al");
    expect(trigger).not.toHaveBeenCalled();
    ai.calls[0].request.onText!("l known baselines by");
    expect(shown()).toBe(1);
    expect(grey(prose)).toBe("outperforms all known baselines");
    await ai.calls[0].finish("outperforms all known baselines by far. And more.");
    expect(shown()).toBe(2);
    expect(grey(prose)).toBe("outperforms all known baselines by far.");
    expect(ai.calls).toHaveLength(1);
  });

  it("keeps the request while the author types on, and the answer if it fits", async () => {
    const ai = fakeAi();
    const { grey, trigger, shown } = setup({ ai });
    grey(prose);
    await pause();
    grey(`${prose}out`);
    await pause();
    expect(ai.calls).toHaveLength(1);
    await ai.calls[0].finish("outperforms them.");
    expect(shown()).toBe(1);
    expect(grey(`${prose}out`)).toBe("performs them.");
    expect(grey(`${prose}out`, "outperforms")).toBe("outperforms them.");
  });

  it("asks again when the author went another way", async () => {
    const ai = fakeAi();
    const { grey, trigger, shown } = setup({ ai });
    grey(prose);
    await pause();
    grey(`${prose}fails`);
    await ai.calls[0].finish("outperforms them.");
    expect(trigger).not.toHaveBeenCalled();
    expect(ai.calls).toHaveLength(2);
    expect(ai.calls[1].request.infill?.prefix).toBe(`${prose}fails`);
    // Somewhere else entirely: the running request is stopped.
    grey(`${prose}fails\n\nA new and quite different paragraph `);
    expect(ai.calls[1].signal.aborted).toBe(true);
  });

  it("stops the model once the sentence is complete", async () => {
    const ai = fakeAi();
    const { grey } = setup({ ai });
    grey(prose);
    await pause();
    ai.calls[0].request.onText!("outperforms them, e.g. on speech.");
    expect(ai.calls[0].signal.aborted).toBe(false);
    ai.calls[0].request.onText!(" We");
    expect(ai.calls[0].signal.aborted).toBe(true);
    expect(grey(prose)).toBe("outperforms them, e.g. on speech.");
    await ai.calls[0].finish(null);
    expect(ai.calls).toHaveLength(1);
  });

  it("waits for a pause before asking a model that says so", async () => {
    const ai = { ...fakeAi(), pauseMs: 120 };
    const { grey } = setup({ ai });
    grey(prose);
    await vi.advanceTimersByTimeAsync(119);
    expect(ai.calls).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(ai.calls).toHaveLength(1);
  });

  it("asks once for a burst of keystrokes", async () => {
    const ai = fakeAi();
    const { grey } = setup({ ai });
    for (const letters of ["o", "ou", "out"]) grey(prose + letters);
    await pause();
    expect(ai.calls).toHaveLength(1);
    expect(ai.calls[0].request.infill?.prefix).toBe(`${prose}out`);
  });

  it("shows one suggestion, not the project's words first and the AI's after", async () => {
    const ai = fakeAi();
    const { grey } = setup({ ai, words: true });
    const text = "This is true to the best of our ";
    expect(grey(text)).toBeNull();
    await pause();
    await ai.calls[0].finish("present understanding.");
    expect(grey(text)).toBe("present understanding.");
  });

  it.each([null, ""])("falls back to the project's words on %j", async (reply) => {
    const ai = fakeAi();
    const { grey, shown } = setup({ ai, words: true });
    const text = "This is true to the best of our ";
    grey(text);
    await pause();
    await ai.calls[0].finish(reply);
    expect(shown()).toBe(1);
    expect(grey(text)).toBe("knowledge");
    await pause();
    // Not asked the same again by itself, only when the author insists.
    expect(ai.calls).toHaveLength(1);
    grey(text, undefined, true);
    await pause();
    expect(ai.calls).toHaveLength(2);
  });

  it("never shows a citation the model made up", async () => {
    const ai = fakeAi();
    const { grey } = setup({ ai });
    grey(prose);
    await pause();
    await ai.calls[0].finish("beats \\cite{gpt3} easily.");
    expect(grey(prose)).toBe("beats");
  });

  it("stays quiet after a failure, without focus and once switched off", async () => {
    const ai = fakeAi();
    const { grey, trigger, state } = setup({ ai });
    grey(prose);
    await pause();
    await ai.calls[0].finish(null);
    expect(ai.calls).toHaveLength(1);
    expect(grey(prose)).toBeNull();
    trigger.mockClear();
    grey(`${prose}x`);
    await pause();
    state.focus = false;
    await ai.calls[1].finish("outperforms them.");
    expect(trigger).not.toHaveBeenCalled();
    grey(`${prose}xx`);
    await pause();
    state.ai = null;
    expect(grey(`${prose}xx`)).toBeNull();
    expect(ai.calls[2].signal.aborted).toBe(true);
  });

  it("answers Alt+\\ at once, and only in LaTeX files", async () => {
    const ai = fakeAi();
    const latex = setup({ ai });
    latex.grey("We ", undefined, true);
    await vi.advanceTimersByTimeAsync(0);
    expect(ai.calls).toHaveLength(1);
    latex.dispose();
    expect(ai.calls[0].signal.aborted).toBe(true);
    const plain = setup({ ai, language: "plaintext" });
    plain.grey(prose);
    await pause();
    expect(ai.calls).toHaveLength(1);
  });
});
