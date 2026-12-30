import { describe, expect, it } from "vitest";
import {
  beginThinking,
  citedIn,
  endSteps,
  keptSteps,
  stepOf,
  thinkMore,
  type AgentStep,
} from "./agentSteps";

const search: AgentStep = {
  id: "a",
  kind: "search",
  startedAt: 10,
  found: [
    { title: "One", url: "https://doi.org/10.1/1", about: "Ada · 2024" },
    { title: "Twelve", url: "https://doi.org/10.1/12", about: "Bo · 2025" },
  ],
};

describe("the steps of an answer", () => {
  it("shows that it thinks, also when the model does not say what", () => {
    let steps = endSteps(beginThinking([], 0), 400);
    expect(steps).toMatchObject([{ kind: "think", ms: 400 }]);
    steps = endSteps(beginThinking([...steps, { ...search, ms: 5 }], 20), 30);
    expect(steps.map(({ kind }) => kind)).toEqual(["think", "search", "think"]);
    // A pause as short as that is not worth a line of its own.
    steps = beginThinking([...steps, { ...search, id: "b", ms: 5 }], 40);
    expect(steps.map(({ kind }) => kind)).toEqual([
      "think",
      "search",
      "search",
      "think",
    ]);
  });

  it("finds a paper that is named by its title only", () => {
    const title = "Sleep and the consolidation of memory";
    const steps = [{ ...search, found: [{ ...search.found![0], title }] }];
    expect(citedIn(`See "${title}" (2024).`, steps)).toHaveLength(1);
    expect(citedIn("See nothing.", steps)).toHaveLength(0);
  });

  it("joins thoughts until something else happens", () => {
    let steps = thinkMore([], "First ", 1);
    steps = thinkMore(steps, "second", 2);
    expect(steps).toMatchObject([{ kind: "think", text: "First second" }]);
    steps = [...endSteps(steps, 5, "think"), search];
    expect(steps[0]!.ms).toBe(4);
    expect(thinkMore(steps, "Then", 20)).toHaveLength(3);
    expect(endSteps(steps, 30).at(-1)!.ms).toBe(20);
  });

  it("says what is searched for, and why", () => {
    const args = { query: "sleep memory", why: "To find experiments." };
    expect(stepOf({ id: "x", name: "search_research", args }, 7)).toEqual({
      id: "x",
      kind: "search",
      name: "search_research",
      subject: "sleep memory",
      why: "To find experiments.",
      startedAt: 7,
    });
  });

  it("numbers the sources as the answer does, and leaves out the others", () => {
    const answer =
      "Yes [3](https://doi.org/10.1/12). Again [3](https://doi.org/10.1/12).";
    expect(citedIn(answer, [search])).toMatchObject([{ title: "Twelve", number: 3 }]);
    expect(citedIn("See https://doi.org/10.1/1", [search])).toMatchObject([
      { title: "One", number: 1 },
    ]);
    expect(citedIn("Nothing", [search])).toEqual([]);
  });

  it("keeps only what is well formed", () => {
    const kept = keptSteps([
      { ...search, sources: [{ name: "arXiv", state: "asking" }] },
      { id: 1, kind: "search" },
      { id: "b", kind: "dance" },
      { ...search, id: "c", found: [{ title: "x", url: "javascript:alert(1)" }] },
    ]);
    expect(kept.map(({ id }) => id)).toEqual(["a", "c"]);
    expect(kept[0]!.sources).toMatchObject([{ state: "failed" }]);
    expect(kept[1]!.found).toBeUndefined();
    expect(keptSteps("nonsense")).toEqual([]);
  });
});
