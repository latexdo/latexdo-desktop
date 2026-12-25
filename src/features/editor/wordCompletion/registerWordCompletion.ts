import type * as Monaco from "monaco-editor";
import {
  inlineCompletionCache,
  type InlineCompletionCache,
} from "../inlineCompletion/inlineCompletionCache";
import { inlineCompletionContext } from "../inlineCompletion/inlineCompletion";
import { loadEnglishDictionary } from "./englishDictionary";
import {
  insideNonProse,
  projectProse,
  type ProjectProse,
  type ProsePlace,
} from "./projectProse";
import {
  isProseWordContext,
  matchTypedCase,
  MIN_PREFIX_LENGTH,
  type DictionaryWord,
} from "./wordCompletion";
import { wordListMayOpen } from "./wordListKeys";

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
  /** Whether the list may open at the word that starts here. */
  mayOpen?: (word: Monaco.IPosition, language: string) => boolean;
}

/** Languages that get word completion instead of Monaco's word list. */
export const proseLanguages = new Set(["latex", "markdown", "plaintext"]);

/** More words than this take longer to read than to type. */
const maxListed = 8;
/** Words this much less likely than the first only make the list longer. */
const minShareOfFirst = 0.04;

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
  mayOpen = wordListMayOpen,
}: WordCompletionOptions): Monaco.IDisposable {
  let dictionaryPromise: Promise<DictionaryWord[]> | null = null;
  let englishWords: Set<string> | null = null;
  prose.setOtherTexts(getOtherDocuments);

  /** Share of English words just before the cursor; null with too few to tell. */
  const englishShare = ({ before }: ProsePlace, dictionary: DictionaryWord[]) => {
    englishWords ??= new Set(dictionary.map((entry) => entry.key));
    const words = before.filter((word) => word.length > 1).slice(-20);
    const english = words.filter((word) => englishWords!.has(word.toLowerCase()));
    return words.length >= 4 ? english.length / words.length : null;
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

      const source = model.getValue();
      const offset = model.getOffsetAt(position);
      if (
        insideNonProse(source.slice(0, offset), source.slice(offset), { tables: true })
      )
        return { suggestions: [] };

      const place = prose.at(model, position);
      const share = englishShare(place, dictionary);
      const { words, finished, nearlyFinished } = place.model.complete(
        place.before,
        typed,
        dictionary,
        // English words are no help to someone writing in French.
        { limit: maxListed, english: share === null || share >= 0.5 },
      );
      const least = (words[0]?.probability ?? 0) * minShareOfFirst;
      const likely = words.filter((entry) => entry.probability >= least);
      let ranked = likely.map((entry) => ({
        ...entry,
        word: matchTypedCase(entry.word, typed),
        detail: entry.source === "document" ? "Word in this project" : "English word",
      }));

      const { prefix, lineSuffix } = inlineCompletionContext(source, offset);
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
      } else if (finished || nearlyFinished) {
        // A list over a finished word, or for one more letter, is in the way.
        return { suggestions: [] };
      }

      if (
        !ranked.length &&
        typed.length >= minCorrectedLength &&
        typed === typed.toLowerCase() &&
        (share ?? 0) >= 0.7
      ) {
        ranked = place.model
          .corrections(typed, dictionary)
          .map((entry) => ({ ...entry, detail: "Spelling" }));
      }

      // A slip is worth pointing out even while the AI writes.
      const start = { lineNumber: position.lineNumber, column: word.startColumn };
      if (ranked[0]?.detail !== "Spelling" && !mayOpen(start, model.getLanguageId()))
        return { suggestions: [] };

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
