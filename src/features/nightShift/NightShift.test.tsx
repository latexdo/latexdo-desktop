import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { loadPaperSource } from "../../checks/paperSource";
import { defaultAiConfig } from "../ai/aiConfig";
import type { PaperAgentsHost } from "../paperAgents/panelParts";
import { loadNight, saveNight, startNight, type Night, type NightCard } from "./night";
import { NightShiftButton } from "./NightShiftButton";
import { NightShiftPanel } from "./NightShiftPanel";
import { runNightShift, type NightTools } from "./runNightShift";
import { useNightShift } from "./useNightShift";

vi.mock("./runNightShift", () => ({ runNightShift: vi.fn() }));

const api = {
  setNightShift: vi.fn(async () => undefined),
  library: { snapshot: vi.fn(async () => ({ items: [] })) },
  getLinkedResults: vi.fn(async () => ({
    exists: true,
    problems: [],
    results: [
      { name: "acc", command: "python a.py", inputs: ["a.py"], value: "1" },
      { name: "f1", command: "python b.py", inputs: ["b.py"], value: "1" },
    ] as unknown[],
  })),
  acceptLinkedResults: vi.fn(async () => ({})),
  cancelLinkedResultsRun: vi.fn(async () => true),
  openExternalUrl: vi.fn(async () => undefined),
};
const host = {
  projectId: "p",
  aiConfig: { ...defaultAiConfig, provider: "cloud" as const },
  aiProblem: null as string | null,
  bibliography: [],
  knownNames: "",
  readSource: () => loadPaperSource("main.tex", async () => "text"),
  buildPdf: vi.fn(),
  buildPaper: vi.fn(),
  saveAll: vi.fn(async () => undefined),
  openPlace: vi.fn(),
  addReference: vi.fn(async (): Promise<string | null> => "key"),
  openAiSettings: vi.fn(),
  runExperiment: vi.fn(),
  comparePdf: vi.fn(),
} satisfies PaperAgentsHost;
const replaceText = vi.fn(async () => undefined);
const compile = vi.fn(async () => undefined);

function Shift({
  folder = "/paper",
  problem = null,
}: {
  folder?: string;
  problem?: string | null;
}) {
  const own = { ...host, aiProblem: problem };
  const shift = useNightShift({
    host: own,
    aiConfig: own.aiConfig,
    folder,
    rootFile: "main.tex",
    readFile: async () => null,
    replaceText,
    resultsAccepted: async () => undefined,
    compile,
  });
  return (
    <>
      <NightShiftButton shift={shift} />
      {shift.open ? <NightShiftPanel shift={shift} host={own} /> : null}
    </>
  );
}
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const click = (name: string | RegExp) =>
  act(async () => void fireEvent.click(button(name)));
const edit: NightCard = {
  id: "a",
  kind: "edit",
  title: "The cited paper says otherwise",
  text: "It is 94.2%.",
  file: "main.tex",
  line: 4,
  before: "97",
  after: "94.2",
  quote: "we reach 94.2%",
  origin: "arxiv.org",
};
const look: NightCard = {
  id: "b",
  kind: "look",
  title: "Retracted: X",
  text: "Withdrawn.",
};
const results: NightCard = {
  id: "c",
  kind: "results",
  title: "2 results came out differently",
  text: "",
  runId: "r",
  values: [
    { name: "acc", before: "87.3", after: "88.1" },
    { name: "f1", before: "1", after: "2" },
  ],
  same: ["auc"],
};
const morning = (...cards: NightCard[]): Night => ({
  ...startNight(["citations"]),
  status: "done",
  tasks: { citations: { state: "done", note: "", right: 38 } },
  cards,
  gaps: [{ what: "A closed paper", why: "No open text was found." }],
});

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  window.latexdo = api as unknown as typeof window.latexdo;
});
afterEach(cleanup);

it("gives the night its work, and stops it when asked", async () => {
  let tools!: NightTools;
  let finish = () => {};
  vi.mocked(runNightShift).mockImplementation((_tasks, _results, given) => {
    tools = given;
    return new Promise((resolve) => (finish = resolve));
  });
  render(<Shift />);
  await click("Night Shift");
  await click(/Find missing papers/);
  fireEvent.click(screen.getByRole("checkbox", { name: "python b.py" }));
  await click("Start Night Shift");
  await waitFor(() => expect(runNightShift).toHaveBeenCalled());
  expect(vi.mocked(runNightShift).mock.lastCall!.slice(0, 2)).toEqual([
    ["results", "citations"],
    ["acc"],
  ]);
  expect(host.saveAll).toHaveBeenCalled();
  expect(api.setNightShift).toHaveBeenLastCalledWith(true);
  act(() => tools.update((night) => ({ ...night, cards: [edit] })));
  expect(screen.getByText("1 thing for you so far.")).toBeTruthy();

  await click("Stop");
  expect(tools.isStopped()).toBe(true);
  expect(api.cancelLinkedResultsRun).toHaveBeenCalled();
  expect(api.setNightShift).toHaveBeenLastCalledWith(false);
  // What it had found is there, and a late answer changes nothing.
  await act(async () => finish());
  expect(loadNight("/paper")).toMatchObject({
    status: "stopped",
    cards: [{ id: "a" }],
  });
});

it("still has the report after LatexDo was closed in the night", () => {
  saveNight("/paper", { ...startNight(["citations"]), cards: [edit] });
  render(<Shift />);
  expect(button("Night Shift: 1 to go through")).toBeTruthy();
  expect(loadNight("/paper")!.tasks.citations).toMatchObject({ state: "failed" });
});

it("changes the paper only for what is accepted, by button, key or swipe", async () => {
  saveNight("/paper", morning(edit, look, { ...edit, id: "d", before: "d" }));
  render(<Shift />);
  await click(/to go through/);
  expect(replaceText).not.toHaveBeenCalled();
  expect(screen.getByText("38 checks found nothing wrong")).toBeTruthy();
  expect(screen.getByText("1 not confirmed")).toBeTruthy();

  await click("Accept");
  expect(replaceText).toHaveBeenLastCalledWith("main.tex", "97", "94.2");
  await click("Undo last");
  expect(replaceText).toHaveBeenLastCalledWith("main.tex", "94.2", "97");

  const card = () => screen.getByRole("article");
  const key = (name: string) =>
    act(async () => void fireEvent.keyDown(card(), { key: name }));
  await key("ArrowLeft");
  expect(screen.getByText("Retracted: X")).toBeTruthy();
  await key("ArrowRight");
  const swipe = (to: number) =>
    act(async () => {
      fireEvent.pointerDown(card(), { clientX: 300, button: 0 });
      fireEvent.pointerMove(card(), { clientX: to });
      fireEvent.pointerUp(card(), { clientX: to });
    });
  await swipe(340);
  expect(replaceText).toHaveBeenCalledTimes(2);
  await swipe(500);
  expect(replaceText).toHaveBeenLastCalledWith("main.tex", "d", "94.2");
  expect(screen.getByText("All done")).toBeTruthy();
  await click("Build PDF");
  expect(compile).toHaveBeenCalled();
});

it("keeps a card that could not be carried out", async () => {
  replaceText.mockRejectedValueOnce(new Error("This text has changed since."));
  saveNight("/paper", morning(edit));
  render(<Shift />);
  await click(/to go through/);
  await click("Accept");
  expect(screen.getByRole("alert").textContent).toContain("has changed");
  expect(button("Accept")).toBeTruthy();
});

it("takes only the chosen values", async () => {
  saveNight("/paper", morning(results));
  render(<Shift />);
  await click(/to go through/);
  fireEvent.click(screen.getByRole("checkbox", { name: /f1/ }));
  await click("Accept");
  expect(api.acceptLinkedResults).toHaveBeenCalledWith("p", "main.tex", "r", [
    "acc",
    "auc",
  ]);
  expect(screen.queryByRole("button", { name: "Undo last" })).toBeNull();
});

it("offers only what can be done", async () => {
  api.getLinkedResults.mockResolvedValueOnce({
    exists: false,
    problems: [],
    results: [],
  });
  render(<Shift problem="This needs the AI assistant." />);
  await click("Night Shift");
  const off = (name: RegExp) => (button(name) as HTMLButtonElement).disabled;
  expect(off(/Rerun results/)).toBe(true);
  expect(off(/Find missing papers/)).toBe(true);
  expect(off(/Check citations/)).toBe(false);
});

it("keeps the nights of two papers apart", () => {
  saveNight("/paper", morning(edit));
  const { rerender } = render(<Shift />);
  rerender(<Shift folder="/other" />);
  expect(button("Night Shift")).toBeTruthy();
  rerender(<Shift />);
  expect(button("Night Shift: 1 to go through")).toBeTruthy();
});
