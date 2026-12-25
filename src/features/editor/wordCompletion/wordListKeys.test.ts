import { afterEach, describe, expect, it, vi } from "vitest";
import * as monaco from "monaco-editor";
import {
  registerWordListKeys,
  setAiWritesGreyText,
  wordListMayOpen,
} from "./wordListKeys";

function setup(line: string, listContinues = false) {
  const model = monaco.editor.createModel(line, "latex");
  let press!: (event: object) => void;
  let change!: () => void;
  let enter!: () => void;
  const chosen = { set: vi.fn() };
  const trigger = vi.fn();
  const continueList = vi.fn();
  const editor = {
    createContextKey: () => chosen,
    onKeyDown: (listener: typeof press) => (press = listener),
    onDidChangeModelContent: (listener: typeof change) => (change = listener),
    addAction: ({ run }: { run: typeof enter }) => (enter = run),
    getPosition: () => new monaco.Position(1, line.length + 1),
    getModel: () => model,
    getAction: () => ({ isSupported: () => listContinues, run: continueList }),
    trigger,
  };
  registerWordListKeys(editor as never, monaco);
  const did = () => trigger.mock.calls.map(([, command]) => command);
  return { press, change, enter: () => enter(), chosen, did, continueList };
}

afterEach(() => setAiWritesGreyText(false));

describe("Enter while the word list is open", () => {
  it("starts a new line in prose", () => {
    const { enter, did } = setup("The results of the te");
    enter();
    expect(did()).toEqual(["hideSuggestWidget", "type"]);
  });

  it("goes on with a LaTeX list", () => {
    const { enter, did, continueList } = setup("\\item The te", true);
    enter();
    expect(continueList).toHaveBeenCalledOnce();
    expect(did()).toEqual(["hideSuggestWidget"]);
  });

  it.each(["\\sect", "See \\ref{fig", "Let $al", "\\cite{"])(
    "takes the entry after %s",
    (line) => {
      const { enter, did } = setup(line);
      enter();
      expect(did()).toEqual(["acceptSelectedSuggestion"]);
    },
  );

  it("takes a word chosen with the arrows, until the author types on", () => {
    const { press, change, chosen } = setup("The te");
    press({ keyCode: monaco.KeyCode.DownArrow });
    expect(chosen.set).toHaveBeenLastCalledWith(true);
    change();
    expect(chosen.set).toHaveBeenLastCalledWith(false);
  });
});

describe("the word list while the AI writes", () => {
  it("opens in LaTeX only when asked for with Ctrl+Space", () => {
    const { press } = setup("The te");
    const word = { lineNumber: 1, column: 5 };
    expect(wordListMayOpen(word, "latex")).toBe(true);
    setAiWritesGreyText(true);
    expect(wordListMayOpen(word, "latex")).toBe(false);
    expect(wordListMayOpen(word, "markdown")).toBe(true);
    press({ keyCode: monaco.KeyCode.Space });
    expect(wordListMayOpen(word, "latex")).toBe(false);
    press({ keyCode: monaco.KeyCode.Space, ctrlKey: true });
    expect(wordListMayOpen(word, "latex")).toBe(true);
    expect(wordListMayOpen({ lineNumber: 1, column: 9 }, "latex")).toBe(false);
  });
});
