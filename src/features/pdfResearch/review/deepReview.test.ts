import { expect, it } from "vitest";
import {
  chosenFindings,
  pageOfQuote,
  partsOf,
  readFindings,
  readReview,
  shallowness,
  withoutReferences,
  withoutVerdict,
  type Finding,
} from "./deepReview";
import { readForm } from "./reviewTemplate";

const pages = [
  "Abstract. We show that listening helps programmers.",
  "Method. We recruited eighteen partici-\npants from one univer-\nsity.",
  "Results. Accuracy rose from 61% to 74% (p = 0.04).",
  "Threats. All tasks were written in Java.",
];

it("reads every page, but not the list of references", () => {
  const all = [
    ...pages,
    "Conclusion.\nReferences\n[1] A",
    "[2] B\nA Appendix\nPrompts",
  ];
  const body = withoutReferences(all);
  expect(body[4]).toBe("Conclusion.\n");
  expect(body[5]).toBe("A Appendix\nPrompts");
  const text = partsOf(all, 80)
    .map((part) => part.text)
    .join("");
  for (const page of all) expect(text).toContain(page.slice(0, 20));
  // One page that is longer than a part is cut, not shortened.
  expect(partsOf(["x".repeat(250)], 100)).toHaveLength(3);
});

it("keeps only what the paper really says", () => {
  const answer = JSON.stringify({
    findings: [
      {
        kind: "doubt",
        text: "Few people.",
        page: 9,
        quote: "eighteen participants from one university",
      },
      {
        kind: "result",
        text: "Made up.",
        page: 3,
        quote: "accuracy rose to 99% for all",
      },
      { kind: "result", text: "No quote.", page: 3 },
    ],
  });
  expect(readFindings(`Sure:\n${answer}`, pages)).toEqual([
    {
      kind: "doubt",
      text: "Few people.",
      page: 2,
      quote: "eighteen participants from one university",
    },
  ]);
  expect(readFindings("I liked it.", pages)).toBeNull();
  expect(pageOfQuote("Accuracy rose … (p = 0.04)", 3, pages)).toBe(3);
  expect(pageOfQuote("the", 1, pages)).toBe(0);
});

const findings: Finding[] = [1, 2, 3, 4].map((page) => ({
  kind: page === 1 ? "claim" : "doubt",
  text: `Finding ${page}`,
  page,
  quote: `quote ${page}`,
}));
const sections = readForm("Summary:\nStrengths:\nWeaknesses:\nOverall merit (1-5):");
const long = (text: string) =>
  `${text} ${"It matters for the claim. ".repeat(5)}`.trim();

it("never lets the AI give a score, and drops points that rest on nothing", () => {
  const review = readReview(
    JSON.stringify({
      understood: { idea: { text: "Sound helps.", from: ["F1"] } },
      sections: [
        {
          section: "S1",
          points: [{ text: "They listen to code.", from: ["F1", "F2"] }],
        },
        {
          section: "S3",
          points: [
            { text: "Only one site. I recommend rejecting this paper.", from: ["F2"] },
            { text: "Bad.", from: ["F99"] },
            { text: "Worse." },
          ],
        },
        { section: "S4", points: [{ text: "4", from: ["F3"] }] },
      ],
      earlier: [
        { issue: "No baseline", state: "solved", from: [] },
        { issue: "Small sample", state: "open" },
      ],
    }),
    findings,
    sections,
  )!;
  expect(review.points).toEqual([
    { section: "S1", text: "They listen to code.", page: 0, quote: "quote 1" },
    { section: "S3", text: "Only one site.", page: 2, quote: "quote 2" },
  ]);
  expect(review.understood).toEqual([{ label: "Idea", text: "Sound helps.", page: 1 }]);
  expect(review.followed).toEqual([{ issue: "Small sample", state: "open", page: 0 }]);
});

it.each([
  "This is a strong paper.",
  "I lean towards acceptance.",
  "Weak accept.",
  "Overall merit is high.",
  "The paper should be rejected.",
  "I suggest a major revision.",
])("takes out: %s", (text) => {
  expect(withoutVerdict(`The sample is small. ${text}`)).toBe("The sample is small.");
});

it.each([
  "The authors can reject the null hypothesis with p = 0.04.",
  "The F1 score of 0.81 is not compared with a baseline.",
  "The overall evaluation uses 4 out of 5 datasets.",
  "The data should be published, as the claim depends on it.",
])("leaves alone: %s", (text) => {
  expect(withoutVerdict(text)).toBe(text);
});

it("notices a review that stays on the surface", () => {
  const point = (section: string, page: number, text = long(`Point ${page}.`)) => ({
    section,
    page,
    text,
    quote: "q",
  });
  const judge = (...points: ReturnType<typeof point>[]) =>
    shallowness({ understood: [], followed: [], points }, findings, sections);
  expect(judge(point("S2", 1), point("S3", 1), point("S3", 1))).toMatch(/first page/);
  expect(judge(point("S3", 2))).toMatch(/too few/);
  expect(
    judge(point("S2", 2, "Ok."), point("S3", 3, "No."), point("S3", 4, "Eh.")),
  ).toMatch(/too short/);
  expect(judge(point("S2", 2), point("S3", 3), point("S3", 4))).toBe("");
});

it("keeps some of every page when there is no room for all", () => {
  const many = [
    ...findings,
    ...findings.map((one) => ({ ...one, text: `${one.text}b` })),
  ];
  const kept = chosenFindings(many, 4 * 50);
  expect(new Set(kept.map(({ page }) => page)).size).toBe(4);
});
