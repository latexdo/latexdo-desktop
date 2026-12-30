import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { defaultAiConfig, type AiConfig } from "../ai/aiConfig";
import { codeUser, takeCode } from "../paperExperiment/inUse";
import { forgetWaiting, getWaiting } from "../waiting/waiting";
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
  research: vi.fn(),
  ask: vi.fn(),
}));
vi.mock("../ai/researchSearch", async (original) => ({
  ...(await original<typeof import("../ai/researchSearch")>()),
  searchResearch: search.research,
}));
vi.mock("../paperExperiment/askAssistant", () => ({
  askAssistant: search.ask,
  newExperimentRequestId: () => "id",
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
const onOpenSettings = vi.fn();
const ready: AiConfig = {
  ...defaultAiConfig,
  provider: "cloud",
  cloud: { ...defaultAiConfig.cloud, credentialConfigured: true },
};
let config = ready;
const experiment = {
  openGivenExperimentPaper: vi.fn(),
  fetchExperimentCode: vi.fn(),
  readExperimentFiles: vi.fn(),
  closeExperiment: vi.fn(async () => undefined),
};
const data = new Uint8Array([1]);
const onOpenLink = vi.fn();
const onRunExperiment = vi.fn<(request: ExperimentRequest) => void>();

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  localStorage.setItem(reviewedPapersKey, JSON.stringify([paper]));
  forgetReviewedPapers();
  paperChecks.forget();
  window.latexdo = { runtime: "desktop", checkArtifactLinks, ...experiment } as never;
  config = ready;
  forgetWaiting();
  search.research.mockImplementation(async (_: unknown, { onProgress }) => {
    onProgress({
      found: [
        { title: "Listening to Programs", url: "https://doi.org/1", about: "2024" },
        { title: "Our code is at https", url: "https://doi.org/2", about: "2020" },
        { title, url: "https://doi.org/3", about: "2025" },
      ],
    });
    return "";
  });
  experiment.openGivenExperimentPaper.mockResolvedValue({
    paperId: "p",
    text: "We train with a learning rate of 0.001 for ten epochs.",
  });
  experiment.fetchExperimentCode.mockResolvedValue({
    commit: "abcdef123",
    files: [{ path: "train.py", size: 1 }],
    documents: [],
  });
  experiment.readExperimentFiles.mockResolvedValue([
    { path: "train.py", text: "lr = 0.01" },
  ]);
  search.ask
    .mockReset()
    .mockResolvedValueOnce(
      '{"claims":[{"claim":"Learning rate","quote":"a learning rate of 0.001"}],"read":["train.py"]}',
    )
    .mockResolvedValueOnce(
      '{"findings":[{"number":1,"verdict":"differs","file":"train.py","code":"lr = 0.01","note":"0.001 and 0.01."}]}',
    );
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
      config={config}
      onOpenSettings={onOpenSettings}
      onShow={vi.fn()}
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
  expect(await screen.findByTitle("https://github.com/a/b")).toBeVisible();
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
  await screen.findByTitle("https://github.com/a/b");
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
  expect(await screen.findByTitle("https://github.com/a/b")).toBeVisible();
  expect(search.openAlex).not.toHaveBeenCalled();
});

it("checks the paper against the code someone names, then runs it", async () => {
  render(<Pane />);
  await screen.findByTitle("https://github.com/a/b");
  const link = screen.getByRole("textbox", { name: "Link to the code" });
  expect(link).toHaveValue("https://github.com/a/b");
  // Nothing of the paper goes to an AI before it is asked for.
  expect(search.ask).not.toHaveBeenCalled();
  fireEvent.change(link, { target: { value: " https://github.com/c/d " } });
  fireEvent.click(screen.getByRole("button", { name: "Check the paper" }));
  const compared = await screen.findByRole("region", { name: "Paper and code" });
  expect(compared).toHaveTextContent("1 different");
  expect(compared).toHaveTextContent("lr = 0.01");
  expect(experiment.fetchExperimentCode).toHaveBeenCalledWith(
    "p",
    "https://github.com/c/d",
  );
  const close = screen.getByRole("region", { name: "Close work" });
  expect(close).toHaveTextContent("Title not in the paper · 2024");
  expect(close).toHaveTextContent("Cited · 2020");
  expect(close).not.toHaveTextContent(title);
  await waitFor(() => expect(onRunExperiment).toHaveBeenCalled());
  expect(onRunExperiment.mock.calls[0]![0]).toMatchObject({
    repository: "https://github.com/c/d",
    start: true,
  });
  expect(experiment.closeExperiment).toHaveBeenCalled();
  expect(codeUser()).toBeNull();
  expect(getWaiting()[0]).toMatchObject({ kind: "check", state: "ready" });

  paperChecks.forget();
  expect(paperChecks.get().a).toMatchObject({
    codeLink: "https://github.com/c/d",
    comparison: { commit: "abcdef123" },
    related: { found: [{ cited: false }, { cited: true }] },
  });
});

it("says what went wrong with the code, and keeps the rest", async () => {
  experiment.fetchExperimentCode.mockRejectedValue(
    new Error("Error invoking remote method 'x': Error: It is private."),
  );
  render(<Pane />);
  await screen.findByTitle("https://github.com/a/b");
  fireEvent.click(screen.getByRole("button", { name: "Check the paper" }));
  expect(await screen.findByText("It is private.")).toBeVisible();
  expect(await screen.findByRole("region", { name: "Close work" })).toBeVisible();
  await waitFor(() => expect(getWaiting()[0]!.state).toBe("failed"));
  expect(onRunExperiment).not.toHaveBeenCalled();
  expect(codeUser()).toBeNull();
});

it("stops when asked, waits for an open experiment, and needs an AI", async () => {
  experiment.fetchExperimentCode.mockReturnValue(new Promise(() => {}));
  const { unmount } = render(<Pane />);
  await screen.findByTitle("https://github.com/a/b");
  const giveBack = takeCode("experiment")!;
  fireEvent.click(screen.getByRole("button", { name: "Check the paper" }));
  expect(screen.getByRole("alert")).toHaveTextContent("Close the experiment");
  giveBack();
  fireEvent.click(screen.getByRole("button", { name: "Check the paper" }));
  await waitFor(() => expect(experiment.fetchExperimentCode).toHaveBeenCalled());
  fireEvent.click(screen.getByRole("button", { name: "Stop" }));
  expect(codeUser()).toBeNull();
  expect(getWaiting()).toEqual([]);
  unmount();

  config = { ...ready, provider: "off" };
  render(<Pane />);
  fireEvent.click(screen.getByRole("button", { name: "Set up AI" }));
  expect(onOpenSettings).toHaveBeenCalled();
});

it("does not take a gist for a repository", async () => {
  search.text.mockResolvedValue({
    pages: ["See gist.github.com/ada/0e22b06f and github.com/a/b."],
    links: ["https://gist.github.com/ada/0e22b06f"],
  });
  render(<Pane />);
  expect(await screen.findByTitle("https://github.com/a/b")).toBeVisible();
  expect(checkArtifactLinks).toHaveBeenCalledWith(["https://github.com/a/b"]);
});
