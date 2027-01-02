// Monaco wiring for Copilot-style ghost text: an inline completions provider,
// so Monaco renders the grey text and its hover toolbar, Tab accepts it,
// Cmd/Ctrl+Right accepts one word, Escape dismisses it and Alt+\ asks for one
// right away. Without AI, what the project itself says next shows at once. With
// AI, only its answer shows, so the text never changes under the author's eyes;
// the project's words step in when the AI has nothing to say or is out of reach.
// Monaco itself waits 50 ms after a keystroke before it asks.

import type * as Monaco from "monaco-editor";
import type { NextEditModelClient } from "../nextEdit/nextEditModelClient";
import {
  insideNonProse,
  projectProse,
  type ProjectProse,
} from "../wordCompletion/projectProse";
import { proseLanguages } from "../wordCompletion/registerWordCompletion";
import { isProseWordContext } from "../wordCompletion/wordCompletion";
import { CompletionRequests } from "./completionRequests";
import {
  inlineCompletionContext,
  shouldOfferInlineCompletion,
  type InlineCompletionContext,
} from "./inlineCompletion";
import {
  inlineCompletionCache,
  type InlineCompletionCache,
} from "./inlineCompletionCache";

export interface InlineCompletionOptions {
  monaco: typeof Monaco;
  editor: Monaco.editor.ICodeEditor;
  /** Null while ghost text is off or the AI is not ready. */
  getClient: () => NextEditModelClient | null;
  /** Whether to suggest the next words without AI. */
  suggestsWords: () => boolean;
  cache?: InlineCompletionCache;
  prose?: ProjectProse;
}

const nothing = { items: [] };

export function registerInlineCompletion({
  monaco,
  editor,
  getClient,
  suggestsWords,
  cache = inlineCompletionCache,
  prose = projectProse,
}: InlineCompletionOptions): Monaco.IDisposable {
  const requests = new CompletionRequests(cache, () => {
    if (editor.hasTextFocus()) {
      // Asked twice at the same place, Monaco keeps its first answer unless it
      // is told to drop it. Both happen before the next frame is drawn.
      editor.trigger("latexdo", "editor.action.inlineSuggest.hide", {});
      editor.trigger("latexdo", "editor.action.inlineSuggest.trigger", {});
    }
  });

  /** The likely next words after the cursor, or after `selected` in the list. */
  const nextWords = (
    model: Monaco.editor.ITextModel,
    position: Monaco.Position,
    context: InlineCompletionContext,
    selected?: string,
  ): string | null => {
    const line = model.getLineContent(position.lineNumber);
    if (!/[\p{L}\p{M}\s(]$/u.test(context.prefix)) return null;
    if (!isProseWordContext(line, position.column)) return null;
    const offset = model.getOffsetAt(position);
    const source = model.getValue();
    if (insideNonProse(source.slice(0, offset), source.slice(offset))) return null;
    // Tab belongs to the snippet while its blanks are being filled in.
    const snippet = editor.getContribution("snippetController2") as {
      isInSnippet?: () => boolean;
    } | null;
    if (snippet?.isInSnippet?.()) return null;

    const { model: words, before, typed, startsSentence } = prose.at(model, position);
    if (selected) return words.continuation([...before, selected], "");
    if (typed) {
      return words.complete(before, typed).finished
        ? words.continuation([...before, typed], "")
        : words.continuation(before, typed);
    }
    const next = words.continuation(before, "")?.trimStart();
    if (!next) return null;
    return startsSentence ? next[0].toUpperCase() + next.slice(1) : next;
  };

  const provider: Monaco.languages.InlineCompletionsProvider = {
    provideInlineCompletions(model, position, request) {
      const client = model.getLanguageId() === "latex" ? getClient() : null;
      if (!client) requests.stop();
      if (!client && !suggestsWords()) return nothing;
      const explicit =
        request.triggerKind === monaco.languages.InlineCompletionTriggerKind.Explicit;
      const source = model.getValue();
      const context = inlineCompletionContext(source, model.getOffsetAt(position));

      let text: string | null = null;
      let waiting = false;
      if (client && shouldOfferInlineCompletion(context, explicit)) {
        text = cache.get(context.prefix, context.lineSuffix);
        if (!text) {
          const fileName = model.uri.path.split("/").pop() ?? "";
          waiting = requests.ask(
            { context, fileName, source },
            client,
            explicit ? 0 : (client.pauseMs ?? 0),
            explicit,
          );
        }
      } else {
        requests.stop();
      }

      // With the list open, grey text can only continue the selected entry.
      const selected = request.selectedSuggestionInfo;
      if (selected) {
        const typed = model.getValueInRange({
          ...selected.range,
          endLineNumber: position.lineNumber,
          endColumn: position.column,
        });
        const whole = typed + (text ?? "");
        if (text && whole.startsWith(selected.text)) {
          return { items: [{ insertText: whole, range: selected.range }] };
        }
        // A command from the list is not a word to continue.
        if (!suggestsWords() || !/^[\p{L}\p{M}]+$/u.test(selected.text)) return nothing;
        if (!shouldOfferInlineCompletion(context, true)) return nothing;
        const next = nextWords(model, position, context, selected.text);
        return next
          ? { items: [{ insertText: selected.text + next, range: selected.range }] }
          : nothing;
      }

      if (
        !text &&
        !waiting &&
        suggestsWords() &&
        shouldOfferInlineCompletion(context, true)
      ) {
        text = nextWords(model, position, context);
      }
      if (!text) return nothing;
      return {
        items: [{ insertText: text, range: monaco.Range.fromPositions(position) }],
      };
    },
    freeInlineCompletions() {},
  };

  const registrations = [...proseLanguages].map((language) =>
    monaco.languages.registerInlineCompletionsProvider(language, provider),
  );
  return {
    dispose() {
      requests.stop();
      for (const registration of registrations) registration.dispose();
    },
  };
}

/** Copilot's extra keys: accept one word and ask for a suggestion now. */
export function registerInlineCompletionKeys(
  editor: Monaco.editor.IStandaloneCodeEditor,
  monaco: typeof Monaco,
): Monaco.IDisposable[] {
  return [
    editor.addAction({
      id: "latexdo.inlineSuggest.acceptNextWord",
      label: "Accept Next Word of Inline Suggestion",
      keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.RightArrow],
      precondition: "editorTextFocus && inlineSuggestionVisible",
      run: () =>
        editor.trigger("keyboard", "editor.action.inlineSuggest.acceptNextWord", {}),
    }),
    editor.addAction({
      id: "latexdo.inlineSuggest.trigger",
      label: "Trigger Inline Suggestion",
      keybindings: [monaco.KeyMod.Alt | monaco.KeyCode.Backslash],
      precondition: "editorTextFocus && !editorReadonly",
      run: () => editor.trigger("keyboard", "editor.action.inlineSuggest.trigger", {}),
    }),
  ];
}
