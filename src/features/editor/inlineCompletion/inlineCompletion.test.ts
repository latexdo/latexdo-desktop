import { describe, expect, it, vi } from "vitest";
import {
  buildInlineCompletionMessages,
  cleanInlineCompletion,
  cursorMarker,
  inlineCompletionContext,
  shouldOfferInlineCompletion,
  withoutInventedKeys,
} from "./inlineCompletion";
import { InlineCompletionCache } from "./inlineCompletionCache";
import { registerInlineCompletionKeys } from "./registerInlineCompletion";

const prose = "Our experiments on three benchmarks show that the proposed method ";

function at(text: string, marker = "|") {
  const offset = text.indexOf(marker);
  return inlineCompletionContext(text.replace(marker, ""), offset);
}

describe("shouldOfferInlineCompletion", () => {
  it("offers ghost text at the end of a line and before closing characters", () => {
    expect(shouldOfferInlineCompletion(at(`${prose}|`), false)).toBe(true);
    expect(shouldOfferInlineCompletion(at(`See \\emph{${prose}|}.`), false)).toBe(true);
    expect(shouldOfferInlineCompletion(at(`${prose}|\n\nNext paragraph.`), false)).toBe(
      true,
    );
  });

  it("offers ghost text in math and on a new line, like Copilot", () => {
    expect(
      shouldOfferInlineCompletion(at("We minimise the loss $\\mathcal{L} = |$"), false),
    ).toBe(true);
    expect(
      shouldOfferInlineCompletion(
        at("\\begin{itemize}\n  \\item First point\n  |"),
        false,
      ),
    ).toBe(true);
  });

  it.each([
    ["words after the cursor", `${prose}|works well.`],
    ["a comment", `% ${prose}|`],
    ["a command name", `${prose}\\emph|`],
    ["a citation key", `As shown before \\cite{smi|`],
    ["a label", `\\label{sec:res|`],
    ["almost nothing written", "We |"],
  ])("stays quiet for %s", (_case, text) => {
    expect(shouldOfferInlineCompletion(at(text), false)).toBe(false);
  });

  it("answers Alt+\\ in more places, but never over written text", () => {
    expect(shouldOfferInlineCompletion(at(`% ${prose}|`), true)).toBe(true);
    expect(shouldOfferInlineCompletion(at("We |"), true)).toBe(true);
    expect(shouldOfferInlineCompletion(at(`${prose}|works well.`), true)).toBe(false);
  });
});

describe("buildInlineCompletionMessages", () => {
  it("sends the text on both sides of the cursor", () => {
    const messages = buildInlineCompletionMessages(
      at(`${prose}|\n\nThe next paragraph.`),
      "main.tex",
    );
    expect(messages[1].content).toContain("main.tex");
    expect(messages[1].content).toContain(
      `method ${cursorMarker}\n\nThe next paragraph.`,
    );
  });
});

describe("cleanInlineCompletion", () => {
  const context = at(`${prose}|`);

  it("keeps a partial sentence, as Copilot does", () => {
    expect(cleanInlineCompletion("outperforms every baseline", context)).toBe(
      "outperforms every baseline",
    );
  });

  it("ends prose with its sentence", () => {
    expect(
      cleanInlineCompletion(
        "outperforms every baseline. We also study its cost.",
        context,
      ),
    ).toBe("outperforms every baseline.");
    expect(cleanInlineCompletion("beats every\nbaseline. We also", context)).toBe(
      "beats every\nbaseline.",
    );
    expect(cleanInlineCompletion("works, e.g. on CIFAR. Then more.", context)).toBe(
      "works, e.g. on CIFAR.",
    );
  });

  it("removes fences, labels and text the model echoed", () => {
    expect(
      cleanInlineCompletion("```latex\nCompletion: outperforms them\n```", context),
    ).toBe("outperforms them");
    expect(
      cleanInlineCompletion("show that the proposed method outperforms them", context),
    ).toBe("outperforms them");
  });

  it("keeps a few lines of structure and stops at the paragraph end", () => {
    const list = at("\\begin{itemize}\n  \\item Fast inference\n  |");
    expect(
      cleanInlineCompletion(
        "\\item Small memory footprint\n\\end{itemize}\n\nA new paragraph.",
        list,
      ),
    ).toBe("\\item Small memory footprint\n\\end{itemize}");
  });

  it("does not repeat the closing characters after the cursor", () => {
    const inside = at(`See \\emph{${prose}|}.`);
    expect(cleanInlineCompletion("outperforms them}.", inside)).toBe(
      "outperforms them",
    );
    expect(cleanInlineCompletion("first line\nsecond line", inside)).toBe("first line");
  });

  it("drops a space the author already typed and empty replies", () => {
    expect(cleanInlineCompletion("  works", context)).toBe("works");
    expect(cleanInlineCompletion("  \n ", context)).toBeNull();
  });
});

describe("cleanInlineCompletion, what small models get wrong", () => {
  it("drops a first word that repeats the last one", () => {
    const after = at("Previous work has shown that|");
    expect(cleanInlineCompletion(" that coffee delays sleep.", after)).toBe(
      " coffee delays sleep.",
    );
    expect(cleanInlineCompletion("the end.", at("Close to the |"))).toBe("end.");
    // The rest of a word may look the same.
    expect(cleanInlineCompletion("can can.", at("The can|"))).toBe("can can.");
  });

  it("ends where the environment ends", () => {
    const text = "x + 1\n\\end{equation}\nwhere $x$ is the amount, $c$";
    expect(cleanInlineCompletion(text, at("\\begin{equation}\n  y = |"))).toBe(
      "x + 1\n\\end{equation}",
    );
    const whole = "\\begin{center}\nHi\n\\end{center}";
    expect(cleanInlineCompletion(whole, at("Some text here:\n|"))).toBe(whole);
  });

  it("does not offer a sentence that is in the text already", () => {
    const text =
      "We ask how the hour of the last coffee changes sleep.\n\nIn this paper, we |";
    expect(
      cleanInlineCompletion(
        "ask how the hour of the last coffee changes sleep.",
        at(text),
      ),
    ).toBeNull();
    expect(cleanInlineCompletion("ask how the hour matters.", at(text))).toBe(
      "ask how the hour matters.",
    );
  });
});

describe("InlineCompletionCache", () => {
  it("keeps the rest of a suggestion while the author types it", () => {
    const cache = new InlineCompletionCache();
    cache.set("the method ", "", "outperforms them.");
    expect(cache.get("the method ", "")).toBe("outperforms them.");
    expect(cache.get("the method out", "")).toBe("performs them.");
    expect(cache.get("the method outx", "")).toBeNull();
    expect(cache.get("the method outperforms them.", "")).toBeNull();
  });

  it("brings the suggestion back after deleting letters", () => {
    const cache = new InlineCompletionCache();
    cache.set("the method out", "", "performs them.");
    expect(cache.get("the method o", "")).toBe("utperforms them.");
  });

  it("forgets entries for other text after the cursor and old entries", () => {
    const cache = new InlineCompletionCache(2);
    cache.set("a", "", "1");
    cache.set("b", "", "2");
    cache.set("c", "", "3");
    expect(cache.get("a", "")).toBeNull();
    expect(cache.get("b", "}")).toBeNull();
  });
});

describe("inlineCompletionContext", () => {
  it("only grows while someone types, so suggestions and models keep up", () => {
    const text = "word ".repeat(2_000);
    const cache = new InlineCompletionCache();
    let kept = 0;
    for (let offset = 6_100; offset < 6_200; offset += 1) {
      const before = inlineCompletionContext(text, offset);
      const after = inlineCompletionContext(text, offset + 1);
      expect(before.prefix.length).toBeGreaterThanOrEqual(3_000);
      expect(before.prefix.length).toBeLessThan(4_500);
      cache.set(before.prefix, "", text.slice(offset, offset + 20));
      if (cache.get(after.prefix, "")) kept += 1;
    }
    expect(kept).toBe(100);
  });
});

describe("withoutInventedKeys", () => {
  it("stops before a citation or label the document does not have", () => {
    const source = "Huffman said \\cite{smith2020, lee} \\label{fig:one}";
    expect(withoutInventedKeys("as shown by~\\cite{gpt3} and", source)).toBe(
      "as shown by",
    );
    expect(withoutInventedKeys("see \\cite[p.~2]{smith2020, no} x", source)).toBe(
      "see",
    );
    for (const fine of ["as \\citet{smith2020} says", "in Fig.~\\ref{fig:one}."])
      expect(withoutInventedKeys(fine, source)).toBe(fine);
    expect(withoutInventedKeys("\\cite{gpt3}", source)).toBeNull();
    expect(withoutInventedKeys("codes \\cite{Huffman}", source)).toBe("codes");
  });
});

describe("registerInlineCompletionKeys", () => {
  it("registers the accept-word and trigger keys", () => {
    const actions: Array<{ id: string; keybindings: number[]; run: () => void }> = [];
    const editor = {
      addAction: vi.fn((action: (typeof actions)[number]) => {
        actions.push(action);
        return { dispose: vi.fn() };
      }),
      trigger: vi.fn(),
    };
    const monaco = {
      KeyMod: { CtrlCmd: 2048, Alt: 512 },
      KeyCode: { RightArrow: 17, Backslash: 93 },
    };
    const disposables = registerInlineCompletionKeys(editor as never, monaco as never);
    expect(disposables).toHaveLength(2);
    expect(actions.map((action) => action.keybindings[0])).toEqual([
      2048 | 17,
      512 | 93,
    ]);
    actions[0].run();
    actions[1].run();
    expect(editor.trigger).toHaveBeenNthCalledWith(
      1,
      "keyboard",
      "editor.action.inlineSuggest.acceptNextWord",
      {},
    );
    expect(editor.trigger).toHaveBeenNthCalledWith(
      2,
      "keyboard",
      "editor.action.inlineSuggest.trigger",
      {},
    );
  });
});
