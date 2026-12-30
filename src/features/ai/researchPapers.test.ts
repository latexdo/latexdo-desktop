// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { StepProgress } from "./agentSteps";
import {
  followCitations,
  paperNumber,
  passagesAbout,
  readPaper,
} from "./researchPapers";

const work = (change = {}) => ({
  id: "https://openalex.org/W1",
  doi: "https://doi.org/10.1000/a",
  display_name: "Sleep and memory in adults",
  publication_year: 2024,
  authorships: [{ author: { display_name: "Ada Martin" } }],
  abstract_inverted_index: { Sleep: [0], helps: [1] },
  ...change,
});

function online(works: (url: URL) => unknown[]) {
  const asked: URL[] = [];
  const steps: StepProgress[] = [];
  const fetcher = (async (input: string) => {
    const url = new URL(input);
    asked.push(url);
    return url.hostname === "api.openalex.org"
      ? new Response(JSON.stringify({ meta: { count: 40 }, results: works(url) }))
      : new Response("{}", { status: 404 });
  }) as unknown as typeof fetch;
  const onProgress = (step: StepProgress) => steps.push(step);
  return { asked, steps, options: { fetcher, retryDelayMs: 0, onProgress } };
}

const fetchPaperText = vi.fn();
window.latexdo = { fetchPaperText } as never;
afterEach(() => fetchPaperText.mockReset());

describe("one paper", () => {
  it("knows it by its DOI or arXiv number, and nothing else", () => {
    expect(paperNumber("https://doi.org/10.1000/ab.c).").doi).toBe("10.1000/ab.c");
    expect(paperNumber("https://arxiv.org/pdf/1706.03762v5")).toEqual({
      arxiv: "1706.03762",
      doi: "10.48550/arxiv.1706.03762",
    });
    expect(paperNumber("https://10.0.0.1/secret.pdf").doi).toBe("");
  });

  it("reads the free full text, about the question", async () => {
    const { options, steps } = online(() => [
      work({ primary_location: { pdf_url: "https://journal.org/a.pdf" } }),
    ]);
    const filler = "Other words fill this page. ".repeat(400);
    fetchPaperText.mockResolvedValue({
      url: "https://journal.org/a.pdf",
      text: `Sleep and memory in adults\n${filler}We tested forty participants.${filler}`,
    });
    const answer = await readPaper(
      { link: "10.1000/a", about: "participants" },
      options,
      6000,
    );
    expect(fetchPaperText).toHaveBeenCalledWith(["https://journal.org/a.pdf"]);
    expect(answer).toContain("We tested forty participants.");
    expect(answer).toContain("[…]");
    expect(answer.length).toBeLessThan(7000);
    expect(steps.at(-1)!.text).toBe("Passages of the full text, from journal.org");
  });

  it("never passes another paper's text off as this one", async () => {
    const { options } = online(() => [
      work({ primary_location: { pdf_url: "https://journal.org/a.pdf" } }),
    ]);
    fetchPaperText.mockResolvedValue({
      url: "https://journal.org/a.pdf",
      text: "Tomatoes",
    });
    const answer = await readPaper({ link: "10.1000/a" }, options);
    expect(answer).toContain("abstract only");
    expect(answer).toContain("Sleep helps");
    expect(answer).not.toContain("Tomatoes");
  });

  it("asks for a number it can look up", async () => {
    await expect(readPaper({ link: "http://localhost/x.pdf" })).rejects.toThrow("DOI");
    expect(fetchPaperText).not.toHaveBeenCalled();
  });

  it("keeps the start and the order of a long text", () => {
    const text = `Start ${"a ".repeat(1500)} memory here ${"b ".repeat(1500)}`;
    const read = passagesAbout(text, "memory", 3000);
    expect(read.startsWith("Start")).toBe(true);
    expect(read).toContain("memory here");
    expect(passagesAbout("short", "x", 100)).toBe("short");
  });
});

describe("citations", () => {
  it.each([
    ["cited_by", "cites:W1"],
    ["references", "cited_by:W1"],
  ] as const)("goes along %s", async (direction, filter) => {
    const { options, asked, steps } = online((url) =>
      url.searchParams.get("filter")!.startsWith("doi:")
        ? [work()]
        : [work({ id: "https://openalex.org/W2", doi: null, display_name: "Later" })],
    );
    const answer = await followCitations({ link: "10.1000/a", direction }, options);
    expect(asked[1]!.searchParams.get("filter")).toBe(filter);
    expect(answer).toContain("1 of 40 papers that");
    expect(answer).toContain("Later");
    expect(steps.at(-1)).toMatchObject({ total: 40, found: [{ title: "Later" }] });
  });
});
