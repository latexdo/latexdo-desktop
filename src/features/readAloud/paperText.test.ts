import { describe, expect, it } from "vitest";
import {
  defaultPaperTextOptions,
  isEquationLine,
  paperSentences,
  rotateRect,
  splitSentences,
  toSpokenText,
  type PaperPage,
  type PaperTextItem,
} from "./paperText";

/** One text item per line, laid out top to bottom like a typeset page. */
function page(
  pageNumber: number,
  lines: Array<string | { text: string; size?: number; gap?: number }>,
): PaperPage {
  let y = 760;
  const items: PaperTextItem[] = [];
  for (const line of lines) {
    const {
      text,
      size = 10,
      gap = 0,
    } = typeof line === "string" ? { text: line } : line;
    y -= 12 + gap;
    items.push({
      str: text,
      transform: [size, 0, 0, size, 72, y],
      width: text.length * size * 0.5,
      height: size,
      hasEOL: true,
    });
  }
  return { pageNumber, viewBox: [0, 0, 612, 792], items };
}

const spoken = (pages: PaperPage[], options = defaultPaperTextOptions) =>
  paperSentences(pages, options).map((sentence) => sentence.spoken);

describe("paperSentences", () => {
  it("joins hyphenated line breaks and reads sentence by sentence", () => {
    const result = spoken([
      page(1, [
        "We study the exam-",
        "ple problem in detail. It is hard, but",
        "tractable.",
      ]),
    ]);
    expect(result).toEqual([
      "We study the example problem in detail.",
      "It is hard, but tractable.",
    ]);
  });

  it("keeps abbreviations inside one sentence and says them in full", () => {
    const result = spoken([
      page(1, [
        "As shown in Fig. 2 and by Smith et al. (2020), models e.g. transformers",
        "work well.",
      ]),
    ]);
    expect(result).toEqual([
      "As shown in Figure 2 and by Smith et al (2020), models for example, transformers work well.",
    ]);
  });

  it("reads headings on their own and marks new paragraphs", () => {
    const sentences = paperSentences([
      page(1, [
        { text: "1 Introduction", size: 12 },
        "Deep models are popular. They are big.",
        { text: "A new paragraph starts here.", gap: 10 },
      ]),
    ]);
    expect(sentences.map((s) => [s.kind, s.paragraphStart, s.spoken])).toEqual([
      ["heading", true, "Section 1. Introduction."],
      ["text", true, "Deep models are popular."],
      ["text", false, "They are big."],
      ["text", true, "A new paragraph starts here."],
    ]);
  });

  it("drops page numbers, equations, and everything after the references", () => {
    const result = spoken([
      page(1, ["7", "The loss is", "L = − Σ log p(y|x) (1)", "minimised by SGD.", "8"]),
      page(2, [{ text: "References", size: 12 }, "[1] A. Author. A paper. 2020."]),
    ]);
    expect(result).toEqual(["The loss is equation 1, minimised by SGD."]);
  });

  it("keeps equations and references when asked to", () => {
    const result = spoken(
      [
        page(1, [
          "x = y + 1",
          { text: "References", size: 12 },
          "A. Author wrote a paper.",
        ]),
      ],
      { ...defaultPaperTextOptions, skipEquations: false, skipReferences: false },
    );
    expect(result).toContain("References.");
    expect(result).toContain("A. Author wrote a paper.");
  });

  it("records where each sentence is on the page", () => {
    const [sentence] = paperSentences([page(1, ["One short sentence."])]);
    expect(sentence.page).toBe(1);
    expect(sentence.rects).toHaveLength(1);
    const [rect] = sentence.rects;
    expect(rect.x).toBeCloseTo(72 / 612, 2);
    expect(rect.y).toBeGreaterThan(0);
    expect(rect.y + rect.height).toBeLessThan(0.1);
    expect(rect.width).toBeGreaterThan(0.1);
  });

  it("continues a sentence across a page break", () => {
    const result = spoken([
      page(1, ["This sentence starts here and"]),
      page(2, ["ends on the next page."]),
    ]);
    expect(result).toEqual(["This sentence starts here and ends on the next page."]);
  });
});

describe("toSpokenText", () => {
  it("removes numeric and author-year citations", () => {
    expect(
      toSpokenText(
        "Transformers [3, 7–9] beat RNNs (Vaswani et al., 2017; Doe, 2019a).",
        defaultPaperTextOptions,
      ),
    ).toBe("Transformers beat RNNs.");
  });

  it("keeps citations when asked to", () => {
    expect(
      toSpokenText("See [3].", { ...defaultPaperTextOptions, skipCitations: false }),
    ).toBe("See [3].");
  });

  it("speaks symbols and drops links", () => {
    expect(
      toSpokenText(
        "Accuracy ≈ 90% ± 2 at https://example.com/x.",
        defaultPaperTextOptions,
      ),
    ).toBe(
      "Accuracy approximately 90% plus or minus 2 at the link given in the paper.",
    );
  });

  it("returns nothing for text without words", () => {
    expect(toSpokenText("— · —", defaultPaperTextOptions)).toBe("");
  });
});

/** A typeset page: each line has a place, a size, a font, and raised pieces. */
type Piece = string | { up?: string; down?: string; font?: string; text?: string };
interface Typeset {
  pieces: Piece[] | string;
  x?: number;
  y: number;
  size?: number;
  font?: string;
  mono?: boolean;
  turned?: boolean;
}
function typeset(pageNumber: number, lines: Typeset[]): PaperPage {
  const items: PaperTextItem[] = [];
  for (const line of lines) {
    const size = line.size ?? 10;
    let x = line.x ?? 72;
    const pieces = typeof line.pieces === "string" ? [line.pieces] : line.pieces;
    pieces.forEach((piece, i) => {
      const raised = typeof piece !== "string" && (piece.up ?? piece.down);
      const text = typeof piece === "string" ? piece : ((raised || piece.text) ?? "");
      const itemSize = raised ? size * 0.7 : size;
      const shift =
        typeof piece === "string" || !raised
          ? 0
          : piece.up
            ? size * 0.36
            : -size * 0.15;
      const width = text.length * itemSize * 0.5;
      items.push({
        str: text,
        transform: line.turned
          ? [0, size, -size, 0, 30, line.y]
          : [itemSize, 0, 0, itemSize, x, line.y + shift],
        width,
        height: itemSize,
        fontName: (typeof piece !== "string" && piece.font) || line.font || "body",
        mono: line.mono,
        hasEOL: i === pieces.length - 1,
      });
      x += width;
    });
  }
  return { pageNumber, viewBox: [0, 0, 612, 792], items };
}
/** Full-width lines of running text, one below the other. */
const running = (y: number, ...texts: string[]): Typeset[] =>
  texts.map((pieces, i) => ({ pieces, y: y - 12 * i }));
const filler = (y: number) =>
  running(
    y,
    "This is one of the many lines of the paper that a reader would hear in full, and",
    "it goes on for a while so that the size and the font of the text are known to us.",
    "We see that the words in it are of the kind that hold a sentence of a paper together.",
    "There is nothing in these lines that is not a part of the text of the paper itself.",
  );

describe("a typeset paper", () => {
  it("starts with the title and leaves out notices, authors and stamps", () => {
    const result = spoken([
      typeset(1, [
        {
          pieces: "arXiv:1706.03762v7 [cs.CL] 2 Aug 2023",
          y: 200,
          size: 20,
          turned: true,
        },
        { pieces: "Permission is granted to reproduce the tables.", y: 740, size: 12 },
        { pieces: "Figure 1: A picture on the first page.", y: 560, x: 320 },
        { pieces: "Attention Is Not Everything", y: 700, size: 17, font: "bold" },
        { pieces: ["Ada Writer", { up: "∗" }], y: 670 },
        { pieces: "University of Somewhere", y: 658 },
        { pieces: "ada@example.org", y: 646, mono: true },
        { pieces: "Abstract", y: 610, size: 12, font: "bold" },
        ...filler(590),
      ]),
    ]);
    expect(result.slice(0, 2)).toEqual(["Attention Is Not Everything.", "Abstract."]);
    expect(result).toContain("Figure 1: A picture on the first page.");
    expect(result[2]).toMatch(/^This is one of the many lines/);
    expect(result.join(" ")).not.toMatch(/arXiv|Permission|Ada|University|example/);
  });

  const interrupted = [
    typeset(1, [
      ...filler(740),
      ...running(
        660,
        "The output is computed as a weighted sum of all of the values, which is shown to",
      ),
      {
        pieces: [
          { up: "1" },
          "The code is at https://example.org for all of the readers.",
        ],
        y: 80,
        size: 8,
      },
      { pieces: "3", y: 40, x: 300 },
    ]),
    typeset(2, [
      { pieces: "Query", x: 200, y: 700, font: "figure", size: 8 },
      { pieces: "Key 0.5 0.7", x: 260, y: 690, font: "figure", size: 8 },
      ...running(650, "Figure 2: The parts of the model and how they are joined."),
      ...running(
        600,
        "be the best of the choices that we have in this part of the paper.",
      ),
      ...running(588, "It is fast."),
      { pieces: "4", y: 40, x: 300 },
    ]),
  ];

  it("does not cut a sentence with a footnote, a figure or a page number", () => {
    const result = spoken(interrupted);
    expect(result).toContain(
      "The output is computed as a weighted sum of all of the values, which is shown to be the best of the choices that we have in this part of the paper.",
    );
    // The caption waits for the end of the paragraph.
    expect(result.slice(-2)).toEqual([
      "It is fast.",
      "Figure 2: The parts of the model and how they are joined.",
    ]);
    expect(result.join(" ")).not.toMatch(/Query|Key 0|The code is/);
  });

  it("reads footnotes and skips captions when asked to", () => {
    const result = spoken(interrupted, {
      ...defaultPaperTextOptions,
      skipFootnotes: false,
      skipCaptions: true,
    });
    expect(result[result.length - 1]).toBe(
      "The code is at the link given in the paper for all of the readers.",
    );
    expect(result.join(" ")).not.toContain("Figure 2");
  });

  it("leaves out tables, code, algorithms, running headers and the contents list", () => {
    const header = {
      pieces: "A. Writer: Attention Is Not Everything",
      y: 760,
      size: 8,
    };
    const result = spoken([
      typeset(1, [
        header,
        { pieces: "Contents", y: 740, size: 12, font: "bold" },
        { pieces: "1 Introduction 3", y: 725, font: "bold" },
      ]),
      typeset(2, [
        header,
        ...filler(740),
        ...running(680, "Table 1: The scores of the models."),
        { pieces: "Model BLEU Cost Params", y: 660, x: 200 },
        { pieces: "Base 27.3 38.1 3.3", y: 648, x: 200 },
        { pieces: "Big 28.4 41.8 2.3", y: 636, x: 200 },
        { pieces: "for i in the range of n: return a + b", y: 600, mono: true },
        { pieces: "while t is not converged do", y: 580 },
        { pieces: "end while", y: 568 },
        ...filler(540),
      ]),
    ]);
    expect(result).toHaveLength(7);
    expect(result[3]).toBe("Table 1: The scores of the models.");
  });

  it("keeps the short last line of a paragraph, even when it is all numbers", () => {
    const result = spoken([
      typeset(1, [
        ...filler(740),
        ...running(
          692,
          "The first of the models was trained for the whole of the time that we had for it,",
          "in 2017.",
        ),
      ]),
    ]);
    expect(result[result.length - 1]).toMatch(/for it, in 2017\.$/);
  });

  it("tells note marks from powers and says indices and fractions", () => {
    const result = spoken([
      typeset(1, [
        ...filler(740),
        {
          pieces: [
            "The models",
            { up: "2" },
            " are of size ",
            { text: "n", font: "math" },
            { up: "2" },
            " and the state is ",
            { text: "h", font: "math" },
            { down: "t−1" },
            " in all of them.",
          ],
          y: 670,
        },
      ]),
    ]);
    expect(result[result.length - 1]).toBe(
      "The models are of size n squared and the state is h t minus 1 in all of them.",
    );
  });

  it("gives a bold lead-in and a large first letter their proper place", () => {
    const result = spoken([
      typeset(1, [
        ...filler(740),
        {
          pieces: [
            { text: "Residual Dropout ", font: "bold" },
            "We apply it to all of them.",
          ],
          y: 670,
        },
        { pieces: "I. RELATED WORK", y: 640, font: "body" },
        { pieces: "T", y: 610, size: 29 },
        { pieces: "HE success of the method is known to all of us.", y: 620, x: 90 },
      ]),
    ]);
    expect(result.slice(3)).toEqual([
      "Residual Dropout.",
      "We apply it to all of them.",
      "Section 1. Related Work.",
      "THE success of the method is known to all of us.",
    ]);
  });

  it("goes on with an appendix after the reference list", () => {
    const result = spoken([
      typeset(1, [
        ...filler(740),
        { pieces: "References", y: 660, size: 12, font: "bold" },
        ...running(640, "[1] A. Writer. The art of the paper. 2020."),
        { pieces: "A Proofs of the Claims", y: 600, size: 12, font: "bold" },
        ...running(580, "We give all of the proofs in this part."),
      ]),
    ]);
    expect(result.slice(-2)).toEqual([
      "A Proofs of the Claims.",
      "We give all of the proofs in this part.",
    ]);
    expect(result.join(" ")).not.toContain("The art of");
  });

  it("keeps the hyphen of a compound split between lines", () => {
    const result = spoken([
      page(1, [
        "Here we study a task-specific model of the lan-",
        "guage, which is a self-attention model of the English-",
        "to-German task, with a 152-",
        "layer net that is task-",
        "specific as well, as language models are.",
      ]),
    ]);
    expect(result).toEqual([
      "Here we study a task-specific model of the language, which is a self-attention model of the English-to-German task, with a 152-layer net that is task-specific as well, as language models are.",
    ]);
  });
});

describe("speaking like a person", () => {
  const say = (text: string, lastReference?: number) =>
    toSpokenText(text, { ...defaultPaperTextOptions, lastReference });
  it.each([
    ["In [44], a few layers are used.", "In earlier work, a few layers are used."],
    [
      "over models such as [17, 18] and [9].",
      "over models such as those in earlier work.",
    ],
    ["Krizhevsky et al. [1] trained a net.", "Krizhevsky et al trained a net."],
    [
      "For instance [HLW^{+}20] observe that.",
      "For instance earlier work observe that.",
    ],
    ["many tasks [RSR^+ 19, MPL19].", "many tasks."],
    ["ELMo (Peters et al., 2017, 2018a) is new.", "ELMo is new."],
    ["feedback (RLHF; Christiano et al., 2017) works", "feedback (RLHF) works"],
    ["recognition (Tjong Kim Sang and De Meulder, 2003).", "recognition."],
    ["(x_1, ..., x_n) has d_{model} = 512", "(x 1 through x n) has d model equals 512"],
    [
      "It costs O(n^2) with ε = 10^{−9}.",
      "It costs O of n squared with epsilon equals 10 to the minus 9.",
    ],
    ["3 × 3 filters, 8× deeper", "3 by 3 filters, 8 times deeper"],
    ["the gradient ˆm_t is small", "the gradient m hat t is small"],
    ["410^{+160}_{−180} Mpc", "410 plus 160, minus 180, Mpc"],
    ["layers—8 of them, pages 3–7", "layers, 8 of them, pages 3 to 7"],
    ["in Eqn.(1) and §4", "in Equation (1) and Section 4"],
    ["Abstract—We show it.", "Abstract. We show it."],
    ["write to {a, b}@example.org or a.b@example.org.", "write to or."],
    ["code: https://example.org/x.", "code:"],
  ])("says %j as %j", (text, expected) => {
    expect(say(text)).toBe(expected);
  });

  it("tells a range from a citation by the length of the reference list", () => {
    expect(say("sampled in [256, 480] pixels", 50)).toBe(
      "sampled in [256, 480] pixels",
    );
    expect(say("shown before [2, 48] by many", 50)).toBe("shown before by many");
  });
});

describe("splitSentences", () => {
  it("does not split after a short numbered fragment", () => {
    const text = "Results improve. See Sec. 4 for details.";
    expect(splitSentences(text).map(([a, b]) => text.slice(a, b))).toEqual([
      "Results improve.",
      "See Sec. 4 for details.",
    ]);
  });
});

describe("isEquationLine", () => {
  it("tells formulas from prose", () => {
    expect(isEquationLine("f(x) = ∑ w_i x_i + b (2)")).toBe(true);
    expect(isEquationLine("0.91 0.87 0.78")).toBe(true);
    expect(isEquationLine("where w is the learning rate")).toBe(false);
  });
});

describe("rotateRect", () => {
  const rect = { x: 0.1, y: 0.2, width: 0.3, height: 0.05 };
  it("maps a rectangle onto a rotated page", () => {
    expect(rotateRect(rect, 0)).toEqual(rect);
    expect(rotateRect(rect, 90)).toEqual({ x: 0.75, y: 0.1, width: 0.05, height: 0.3 });
    const half = rotateRect(rect, 180);
    expect(half.x).toBeCloseTo(0.6);
    expect(half.y).toBeCloseTo(0.75);
    const quarter = rotateRect(rect, 270);
    expect(quarter.x).toBeCloseTo(0.2);
    expect(quarter.y).toBeCloseTo(0.6);
    expect([quarter.width, quarter.height]).toEqual([0.05, 0.3]);
  });
});
