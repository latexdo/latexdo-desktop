import { describe, expect, it } from "vitest";
import { ProseModel, proseTokens } from "./proseModel";
import { sortDictionary } from "./wordCompletion";

const dictionary = sortDictionary(
  (
    [
      ["the", 0],
      ["that", 0],
      ["this", 0],
      ["theory", 1],
      ["thermal", 2],
      ["result", 0],
      ["results", 0],
      ["resilient", 3],
      ["receive", 1],
      ["received", 1],
    ] as const
  ).map(([word, tier]) => ({ word, key: word, tier })),
);

function learned(...parts: string[]) {
  const model = new ProseModel();
  model.update(parts);
  return model;
}
const words = (model: ProseModel, before: string, typed: string) =>
  model.complete(proseTokens(before), typed, dictionary).words.map(({ word }) => word);

describe("proseTokens", () => {
  it("reads words and leaves out commands, keys, formulas and comments", () => {
    expect(
      proseTokens(
        String.raw`\section{Robust results} Models \cite{smith} \label{sec:a} of $x_{i}$, see~\ref{f} % note
\begin{figure}[h] \textbf{state-of-the-art}. In 2024 et al. réseau`,
      ),
    ).toEqual(
      ". Robust results . Models of # , see # . state-of-the-art . In # et al réseau".split(
        " ",
      ),
    );
  });
});

describe("ProseModel words", () => {
  it("chooses the word that fits the words before it", () => {
    const model = learned(
      "The neural network is deep. A neural network learns. The nested loop runs. The nested loop ends. The nested loop stops.",
    );
    expect(words(model, "a neural", "ne")[0]).toBe("network");
    expect(words(model, "the", "ne")[0]).toBe("nested");
  });

  it("knows everyday phrases before anything is written", () => {
    expect(words(new ProseModel(), "on the other", "ha")[0]).toBe("hand");
    expect(words(new ProseModel(), "", "th").slice(0, 2)).toEqual(["the", "that"]);
  });

  it("forgets text that was deleted and counts repeated paragraphs", () => {
    const model = learned("quokka quokka\n\nquokka quokka", "zebra");
    expect(words(model, "", "qu")[0]).toBe("quokka");
    model.update(["zebra"]);
    expect(words(model, "", "qu")).not.toContain("quokka");
    expect(words(model, "", "ze")).toEqual(["zebra"]);
  });

  it("keeps names as written and sentence starts ordinary", () => {
    const model = learned("Models use Monaco. The models use Monaco.");
    expect(words(model, "use", "mo")[0]).toBe("Monaco");
    expect(words(model, "the", "mode")[0]).toBe("models");
  });

  it("does not take the capital of a sentence start or a title for a name", () => {
    const model = learned(
      "Large models work.\n\n\\section{Quick Large Tests}\n\nWe use Overleaf here.",
    );
    expect(words(model, "the", "lar")[0]).toBe("large");
    expect(words(model, "the", "over")[0]).toBe("Overleaf");
    // Only ever seen in front, and in no word list: it may be a name.
    expect(words(learned("Zotero works."), "in", "zot")[0]).toBe("Zotero");
  });

  it("leaves English words out of text in another language", () => {
    const model = learned("la montagne");
    const list = (english: boolean) =>
      model
        .complete(["dans", "la"], "mo", dictionary, { english })
        .words.map(({ word }) => word);
    expect(list(false)).toEqual(["montagne"]);
    expect(list(true)).toContain("model");
  });

  it("knows when at most a letter is missing", () => {
    const model = new ProseModel();
    expect(model.complete(["one", "of"], "th", dictionary).nearlyFinished).toBe(true);
    expect(model.complete(["one", "of"], "resi", dictionary).nearlyFinished).toBe(
      false,
    );
  });

  it("knows when a word is finished", () => {
    const model = learned("a result of the test and a result of the study");
    expect(model.complete(["a"], "result", dictionary).finished).toBe(true);
    expect(model.complete(["a"], "resu", dictionary).finished).toBe(false);
  });
});

describe("ProseModel corrections", () => {
  const model = learned("the resonator and the resonator");
  const correct = (typed: string) =>
    model.corrections(typed, dictionary).map(({ word }) => word);
  it.each([
    ["recieve", "receive"], // swapped
    ["receve", "receive"], // missing
    ["receeive", "receive"], // extra
    ["recaive", "receive"], // wrong
    ["reosnat", "resonator"], // the start of a project word
  ])("%s → %s", (typed, word) => expect(correct(typed)[0]).toBe(word));
  it("leaves words that are further off alone", () => {
    expect(correct("rceeveid")).toEqual([]);
    expect(correct("abcdefg")).toEqual([]);
  });
});

describe("ProseModel continuation", () => {
  const next = (model: ProseModel, before: string, typed = "") =>
    model.continuation(proseTokens(before), typed);

  it("finishes a phrase the project uses", () => {
    const sentence = "We train the masked language model on English text. ";
    const model = learned(sentence.repeat(4));
    expect(next(model, "the masked")).toMatch(/^ language model on English text/);
    expect(next(model, "the masked", "lang")).toMatch(/^uage model/);
  });

  it("finishes set phrases, and is quiet when anything could follow", () => {
    expect(next(new ProseModel(), "To the best of our")).toBe(" knowledge");
    expect(next(new ProseModel(), "purple")).toBeNull();
    expect(next(new ProseModel(), "")).toBeNull();
    // One or two letters in grey are not worth a look.
    expect(next(new ProseModel(), "To the best of our", "knowled")).toBeNull();
  });
});

describe("speed", () => {
  it("answers a keystroke in a book-length project within a few milliseconds", () => {
    const vocabulary = Array.from({ length: 6_000 }, (_, i) => `w${i.toString(36)}x`);
    let seed = 1;
    const random = () => (seed = (seed * 16_807) % 2_147_483_647) / 2_147_483_647;
    const paragraph = () =>
      Array.from({ length: 100 }, () =>
        random() < 0.3 ? "the" : vocabulary[Math.floor(random() ** 3 * 6_000)],
      ).join(" ");
    const book = Array.from({ length: 2_000 }, paragraph).join("\n\n");
    const model = learned(book);
    const times: number[] = [];
    for (let i = 0; i < 30; i += 1) {
      const start = performance.now();
      const typed = `${book}\n\nthe model ${"a".repeat(i)}`;
      model.update([typed]);
      model.complete(["of", "the"], "w1", dictionary);
      model.continuation(["of", "the"], "");
      times.push(performance.now() - start);
    }
    times.sort((a, b) => a - b);
    // 200,000 words. Typically about 10 ms; the limit allows for a busy machine.
    expect(times[15]).toBeLessThan(100);
    if (process.env.SHOW_TIMES)
      process.stderr.write(`median ${times[15]} max ${times[29]}\n`);
  });
});
