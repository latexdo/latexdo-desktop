import { beforeEach, describe, expect, it } from "vitest";
import {
  inGroups,
  mergeMessages,
  placeByWords,
  readPlacements,
  saysTheSame,
  type ReviewerNote,
} from "./mergeNotes";
import {
  changed,
  emptyForm,
  formText,
  loadForm,
  newNotes,
  onTemplate,
  openSections,
  saveForm,
  withPlaced,
} from "./reviewForm";
import { commonForm, readForm } from "./reviewTemplate";

const headings = (text: string) => readForm(text).map(({ heading }) => heading);
const withScore = commonForm.replace(
  "## Confidence",
  "## Overall score (1-10):\n\n## Confidence",
);
const sections = readForm(withScore);
const note = (id: string, text: string, page = 1): ReviewerNote => ({ id, page, text });
const template = { id: "t", name: "Usual", text: withScore };

beforeEach(() => localStorage.clear());

describe("reading a form", () => {
  it.each([
    [
      "Markdown",
      "# Paper Summary\nWhat is it about?\n\n## Strengths\n- one\n## Score (1-5)",
    ],
    [
      "labels",
      "Paper Summary:\nWhat is it about?\nStrengths: list them\nScore (1-5): ____",
    ],
    ["numbers", "1. Paper Summary\n2. Strengths\n3. Score (1-5)\n1: reject\n5: accept"],
    ["bold", "**Paper Summary**\nplease be short.\n**Strengths:**\n**Score (1-5)**"],
    ["a list", "paper summary\nstrengths\nscore (1-5)"],
  ])("finds the headings written as %s", (_, text) => {
    expect(headings(text).map((heading) => heading.toLowerCase())).toEqual([
      "paper summary",
      "strengths",
      "score (1-5)",
    ]);
    expect(readForm(text).map(({ rating }) => rating)).toEqual([false, false, true]);
  });

  it("takes questions for headings when there are no others", () => {
    expect(headings("What is new?\nBe short.\nIs it sound?")).toEqual([
      "What is new?",
      "Is it sound?",
    ]);
  });

  it("does not take advice in the form for a heading", () => {
    expect(
      headings("Summary:\nNote: be polite.\nPlease: no names.\nWeaknesses:"),
    ).toEqual(["Summary", "Weaknesses"]);
  });
});

describe("what the AI may do to a note", () => {
  it.each([
    ["the baselin is wierd, no tuning", "The baseline is weird, no tuning."],
    ["fig 3 unreadable", "Fig 3 is unreadable."],
    ["evaluation dont cover java", "The evaluation doesn't cover Java."],
    ["manque une comparaison avec X", "Il manque une comparaison avec X."],
  ])("may tidy: %s", (own, tidied) => {
    expect(saysTheSame(own, tidied)).toBe(true);
  });

  it.each([
    ["a reason is added", "No baseline.", "No baseline, which weakens the results."],
    ["a point is dropped", "No baseline and no seeds.", "No baseline, no."],
    ["it is turned around", "The proof is not correct.", "The proof is correct."],
    [
      "it is turned around by a word",
      "The gain is significant.",
      "The gain is insignificant.",
    ],
    ["up becomes down", "Costs increase.", "Costs decrease."],
    ["a number changes", "Only 5 projects.", "Only 50 projects."],
    ["a number appears", "Few projects.", "Few projects (3)."],
    ["it gets harsher", "Unclear setup.", "Unclear setup, a serious flaw."],
    ["it stops asking", "Is the data public?", "The data is public."],
    ["a quoted typo is put right", "typo: 'colums'", "Typo: 'columns'."],
    ["it is empty", "Fine.", " "],
  ])("may not: %s", (_, own, tidied) => {
    expect(saysTheSame(own, tidied)).toBe(false);
  });
});

describe("the answer of the AI", () => {
  const notes = [note("a", "no baselin"), note("b", "nice figures"), note("c", "Hm.")];
  const answer = (placed: unknown) =>
    `Sure!\n\`\`\`json\n${JSON.stringify({ placed })}\n\`\`\``;

  it("keeps every note once, whatever the AI does", () => {
    const placed = readPlacements(
      answer([
        { note: "N1", section: "S3", text: "No baseline." },
        { note: "N1", section: "S2", text: "No baseline." },
        { note: "N9", section: "S1", text: "The paper presents a tool." },
        { note: "N2", section: "S99", text: "Nice figures." },
      ]),
      notes,
      sections,
    )!;
    expect(placed.map((item) => [item.note.id, item.section, item.text])).toEqual([
      ["a", "S3", "No baseline."],
      ["b", "S2", "Nice figures."],
      ["c", null, "Hm."],
    ]);
  });

  it("puts the reviewer's words back when the AI writes its own", () => {
    const [placed] = readPlacements(
      answer([
        {
          note: "N1",
          section: "S3",
          text: "No baseline, so the claims are unsupported.",
        },
      ]),
      notes.slice(0, 1),
      sections,
    )!;
    expect(placed).toMatchObject({ section: "S3", text: "no baselin" });
  });

  it("never words a score", () => {
    const [placed] = readPlacements(
      answer([{ note: "N1", section: "S6", text: "Overall: 6." }]),
      [note("a", "overall 6")],
      sections,
    )!;
    expect(placed!.text).toBe("overall 6");
  });

  it("goes where the reviewer said, not where the AI thinks", () => {
    const [placed] = readPlacements(
      answer([{ note: "N1", section: "S3", text: "Strength: small tool" }]),
      [note("a", "Strength: small tool")],
      sections,
    )!;
    expect(placed!.section).toBe("S2");
  });

  it("does not file criticism under questions or strengths", () => {
    const placed = readPlacements(
      answer([
        { note: "N1", section: "S4", text: "" },
        { note: "N2", section: "S2", text: "" },
        { note: "N3", section: "S4", text: "" },
      ]),
      [note("a", "no std reported"), note("b", "weak setup"), note("c", "Why not 16?")],
      sections,
    )!;
    expect(placed.map(({ section }) => section)).toEqual(["S3", "S3", "S4"]);
  });

  it("places what is plain when the AI gives up on it", () => {
    const placed = readPlacements(
      answer([
        { note: "N1", section: "none", text: "Nice figure." },
        { note: "N2", section: "none", text: "Section 2." },
      ]),
      [note("a", "nice figure"), note("b", "Section 2")],
      sections,
    )!;
    expect(placed.map(({ section, text }) => [section, text])).toEqual([
      ["S2", "Nice figure."],
      [null, "Section 2"],
    ]);
  });

  it("does not file praise under the problems", () => {
    const placed = readPlacements(
      answer([
        { note: "N1", section: "S5", text: "Nice figure, very clear." },
        { note: "N2", section: "S3", text: "Nice, but unclear." },
      ]),
      [note("a", "nice figure, very clear"), note("b", "nice, but unclear")],
      sections,
    )!;
    expect(placed.map(({ section }) => section)).toEqual(["S2", "S3"]);
  });

  it("is no answer without a list", () => {
    expect(readPlacements("I cannot do that.", notes, sections)).toBeNull();
    expect(readPlacements('{"placed": 3}', notes, sections)).toBeNull();
  });

  it("is asked for without the paper", () => {
    const asked = mergeMessages(notes, sections);
    expect(asked[1]!.content).toContain('N1: "no baselin"');
    expect(asked[1]!.content).toContain("S6: Overall score (1-10) (a score");
  });
});

it.each([
  ["typo: teh", "S5"],
  ["Which seeds did you use?", "S4"],
  ["Clear and well written", "S2"],
  ["nice, but the setup is unclear", "S3"],
  ["Section 4", null],
])("sorts %j without an AI", (text, section) => {
  expect(placeByWords(text, sections)).toBe(section);
});

it("asks a small model for a few notes at a time", () => {
  const notes = Array.from({ length: 40 }, (_, index) =>
    note(`${index}`, "x".repeat(80)),
  );
  const groups = inGroups(notes, 1000);
  expect(groups.flat()).toEqual(notes);
  expect(Math.max(...groups.map((group) => group.length))).toBe(10);
});

describe("the filled-in form", () => {
  const filled = () =>
    withPlaced(emptyForm(template), [
      { note: note("b", "no seeds", 7), section: "S3", text: "No seeds." },
      { note: note("a", "no baseline", 2), section: "S3", text: "No baseline." },
      { note: note("c", "Hm.", 4), section: null, text: "Hm." },
    ]);

  it("reads like the form, in the order of the paper", () => {
    const form = { ...filled(), own: { S1: "A tool.", S6: "6" } };
    const text = formText(form, sections);
    expect(text).toContain("## Summary\nA tool.");
    expect(text).toContain(
      "## Weaknesses\n- No baseline. (page 2)\n- No seeds. (page 7)",
    );
    expect(text).toContain("## Overall score (1-10): 6");
    expect(openSections(form, sections).map(({ id }) => id)).toEqual([
      "S2",
      "S4",
      "S5",
      "S7",
    ]);
  });

  it("only takes in what is new, and leaves the reviewer's changes alone", () => {
    const form = changed(filled(), "a", { text: "Mine.", edited: true });
    const notes = [
      note("a", "no baseline at all", 2),
      note("b", "no seeds given", 7),
      note("c", "Hm.", 4),
      note("d", "new", 9),
    ];
    expect(newNotes(form, notes).map(({ id }) => id)).toEqual(["b", "d"]);
    expect(newNotes({ ...form, left: ["d"] }, notes).map(({ id }) => id)).toEqual([
      "b",
    ]);
  });

  it("loses nothing on another form", () => {
    const form = { ...filled(), own: { S1: "A tool.", S5: "Tiny things." } };
    const next = onTemplate(form, {
      id: "u",
      name: "Other",
      text: "# Weaknesses\n# Summary",
    });
    expect(next.items.S1).toHaveLength(2);
    expect(next.own).toEqual({ S2: "A tool." });
    expect(next.loose.map(({ text }) => text).sort()).toEqual(["Hm.", "Tiny things."]);
  });

  it("is kept with the paper", () => {
    expect(loadForm("p")).toBeNull();
    saveForm("p", filled());
    expect(loadForm("p")).toEqual(filled());
    localStorage.setItem(
      "latexdo.review-form.v1.p",
      '{"template":{"text":"# A"},"items":{"S1":[1]}}',
    );
    expect(loadForm("p")!.items.S1).toEqual([]);
  });
});
