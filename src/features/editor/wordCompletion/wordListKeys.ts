// The word list opens while someone writes prose, so Enter has to go on meaning
// "new line": only a word chosen with the arrow keys is taken by Enter. Tab
// takes the first word, as it takes grey text.

import type * as Monaco from "monaco-editor";
import { isProseWordContext } from "./wordCompletion";

/** Where the author opened the list by hand: the word's line and first column. */
let askedAt: Monaco.IPosition | null = null;

/** The AI writes grey text in LaTeX files. */
let aiWrites = false;

export function setAiWritesGreyText(writes: boolean): void {
  aiWrites = writes;
}

/**
 * Whether the list may open at the word that starts here without being asked.
 * Not while the AI writes grey text: the list would hide it, and both would
 * want the Tab key. Ctrl+Space still opens it.
 */
export function wordListMayOpen(word: Monaco.IPosition, language: string): boolean {
  if (!aiWrites || language !== "latex") return true;
  return askedAt?.lineNumber === word.lineNumber && askedAt.column === word.column;
}

export function registerWordListKeys(
  editor: Monaco.editor.IStandaloneCodeEditor,
  monaco: typeof Monaco,
): Monaco.IDisposable[] {
  const chosen = editor.createContextKey<boolean>("latexdoWordChosen", false);
  const { KeyCode } = monaco;
  const arrows = new Set([
    KeyCode.UpArrow,
    KeyCode.DownArrow,
    KeyCode.PageUp,
    KeyCode.PageDown,
  ]);
  return [
    editor.onKeyDown((event) => {
      if (arrows.has(event.keyCode)) chosen.set(true);
      if (event.keyCode !== KeyCode.Space || !(event.ctrlKey || event.metaKey)) return;
      const position = editor.getPosition();
      const word = position && editor.getModel()?.getWordUntilPosition(position);
      if (!word) return;
      askedAt = { lineNumber: position.lineNumber, column: word.startColumn };
      // Opened on purpose, the list is there to choose from.
      chosen.set(true);
    }),
    editor.onDidChangeModelContent(() => chosen.set(false)),
    editor.addAction({
      id: "latexdo.newLineOverWordList",
      label: "New Line",
      keybindings: [KeyCode.Enter],
      precondition:
        "editorTextFocus && suggestWidgetVisible && suggestionMakesTextEdit && !latexdoWordChosen",
      run: () => {
        const position = editor.getPosition();
        const line = position && editor.getModel()?.getLineContent(position.lineNumber);
        if (
          !line ||
          !/[\p{L}\p{M}]$/u.test(line.slice(0, position.column - 1)) ||
          !isProseWordContext(line, position.column)
        ) {
          // Commands, keys and labels: Enter takes the entry.
          editor.trigger("keyboard", "acceptSelectedSuggestion", {});
          return;
        }
        editor.trigger("keyboard", "hideSuggestWidget", {});
        const continueList = editor.getAction("latexdo.continueLatexList");
        if (continueList?.isSupported()) void continueList.run();
        else editor.trigger("keyboard", "type", { text: "\n" });
      },
    }),
  ];
}
