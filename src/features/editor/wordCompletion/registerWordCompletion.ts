import type * as Monaco from "monaco-editor";
import {
  inlineCompletionCache,
  type InlineCompletionCache,
} from "../inlineCompletion/inlineCompletionCache";
import { inlineCompletionContext } from "../inlineCompletion/inlineCompletion";
import { loadEnglishDictionary } from "./englishDictionary";
import { projectProse, type ProjectProse, type ProsePlace } from "./projectProse";
import {
  isProseWordContext,
  matchTypedCase,
  MIN_PREFIX_LENGTH,
  type DictionaryWord,
} from "./wordCompletion";

export interface WordCompletionOptions {
  monaco: typeof Monaco;
  /** Read on every request, so the setting applies without a reload. */
  isEnabled: () => boolean;
  /** Text of the project's other documents. */
  getOtherDocuments: () => string[];
  loadDictionary?: () => Promise<DictionaryWord[]>;
  prose?: ProjectProse;
  /** AI suggestions on screen; the list puts their next word first. */
  suggestions?: InlineCompletionCache;
}

/** Languages that get word completion instead of Monaco's word list. */
export const proseLanguages = new Set(["latex", "markdown", "plaintext"]);

/** Shortest word that is checked for a slip of the finger. */
const minCorrectedLength = 5;

/**
 * Completes words in prose with the word most likely to come next here, going
 * by the project's own text and common English. Never inside commands, key
 * arguments or inline math, which the LaTeX providers handle.
 */
export function registerWordCompletion({
  monaco,
  isEnabled,
  getOtherDocuments,
  loadDictionary = loadEnglishDictionary,
  prose = projectProse,
  suggestions: cache = inlineCompletionCache,
}: WordCompletionOptions): Monaco.IDisposable {
  let dictionaryPromise: Promise<DictionaryWord[]> | null = null;
  let englishWords: Set<string> | null = null;
  prose.setOtherTexts(getOtherDocuments);

  /** Correcting French with an English dictionary would do harm. */
  const writesEnglish = ({ before }: ProsePlace, dictionary: DictionaryWord[]) => {
    englishWords ??= new Set(dictionary.map((entry) => entry.key));
    const words = before.filter((word) => word.length > 1).slice(-20);
    const english = words.filter((word) => englishWords!.has(word.toLowerCase()));
    return words.length >= 4 && english.length >= words.length * 0.7;
  };

  const provider: Monaco.languages.CompletionItemProvider = {
    async provideCompletionItems(model, position, _context, token) {
      if (!isEnabled()) return { suggestions: [] };
      const version = model.getVersionId();
      dictionaryPromise ??= loadDictionary().catch(() => {
        dictionaryPromise = null;
        return [];
      });
      const dictionary = await dictionaryPromise;
      if (
        !isEnabled() ||
        token.isCancellationRequested ||
        model.isDisposed() ||
        model.getVersionId() !== version
      )
        return { suggestions: [] };
      const word = model.getWordUntilPosition(position);
      const typed = word.word;
      if (typed.length < MIN_PREFIX_LENGTH) return { suggestions: [] };
      const line = model.getLineContent(position.lineNumber);
      if (!isProseWordContext(line, position.column)) return { suggestions: [] };

      const place = prose.at(model, position);
      const { words, finished } = place.model.complete(place.before, typed, dictionary);
      let ranked = words.map((entry) => ({
        ...entry,
        word: matchTypedCase(entry.word, typed),
        detail: entry.source === "document" ? "Word in this project" : "English word",
      }));

      const { prefix, lineSuffix } = inlineCompletionContext(
        model.getValue(),
        model.getOffsetAt(position),
      );
      const rest = /^[\p{L}\p{M}]+/u.exec(cache.get(prefix, lineSuffix) ?? "")?.[0];
      if (rest) {
        const next = typed + rest;
        ranked = ranked.filter((entry) => entry.word !== next);
        ranked.unshift({
          word: next,
          detail: "AI suggestion",
          probability: 1,
          source: "document",
        });
      } else if (finished) {
        // A list over a finished word is in the way, and Enter would change it.
        return { suggestions: [] };
      }

      if (
        !ranked.length &&
        typed.length >= minCorrectedLength &&
        typed === typed.toLowerCase() &&
        writesEnglish(place, dictionary)
      ) {
        ranked = place.model
          .corrections(typed, dictionary)
          .map((entry) => ({ ...entry, detail: "Spelling" }));
      }

      const wordEnd = model.getWordAtPosition(position)?.endColumn ?? position.column;
      // Replace the entire word even with Monaco's default insert mode.
      const range = new monaco.Range(
        position.lineNumber,
        word.startColumn,
        position.lineNumber,
        wordEnd,
      );
      return {
        suggestions: ranked.map(
          (entry, index): Monaco.languages.CompletionItem => ({
            label: entry.word,
            kind: monaco.languages.CompletionItemKind.Text,
            insertText: entry.word,
            // A correction does not start with what was typed.
            filterText: entry.detail === "Spelling" ? typed : entry.word,
            // Keep this ranking; Monaco would otherwise re-sort by label.
            sortText: String(index).padStart(4, "0"),
            detail: entry.detail,
            range,
          }),
        ),
        // Ranking and case depend on the full typed word, so ask again as it grows.
        incomplete: true,
      };
    },
  };

  const disposables = [...proseLanguages].map((language) =>
    monaco.languages.registerCompletionItemProvider(language, provider),
  );
  return { dispose: () => disposables.forEach((disposable) => disposable.dispose()) };
}
