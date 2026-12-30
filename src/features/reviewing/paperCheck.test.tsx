import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import type { ExperimentRequest } from "../paperExperiment/PaperExperimentPanel";
import type { ScholarlyPaper } from "../scholarly/scholarlyTypes";
import {
  findingsFor,
  forgetPaperCheck,
  hasOwnTitle,
  paperChecks,
  titleLikeness,
} from "./paperCheck";
import { PaperCheckPane, usePaperCheck } from "./PaperCheckPane";
import {
  forgetReviewedPapers,
  reviewedPapersKey,
  type ReviewedPaper,
} from "./reviewedPapers";

const search = vi.hoisted(() => ({
  openAlex: vi.fn(),
  crossref: vi.fn(),
  dataCite: vi.fn(),
  text: vi.fn(),
  facts: vi.fn(),
}));
vi.mock("../scholarly/scholarlyClient", async (original) => ({
  ...(await original<typeof import("../scholarly/scholarlyClient")>()),
  searchOpenAlexByTitle: search.openAlex,
  searchCrossrefByTitle: search.crossref,
  searchDataCiteByTitle: search.dataCite,
}));
vi.mock("../library/pdfFacts", () => ({ pdfFacts: search.facts }));
vi.mock("../paperAgents/pdfText", () => ({ readPdfText: search.text }));

const title = "Reading Code Aloud: A Study";
const paper: ReviewedPaper = {
  id: "a",
  title,
  fileName: "submission-12.pdf",
  addedAt: 1,
  openedAt: 1,
  outcome: "waiting",
};
const onArxiv: ScholarlyPaper = {
  provider: "DataCite",
  title: "Reading code aloud - a study",
  authors: ["Hidden Name"],
  year: 2025,
  venue: "arXiv",
  doi: "10.48550/arxiv.2501.1",
  url: "https://doi.org/10.48550/arxiv.2501.1",
};
const checkArtifactLinks = vi.fn();
const data = new Uint8Array([1]);
const onOpenLink = vi.fn();
const onRunExperiment = vi.fn<(request: ExperimentRequest) => void>();

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  localStorage.setItem(reviewedPapersKey, JSON.stringify([paper]));
  forgetReviewedPapers();
  paperChecks.forget();
  window.latexdo = { runtime: "desktop", checkArtifactLinks } as never;
  search.openAlex.mockResolvedValue([]);
  search.crossref.mockResolvedValue([]);
  search.dataCite.mockResolvedValue([onArxiv]);
  search.facts.mockResolvedValue({ titles: [title, "The Authors"], text: "" });
  search.text.mockResolvedValue({
    pages: ["Our code is at https://github.com/a/b."],
    links: [],
  });
  checkArtifactLinks.mockImplementation(async (urls: string[]) =>
    urls.map((url) => ({ url, state: "ok", summary: "It opens." })),
  );
});

function Pane({ of = paper }: { of?: ReviewedPaper }) {
  const state = usePaperCheck(of, data);
  return (
    <PaperCheckPane
      paper={of}
      data={data}
      state={state}
      onOpenLink={onOpenLink}
      onRunExperiment={onRunExperiment}
    />
  );
}

it("knows the same title however it is written, and a different one", () => {
  expect(titleLikeness(title, "READING CODE ALOUD — a study")).toBe(1);
  expect(titleLikeness(title, "Reading Code Aloud: A Survey")).toBeLessThan(1);
  expect(titleLikeness("", "")).toBe(0);
  const found = findingsFor(
    ["x", title],
    [
      onArxiv,
      onArxiv,
      { ...onArxiv, title: "Growing Tomatoes", url: "https://example.org/t" },
      { ...onArxiv, url: "javascript:alert(1)" },
    ],
  );
  expect(found).toHaveLength(1);
  expect(found[0]).toMatchObject({ same: true, preprint: true, place: "arXiv" });
  // Who wrote it may be hidden from the reviewer.
  expect(JSON.stringify(found)).not.toContain("Hidden Name");
});

it("searches by itself once, with the title alone, and again when asked", async () => {
  const { unmount } = render(<Pane />);
  expect(await screen.findByText("Same title · Preprint · arXiv · 2025")).toBeVisible();
  expect(search.openAlex.mock.calls[0]![0]).toBe(title);
  expect(search.crossref.mock.calls[0]!.slice(0, 2)).toEqual([title, []]);
  expect(await screen.findByText("github.com/a/b")).toBeVisible();
  expect(checkArtifactLinks).toHaveBeenCalledWith(["https://github.com/a/b"]);
  fireEvent.click(screen.getByText("Reading code aloud - a study"));
  expect(onOpenLink).toHaveBeenCalledWith(onArxiv.url);

  unmount();
  render(<Pane />);
  expect(screen.getByText("Same title · Preprint · arXiv · 2025")).toBeVisible();
  expect(search.openAlex).toHaveBeenCalledTimes(1);
  search.dataCite.mockResolvedValue([]);
  fireEvent.click(screen.getByRole("button", { name: "Update" }));
  expect(await screen.findByText("Not found")).toBeVisible();
  expect(search.openAlex).toHaveBeenCalledTimes(2);
});

it("never says not found when nobody answered", async () => {
  search.openAlex.mockRejectedValue(new Error("x"));
  search.crossref.mockRejectedValue(new Error("x"));
  search.dataCite.mockRejectedValueOnce(new Error("x"));
  render(<Pane />);
  expect(await screen.findByRole("alert")).toHaveTextContent("cannot be reached");
  expect(screen.queryByText("Not found")).toBeNull();
  search.dataCite.mockResolvedValue([]);
  const again = await screen.findByRole("button", { name: "Search" });
  await waitFor(() => expect(again).toBeEnabled());
  fireEvent.click(again);
  expect(
    await screen.findByText("No answer from OpenAlex and Crossref."),
  ).toBeVisible();
  // Only of those that answered.
  expect(screen.getByText("In arXiv")).toBeVisible();
});

it("also searches the title on the page when the file names another", async () => {
  render(<Pane of={{ ...paper, title: "Camera ready version of the draft" }} />);
  expect(await screen.findByText("Same title · Preprint · arXiv · 2025")).toBeVisible();
  // Never what is printed below it, such as the names of the authors.
  expect(search.openAlex.mock.calls.map(([asked]) => asked)).toEqual([
    "Camera ready version of the draft",
    title,
  ]);
});

it("does not send the name of a file by itself", async () => {
  const unnamed = { ...paper, title: "submission-12" };
  expect(hasOwnTitle(unnamed)).toBe(false);
  render(<Pane of={unnamed} />);
  await act(async () => undefined);
  expect(search.openAlex).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Search" })).toBeEnabled();
});

it("runs the code and keeps what came of it, unless the paper is gone", async () => {
  render(<Pane />);
  await screen.findByText("github.com/a/b");
  fireEvent.click(screen.getByRole("button", { name: "Run the code" }));
  const { onOutcome, fileName } = onRunExperiment.mock.calls[0]![0];
  expect(fileName).toBe("submission-12.pdf");
  const outcome = (verdicts: string[]) =>
    ({
      plan: { scope: "full" },
      values: verdicts.map((verdict) => ({ verdict })),
    }) as never;
  act(() => onOutcome(outcome(["same", "close"])));
  expect(screen.getByRole("status")).toHaveTextContent("It works");
  act(() => onOutcome(outcome(["same", "missing"])));
  expect(screen.getByRole("status")).toHaveTextContent("1 of 2 results");
  act(() => onOutcome(outcome([])));
  expect(screen.getByRole("status")).toHaveTextContent("No result to compare");

  act(() => forgetPaperCheck("a"));
  localStorage.setItem(reviewedPapersKey, "[]");
  forgetReviewedPapers();
  act(() => onOutcome(outcome(["same"])));
  expect(paperChecks.get()).toEqual({});
});

it("has no code to run in a browser", async () => {
  window.latexdo = { runtime: "browser" } as never;
  render(<Pane />);
  expect(await screen.findByText("Same title · Preprint · arXiv · 2025")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Run the code" })).toBeNull();
});

it("shows each thing it looks at, and never sends the name of a file by itself", async () => {
  let answer = (_: unknown[]) => {};
  search.openAlex.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  const { unmount } = render(<Pane />);
  const steps = await screen.findByRole("status");
  await waitFor(() => expect(steps).toHaveTextContent("Crossref"));
  await waitFor(() => expect(steps).toHaveTextContent("1 link opened"));
  await act(async () => answer([]));
  await waitFor(() => expect(screen.queryByText("Looking it up")).toBeNull());
  unmount();

  vi.clearAllMocks();
  paperChecks.forget();
  localStorage.removeItem("latexdo.review-checks.v1");
  render(<Pane of={{ ...paper, title: "submission-12" }} />);
  expect(await screen.findByText("github.com/a/b")).toBeVisible();
  expect(search.openAlex).not.toHaveBeenCalled();
});
