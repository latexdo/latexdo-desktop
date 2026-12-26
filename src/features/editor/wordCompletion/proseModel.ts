// Learns from the project which words follow which, and predicts the next ones.
// No AI: it counts how the last few words went on before, longest match first,
// and mixes that with how common a word is. A paragraph is read once and kept,
// so a keystroke only costs reading the paragraph being typed.

import { commonPhrases, commonWords } from "./academicEnglish";
import { nonProseArgument, type DictionaryWord } from "./wordCompletion";

/** Stands for a reference, a formula or a number. */
const thing = "#";
/** Ends a sentence: nothing is learned across it. */
const stop = ".";
const thingId = 0;
const stopId = 1;

const maxContextWords = 5;
/** Grey text shorter than this is not worth a look. */
const minGreyLetters = 3;
/** Doubt about what followed one, two… words: a longer match says more. */
const doubt = [4, 3, 3, 2, 1.5];
/** Words back that count as just used; writers repeat themselves. */
const recentWords = 150;
const recentShare = 0.6;
const projectWeights = [1, 1, 1, 1, 1];
/** Uses in the project that a set phrase is worth, after one, two… of its words. */
const phraseWeights = [0.35, 1, 4, 8, 8];

const referenceCommand =
  /~?\\(?:[a-zA-Z]*ref|cite(?:t|alt|author|year)|textcite)\*?(?:\[[^\]]*\])*\{[^}]*\}/g;
const citation = /~?\\[a-zA-Z]*cite[a-zA-Z]*\*?(?:\[[^\]]*\])*\{[^}]*\}/g;
const environment = /\\(?:begin|end)\{[^}]*\}(?:\[[^\]]*\])*/g;
const title =
  /\\(?:part|chapter|(?:sub)*section|(?:sub)?paragraph|title)\*?(?:\[[^\]]*\])?\{([^{}]*)\}/g;
const heading =
  /\\(?:part|chapter|(?:sub)*section|(?:sub)?paragraph|title|caption|item|footnote)\*?/g;
/** Marks a word of a title, whose capital says nothing about its spelling. */
const inTitle = "\u0001";
const math = /\$\$[^$]*\$\$|\$[^$]*\$|\\\((?:(?!\\\)).)*\\\)|\\\[(?:(?!\\\])[^])*\\\]/g;
const token =
  /\u0001?\p{L}[\p{L}\p{M}]*(?:[-'’]\p{L}[\p{L}\p{M}]*)*|[.!?;:]|[,#]|\d[\d.,]*/gu;

/** The words of LaTeX source, with commas, sentence ends and "#" for things. */
export function proseTokens(source: string): string[] {
  return markedTokens(source).map((found) => found.replace(inTitle, ""));
}

function markedTokens(source: string): string[] {
  const text = source
    .replace(/(^|[^\\])%.*$/gm, "$1")
    .replace(/\n[ \t]*\n/g, ` ${stop} `)
    .replace(math, ` ${thing} `)
    .replace(referenceCommand, ` ${thing} `)
    .replace(citation, " ")
    .replace(environment, ` ${stop} `)
    .replace(
      title,
      (_all, words: string) =>
        ` ${stop} ${words.replace(/(^|[\s(])(?=\p{L})/gu, `$1${inTitle}`)} ${stop} `,
    )
    .replace(heading, ` ${stop} `)
    .replace(nonProseArgument, " ")
    .replace(/\\[a-zA-Z@]+\*?/g, " ")
    // "et al." and "e.g." do not end a sentence.
    .replace(/\b(et al|e\.g|i\.e|cf|vs|Figs?|Eqs?|Sec|Tab)\./g, "$1");
  const tokens: string[] = [];
  for (const [found] of text.matchAll(token)) {
    if (/[.!?;:]/.test(found[0])) tokens.push(stop);
    else if (/\d/.test(found[0])) tokens.push(thing);
    else tokens.push(found);
  }
  return tokens;
}

interface Passage {
  ids: Int32Array;
  words: string[];
  /** Words whose capital comes from their place: a title or a sentence start. */
  capitalByPlace: Uint8Array;
}

export interface Completions {
  words: Prediction[];
  /** What was typed is most likely a whole word already. */
  finished: boolean;
  /** The word is most likely at most one letter from its end. */
  nearlyFinished: boolean;
}

export interface Prediction {
  word: string;
  /** From 0 to 1. */
  probability: number;
  source: "document" | "dictionary";
}

export class ProseModel {
  private readonly ids = new Map<string, number>([
    [thing, thingId],
    [stop, stopId],
  ]);
  private passages = new Map<string, Passage>();
  private readonly phrases: Passage[];
  private readonly commonRank = new Map<string, number>();
  private wordCounts = new Map<
    string,
    { total: number; spellings: Map<string, number>; byPlace?: string }
  >();
  private totalWords = 0;

  constructor(phrases: readonly string[] = commonPhrases) {
    this.phrases = phrases.map((phrase) => this.read(phrase));
    for (const [rank, word] of commonWords.entries()) {
      if (!this.commonRank.has(word)) this.commonRank.set(word, rank);
    }
  }

  /**
   * Takes in the project as it is now. `parts` are whole texts; the open
   * document comes as the text before the cursor and the text after it, so the
   * cursor's own place is not an example of itself.
   */
  update(parts: readonly string[]): void {
    const next = new Map<string, Passage>();
    let repeated = 0;
    for (const part of parts) {
      for (const paragraph of part.split(/\n[ \t]*\n/)) {
        if (!paragraph) continue;
        // The same paragraph twice still counts twice.
        const key = next.has(paragraph) ? `${paragraph}\n\n${++repeated}` : paragraph;
        const known = this.passages.get(key);
        if (known) {
          this.passages.delete(key);
          next.set(key, known);
        } else {
          const passage = this.read(paragraph);
          this.count(passage, 1);
          next.set(key, passage);
        }
      }
    }
    for (const gone of this.passages.values()) this.count(gone, -1);
    this.passages = next;
  }

  /** The words that finish `typed` after these words, most likely first. */
  complete(
    before: readonly string[],
    typed: string,
    dictionary: readonly DictionaryWord[] = [],
    { limit = 40, english = true }: { limit?: number; english?: boolean } = {},
  ): Completions {
    const prefix = typed.toLowerCase();
    const following = this.following(before, prefix);
    const found = new Map<string, Prediction>();
    const known = this.totalWords / (this.totalWords + 300);
    const add = (key: string, tier: number, own?: string) => {
      if (found.has(key)) return;
      const entry = this.wordCounts.get(key);
      const rank = this.commonRank.get(key);
      const common =
        rank !== undefined ? 0.1 / (rank + 12) : 2e-5 / 3 ** Math.min(tier, 9);
      const often = entry ? entry.total / this.totalWords : 0;
      found.set(key, {
        word: (entry && spellingOf(entry.spellings)) ?? own ?? this.unsure(key),
        probability: known * often + (1 - known) * common + common * 0.02,
        source: entry ? "document" : "dictionary",
      });
    };
    // Dictionary first: it knows how words are spelled away from a sentence start.
    for (let i = firstWith(dictionary, prefix); i < dictionary.length; i += 1) {
      const entry = dictionary[i];
      if (!entry.key.startsWith(prefix)) break;
      if (english || this.wordCounts.has(entry.key))
        add(entry.key, entry.tier, entry.word);
    }
    for (const key of following.words.keys()) {
      if (key.length > 1 && key !== stop) add(key, 9);
    }
    for (const key of this.wordCounts.keys()) if (key.startsWith(prefix)) add(key, 9);
    if (english) {
      for (const key of this.commonRank.keys()) if (key.startsWith(prefix)) add(key, 9);
    }

    let sum = 0;
    for (const entry of found.values()) sum += entry.probability;
    const recent = new Map<string, number>();
    let recentTotal = 0;
    for (const word of before.slice(-recentWords)) {
      const key = word.toLowerCase();
      if (!found.has(key)) continue;
      recent.set(key, (recent.get(key) ?? 0) + 1);
      recentTotal += 1;
    }
    const recency = recentTotal ? recentShare * (recentTotal / (recentTotal + 1)) : 0;
    for (const [key, entry] of found) {
      const general =
        (1 - recency) * (entry.probability / (sum || 1)) +
        recency * ((recent.get(key) ?? 0) / (recentTotal || 1));
      entry.probability =
        following.weight * (following.words.get(key) ?? 0) +
        (1 - following.weight) * general;
    }
    const whole = found.get(prefix)?.probability ?? 0;
    found.delete(prefix);
    let short = whole;
    for (const [key, { probability }] of found) {
      if (key.length <= prefix.length + 1) short += probability;
    }
    const words = [...found.values()]
      .sort(
        (a, b) =>
          b.probability - a.probability ||
          a.word.length - b.word.length ||
          (a.word < b.word ? -1 : 1),
      )
      .slice(0, limit);
    return {
      words,
      finished: whole > (words[0]?.probability ?? 0),
      nearlyFinished: short > 0.5,
    };
  }

  /**
   * Words one slip away from `typed`: a letter missing, extra, wrong or swapped
   * with the next. The first letter is trusted.
   */
  corrections(
    typed: string,
    dictionary: readonly DictionaryWord[] = [],
    limit = 3,
  ): Prediction[] {
    const key = typed.toLowerCase();
    const found = new Map<string, Prediction>();
    const add = (word: string, lower: string, tier: number) => {
      if (lower[0] !== key[0] || found.has(lower) || !oneSlipAway(key, lower)) return;
      const entry = this.wordCounts.get(lower);
      const rank = this.commonRank.get(lower);
      found.set(lower, {
        word: (entry && spellingOf(entry.spellings)) ?? word,
        // Finishing the whole word beats being the start of a longer one.
        probability:
          (entry?.total ?? 0) * 0.01 +
          (rank === undefined ? 1e-4 / 3 ** tier : 0.1 / (rank + 12)) -
          lower.length * 0.02,
        source: entry ? "document" : "dictionary",
      });
    };
    // Once is not enough: the slip itself may be in the text already.
    for (const [lower, entry] of this.wordCounts)
      if (entry.total > 1) add(lower, lower, 9);
    for (let i = firstWith(dictionary, key[0]); i < dictionary.length; i += 1) {
      if (dictionary[i].key[0] !== key[0]) break;
      add(dictionary[i].word, dictionary[i].key, dictionary[i].tier);
    }
    return [...found.values()]
      .sort((a, b) => b.probability - a.probability)
      .slice(0, limit);
  }

  /**
   * The words that very likely come next, as text to insert: the rest of the
   * typed word if there is one, then as many words as stay likely. Null when
   * the text could go on in too many ways.
   */
  continuation(
    before: readonly string[],
    typed: string,
    { minimum = 0.45, maxWords = 8 }: { minimum?: number; maxWords?: number } = {},
  ): string | null {
    const context = [...before];
    let text = "";
    let part = typed;
    let probability = 1;
    for (let count = 0; count < maxWords; count += 1) {
      const next = this.following(context, part.toLowerCase());
      let best = "";
      let score = 0;
      for (const [word, share] of next.words) {
        if (share > score && word !== part.toLowerCase()) [best, score] = [word, share];
      }
      probability *= score * next.weight;
      if (!best || best === thing || best === stop || probability < minimum) break;
      const word = next.spellings.get(best) ?? best;
      if (best === ",") text += ",";
      else if (part) text += word.slice(part.length);
      else text += `${text || context.length ? " " : ""}${word}`;
      context.push(best);
      part = "";
    }
    text = text.replace(/,$/, "");
    return text.trim().length >= minGreyLetters ? text : null;
  }

  /** The spelling of a word only seen where every word has a capital. */
  private unsure(key: string): string {
    return this.commonRank.has(key) ? key : (this.wordCounts.get(key)?.byPlace ?? key);
  }

  /** How the text went on after these words before, and how much to trust it. */
  private following(before: readonly string[], prefix: string) {
    const context: number[] = [];
    for (
      let i = before.length - 1;
      i >= 0 && context.length < maxContextWords;
      i -= 1
    ) {
      const id = this.ids.get(before[i].toLowerCase());
      if (id === undefined) break;
      context.push(id);
      if (id === stopId) break;
    }
    const levels = context.map(() => new Map<string, number>());
    const spellings = new Map<string, Map<string, number>>();
    const fits = new Map<number, boolean>();
    if (context.length) {
      const last = context[0];
      const scan = ({ ids, words, capitalByPlace }: Passage, weights: number[]) => {
        for (let i = 0; i < ids.length - 1; i += 1) {
          if (ids[i] !== last) continue;
          const word = words[i + 1];
          const id = ids[i + 1];
          let fit = fits.get(id);
          if (fit === undefined) {
            const key = word.toLowerCase();
            fit = key.startsWith(prefix);
            fits.set(id, fit);
          }
          if (!fit) continue;
          let length = 1;
          while (length < context.length && ids[i - length] === context[length])
            length += 1;
          const key = word.toLowerCase();
          for (let level = 0; level < length; level += 1) {
            levels[level].set(key, (levels[level].get(key) ?? 0) + weights[level]);
          }
          let forms = spellings.get(key);
          if (!forms) spellings.set(key, (forms = new Map()));
          if (!capitalByPlace[i + 1])
            forms.set(word, (forms.get(word) ?? 0) + weights[0]);
        }
      };
      for (const passage of this.passages.values()) scan(passage, projectWeights);
      for (const passage of this.phrases) scan(passage, phraseWeights);
    }
    // Witten–Bell: a longer match counts for more the more often it was seen
    // and the fewer ways it went on.
    let words = new Map<string, number>();
    let weight = 0;
    for (const [level, counts] of levels.entries()) {
      let total = 0;
      for (const count of counts.values()) total += count;
      if (!total) break;
      const trust = total / (total + counts.size * doubt[level]);
      const mixed = new Map<string, number>();
      const mass = trust + (1 - trust) * weight;
      for (const [word, share] of words) {
        mixed.set(word, ((1 - trust) * weight * share) / mass);
      }
      for (const [word, count] of counts) {
        mixed.set(word, (mixed.get(word) ?? 0) + (trust * (count / total)) / mass);
      }
      words = mixed;
      weight = mass;
    }
    return {
      words,
      weight,
      spellings: new Map(
        [...spellings].map(([key, forms]) => [
          key,
          spellingOf(forms) ??
            spellingOf(this.wordCounts.get(key)?.spellings ?? forms) ??
            this.unsure(key),
        ]),
      ),
    };
  }

  private read(paragraph: string): Passage {
    const marked = markedTokens(paragraph);
    const words = marked.map((found) => found.replace(inTitle, ""));
    const ids = new Int32Array(words.length);
    const capitalByPlace = new Uint8Array(words.length);
    for (const [index, word] of words.entries()) {
      if (
        (index === 0 || words[index - 1] === stop || marked[index] !== word) &&
        // "LaTeX" and "PDF" are written so everywhere.
        /^\p{Lu}[^\p{Lu}]*$/u.test(word)
      )
        capitalByPlace[index] = 1;
      const key = word.toLowerCase();
      let id = this.ids.get(key);
      if (id === undefined) this.ids.set(key, (id = this.ids.size));
      ids[index] = id;
    }
    return { ids, words, capitalByPlace };
  }

  private count({ words, capitalByPlace }: Passage, by: 1 | -1): void {
    for (const [index, word] of words.entries()) {
      if (word.length < 2) continue;
      this.totalWords += by;
      const key = word.toLowerCase();
      let entry = this.wordCounts.get(key);
      if (!entry)
        this.wordCounts.set(key, (entry = { total: 0, spellings: new Map() }));
      entry.total += by;
      if (capitalByPlace[index]) entry.byPlace = word;
      else this.countSpelling(entry.spellings, word, by);
      if (!entry.total) this.wordCounts.delete(key);
    }
  }

  private countSpelling(
    spellings: Map<string, number>,
    word: string,
    by: 1 | -1,
  ): void {
    const spelled = (spellings.get(word) ?? 0) + by;
    if (spelled) spellings.set(word, spelled);
    else spellings.delete(word);
  }
}

/** Whether one slip turns `typed` into `word` or into the start of it. */
function oneSlipAway(typed: string, word: string): boolean {
  let same = 0;
  while (same < typed.length && typed[same] === word[same]) same += 1;
  const rest = typed.slice(same);
  return (
    // Wrong letter, missing letter, extra letter, two letters swapped.
    word.startsWith(rest.slice(1), same + 1) ||
    word.startsWith(rest, same + 1) ||
    word.startsWith(rest.slice(1), same) ||
    (rest.length > 1 && word.startsWith(rest[1] + rest[0] + rest.slice(2), same))
  );
}

/** "the" over "The" when both occur, otherwise the usual spelling. */
function spellingOf(forms: ReadonlyMap<string, number>): string | undefined {
  let best: string | undefined;
  let most = 0;
  for (const [form, count] of forms) {
    if (form === form.toLowerCase()) return form;
    if (count > most) [best, most] = [form, count];
  }
  return best;
}

/** Index of the first dictionary entry whose key is >= `prefix`. */
function firstWith(dictionary: readonly DictionaryWord[], prefix: string): number {
  let low = 0;
  let high = dictionary.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (dictionary[middle].key < prefix) low = middle + 1;
    else high = middle;
  }
  return low;
}
