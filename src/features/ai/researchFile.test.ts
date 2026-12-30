import { describe, expect, it } from "vitest";
import { keptSteps, type AgentStep } from "./agentSteps";
import {
  isResearch,
  plainText,
  readingOf,
  researchFileName,
  researchText,
} from "./researchFile";

const paper = (number: number, facts = {}) => ({
  title: `Paper ${number}`,
  url: `https://doi.org/10.1000/${number}`,
  about: "Ada Martin · 2024",
  paper: {
    authors: ["Ada Martin", "Louis Chen"],
    year: 2024,
    venue: "Memory",
    doi: `10.1000/${number}`,
    cited: 12,
    ...facts,
  },
});
const steps: AgentStep[] = [
  {
    id: "s",
    kind: "search",
    subject: "sleep memory",
    limits: "from 2020",
    why: "To find experiments.",
    sources: [
      { name: "OpenAlex", state: "answered", count: 20 },
      { name: "Crossref", state: "answered", count: 9 },
      { name: "arXiv", state: "failed" },
    ],
    found: [paper(1), paper(2, { preprint: true }), paper(3), paper(4)],
    total: 25,
    retracted: 1,
    startedAt: Date.UTC(2026, 11, 30, 12),
    ms: 2000,
    ok: true,
  },
  {
    id: "r",
    kind: "read",
    subject: "Paper 1",
    text: "The full text, from example.org",
    read: "full",
    found: [paper(1)],
    startedAt: Date.UTC(2026, 11, 30, 12),
    ms: 900,
    ok: true,
  },
  {
    id: "a",
    kind: "read",
    subject: "Paper 2",
    text: "Only its abstract is free to read",
    found: [paper(2)],
    startedAt: Date.UTC(2026, 11, 30, 12),
    ms: 900,
    ok: true,
  },
];
const answer =
  "## Yes\n\n**Sleep** helps [1](https://doi.org/10.1000/1) and [2](https://doi.org/10.1000/2), less so [3](https://doi.org/10.1000/3).";

describe("a research as a text file", () => {
  const text = researchText({
    question: "Does sleep help?",
    answer,
    steps,
    model: "Pro",
  });

  it("holds the answer and every source with its link", () => {
    expect(text).toMatch(/^Does sleep help\?\n\n\nDate: 30 December 2026\nAI: Pro\n/);
    expect(text).toContain("Yes\n\nSleep helps [1] and [2], less so [3].");
    expect(text).toContain(
      "[1] Paper 1\n    Ada Martin, Louis Chen. 2024. Memory\n    https://doi.org/10.1000/1\n    cited 12 times\n    Read: the full text",
    );
  });

  it("says how it was searched, so that someone can do it again", () => {
    expect(text).toContain(
      'On 30 December 2026, OpenAlex and Crossref were searched through LatexDo for "sleep memory" (from 2020).',
    );
    expect(text).toContain("Results: OpenAlex 20, Crossref 9, arXiv no answer");
    expect(text).toContain("Kept: 4 of 25 results; 1 retracted paper left out");
  });

  it("warns of what was not read, is not reviewed, or did not answer", () => {
    expect(text).toContain("Not opened, known from the search results only: [3]");
    expect(text).toContain("Only the abstract was read: [2]");
    expect(text).toContain("Preprint, not peer reviewed: [2]");
    expect(text).toContain("papers may be missing: arXiv");
  });

  it("lists what was not used, and BibTeX only for what was", () => {
    const [used, rest] = text.split("ALSO FOUND, NOT USED");
    expect(used).not.toContain("Paper 4");
    expect(rest).toContain("Paper 4");
    expect(text.match(/^@/gm)).toHaveLength(3);
    const keys = [...text.matchAll(/^@\w+\{([^,]+),/gm)].map((match) => match[1]);
    expect(new Set(keys).size).toBe(3);
  });

  it("is the same after the chat was closed and opened again", () => {
    expect(
      researchText({
        question: "Does sleep help?",
        answer,
        steps: keptSteps(JSON.parse(JSON.stringify(steps))),
        model: "Pro",
      }),
    ).toBe(text);
  });
});

it("knows an arXiv paper by its link and by its DOI", () => {
  const read = readingOf([
    {
      ...steps[1]!,
      found: [{ title: "x", url: "https://arxiv.org/abs/2401.00001", about: "" }],
    },
  ]);
  expect(read("https://doi.org/10.48550/arxiv.2401.00001")).toBe("full");
  expect(read("https://doi.org/10.1000/9")).toBeNull();
});

it("is offered for research only", () => {
  expect(isResearch(steps)).toBe(true);
  expect(isResearch([{ id: "t", kind: "think", startedAt: 0 }])).toBe(false);
  expect(isResearch()).toBe(false);
});

it("keeps links and drops marks", () => {
  expect(plainText("* see [the data](https://zenodo.org/1)\n* a*b")).toBe(
    "- see the data (https://zenodo.org/1)\n- a*b",
  );
});

it("names the file after the question", () => {
  expect(researchFileName('Is A/B "better"?')).toBe("Is A B better.txt");
  expect(researchFileName("???")).toBe("Research.txt");
});
