/*
 * A very small model of what someone cares about. It learns from what they do
 * with the news and the messages: opened, saved, "not for me". It lives on this
 * computer, in a few kilobytes, and works without an AI.
 *
 * It is a logistic regression on hashed clues, updated one step at a time. The
 * latest examples are kept beside it, so that a new version of LatexDo that
 * reads the clues in another way learns them again instead of starting afresh.
 */
import { saved } from "../wellbeing/saved";

/** Raise it when clues are named or hashed in another way. */
export const learnerVersion = 1;
export const slots = 2048;
const maxExamples = 240;
const maxClues = 28;
const step = 0.35;
const fade = 0.0015;
/** Weights are kept as whole numbers in two bytes each. */
const fine = 4096;

export interface Example {
  clues: string[];
  liked: boolean;
  /** How sure the sign is: saving says more than opening. */
  weight: number;
}

export interface Learned {
  version: number;
  weights: Int16Array;
  /** Signs seen so far, by how sure they were. */
  seen: number;
  examples: Example[];
}

const nothing = (): Learned => ({
  version: learnerVersion,
  weights: new Int16Array(slots),
  seen: 0,
  examples: [],
});

/** FNV-1a: the same clue finds the same place, today and in a year. */
export function slotOf(clue: string): number {
  let hash = 0x811c9dc5;
  for (let at = 0; at < clue.length; at += 1) {
    hash ^= clue.charCodeAt(at);
    hash = Math.imul(hash, 0x01000193);
  }
  return ((hash >>> 0) ^ (hash >>> 15)) & (slots - 1);
}

const share = (clues: readonly string[]) => 1 / Math.sqrt(Math.max(1, clues.length));

function sum(weights: Int16Array, clues: readonly string[]): number {
  let total = 0;
  for (const clue of clues) total += weights[slotOf(clue)]!;
  return (total / fine) * share(clues);
}

const chance = (value: number) => 1 / (1 + Math.exp(-value));
const small = (value: number) => Math.max(-32767, Math.min(32767, Math.round(value)));

/** One step towards an example. Changes `learned` itself. */
function learn(learned: Learned, { clues, liked, weight }: Example): void {
  const { weights } = learned;
  const error = (liked ? 1 : 0) - chance(sum(weights, clues));
  const move = step * weight * error * share(clues) * fine;
  for (const clue of clues) {
    const slot = slotOf(clue);
    // What nobody confirms any more fades: people change.
    weights[slot] = small(weights[slot]! * (1 - fade) + move);
  }
  learned.seen += weight;
}

const pack = (weights: Int16Array) => {
  const bytes = new Uint8Array(weights.buffer, weights.byteOffset, weights.byteLength);
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
};
const unpack = (text: string): Int16Array => {
  const bytes = Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0));
  if (bytes.length !== slots * 2) throw new Error("Another size");
  return new Int16Array(bytes.buffer);
};

function readExamples(stored: unknown): Example[] {
  return Array.isArray(stored)
    ? stored
        .filter(
          (item): item is Example =>
            Array.isArray(item?.clues) &&
            item.clues.every((clue: unknown) => typeof clue === "string") &&
            typeof item.liked === "boolean" &&
            typeof item.weight === "number" &&
            item.weight > 0 &&
            item.weight <= 3,
        )
        .slice(-maxExamples)
    : [];
}

/** Learned before an update, or by a version that is gone: nothing is lost. */
export function readLearned(stored: unknown): Learned {
  const from = stored as {
    version?: unknown;
    weights?: unknown;
    seen?: unknown;
    examples?: unknown;
  } | null;
  const examples = readExamples(from?.examples);
  if (
    from?.version === learnerVersion &&
    typeof from.weights === "string" &&
    typeof from.seen === "number"
  ) {
    try {
      return {
        version: learnerVersion,
        weights: unpack(from.weights),
        seen: from.seen,
        examples,
      };
    } catch {
      /* Damaged: learned again below. */
    }
  }
  const again = { ...nothing(), examples };
  for (const example of examples) learn(again, example);
  return again;
}

/** `saved` writes this with JSON.stringify. */
class Kept implements Learned {
  version = learnerVersion;
  constructor(
    readonly weights: Int16Array,
    public seen: number,
    readonly examples: Example[],
  ) {}
  toJSON() {
    return {
      version: this.version,
      weights: pack(this.weights),
      seen: Math.round(this.seen * 100) / 100,
      examples: this.examples,
    };
  }
}

export const learned = saved<Learned>("latexdo.learned", (stored) => {
  const { weights, seen, examples } = readLearned(stored);
  return new Kept(weights, seen, examples);
});

/** Something someone did, as a sign of what they want. */
export function learnFrom(clues: readonly string[], liked: boolean, weight = 1): void {
  const example = { clues: [...new Set(clues)].slice(0, maxClues), liked, weight };
  if (!example.clues.length) return;
  learned.set((current) => {
    const next = new Kept(Int16Array.from(current.weights), current.seen, [
      ...current.examples.slice(1 - maxExamples),
      example,
    ]);
    learn(next, example);
    return next;
  });
}

/**
 * From -1, not for them, to 1, for them; 0 when nothing is known. Careful at
 * first: a few signs do not decide anything.
 */
export function leaning(clues: readonly string[], from = learned.get()): number {
  if (!clues.length) return 0;
  const sure = from.seen / (from.seen + 6);
  return (chance(sum(from.weights, clues) * 2) * 2 - 1) * sure;
}

/** What was foreseen and what happened, latest last. */
export interface Guess {
  foreseen: boolean;
  liked: boolean;
}
const maxGuesses = 100;
/** Fewer say nothing. */
const enoughGuesses = 20;

export const guesses = saved<readonly Guess[]>("latexdo.learnedGuesses.v1", (stored) =>
  Array.isArray(stored)
    ? stored
        .filter(
          (item): item is Guess =>
            typeof item?.foreseen === "boolean" && typeof item.liked === "boolean",
        )
        .slice(-maxGuesses)
    : [],
);

/** Call it before learning from the same sign, or the answer is known already. */
export function checkGuess(clues: readonly string[], liked: boolean): void {
  const foreseen = leaning(clues) >= 0;
  guesses.set((current) => [...current, { foreseen, liked }].slice(-maxGuesses));
}

/**
 * How often it was right, and how often showing everything would have been.
 * Null while there is too little to tell.
 */
export function howRight(
  from: readonly Guess[],
): { of: number; right: number; without: number } | null {
  if (from.length < enoughGuesses) return null;
  return {
    of: from.length,
    right: from.filter(({ foreseen, liked }) => foreseen === liked).length,
    without: from.filter(({ liked }) => liked).length,
  };
}

/** The words that say most, to show what was learned. */
export function leaningWords(
  from: Learned,
  most = 6,
): { more: string[]; less: string[] } {
  const count = new Map<string, number>();
  for (const { clues } of from.examples)
    for (const clue of clues)
      if (clue.startsWith("i:") || clue.startsWith("w:"))
        count.set(clue, (count.get(clue) ?? 0) + 1);
  const ranked = [...count]
    // Seen once is chance.
    .filter(([, times]) => times > 1)
    .map(([clue]) => ({
      word: clue.slice(2),
      // A subject says more to people than a word of a title.
      weight: (from.weights[slotOf(clue)]! / fine) * (clue.startsWith("i:") ? 1.5 : 1),
    }))
    .sort((left, right) => right.weight - left.weight);
  const pick = (list: typeof ranked) => {
    const words: string[] = [];
    for (const { word } of list) {
      if (words.length === most) break;
      if (!words.some((other) => other.includes(word) || word.includes(other)))
        words.push(word);
    }
    return words;
  };
  return {
    more: pick(ranked.filter(({ weight }) => weight > 0.12)),
    less: pick(ranked.filter(({ weight }) => weight < -0.12).reverse()),
  };
}

/** Where messages come from that no longer pop up. */
export const quietSources = (from: Learned, below: number): string[] => [
  ...new Set(
    from.examples
      .filter(
        ({ clues }) => clues[0]?.startsWith("s:") && leaning(clues, from) <= below,
      )
      .map(({ clues }) => clues[0]!.slice(2)),
  ),
];

/** Takes one thing back: all that was learned with it, and only that. */
export function unlearn(word: string): void {
  const gone = (clue: string) =>
    [`i:${word}`, `w:${word}`, `s:${word}`].includes(clue) ||
    clue.startsWith(`s:${word}/`);
  learned.set((current) => {
    const weights = Int16Array.from(current.weights);
    for (const { clues } of current.examples)
      for (const clue of clues) if (gone(clue)) weights[slotOf(clue)] = 0;
    return new Kept(
      weights,
      current.seen,
      current.examples
        .map((example) => ({
          ...example,
          clues: example.clues.filter((clue) => !gone(clue)),
        }))
        .filter(({ clues }) => clues.length),
    );
  });
}

export const learnedSize = (from: Learned) => JSON.stringify(from).length;

export const forgetLearned = () => {
  const { weights, seen, examples } = nothing();
  learned.set(new Kept(weights, seen, examples));
  guesses.set([]);
};
