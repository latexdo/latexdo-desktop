import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ExperimentProgress } from "../../../electron/paperExperiment";
import { defaultAiConfig } from "../ai/aiConfig";
import { askAssistant } from "./askAssistant";
import { codeUser, takeCode } from "./inUse";
import { formatElapsed, PaperExperimentPanel } from "./PaperExperimentPanel";

vi.mock("./askAssistant", () => ({
  askAssistant: vi.fn(),
  newExperimentRequestId: () => "id",
}));

const config = {
  ...defaultAiConfig,
  provider: "cloud" as const,
  cloud: { ...defaultAiConfig.cloud, credentialConfigured: true },
};
let progress: (event: ExperimentProgress) => void;
let finishRun: (run: unknown) => void;
const api = {
  openExperimentPaper: vi.fn(),
  openGivenExperimentPaper: vi.fn(),
  fetchExperimentCode: vi.fn(),
  readExperimentFiles: vi.fn(),
  runExperiment: vi.fn(),
  cancelExperiment: vi.fn(async () => true),
  closeExperiment: vi.fn(async () => undefined),
  onExperimentProgress: vi.fn((callback: typeof progress) => {
    progress = callback;
    return () => {};
  }),
};
const click = (name: string) =>
  act(async () => void fireEvent.click(screen.getByRole("button", { name })));

beforeEach(() => {
  vi.clearAllMocks();
  window.latexdo = api as unknown as typeof window.latexdo;
  api.openExperimentPaper.mockResolvedValue({
    paperId: "p",
    fileName: "arXiv 2401.00001",
    text: "Accuracy is 94.2%.",
    repositories: ["https://github.com/a/b"],
  });
  api.fetchExperimentCode.mockResolvedValue({
    commit: "c",
    files: [],
    truncated: false,
    documents: [],
    platform: "linux/arm64",
  });
  api.runExperiment.mockImplementation(
    () => new Promise((resolve) => (finishRun = resolve)),
  );
  vi.mocked(askAssistant).mockResolvedValueOnce(
    JSON.stringify({
      plan: {
        summary: "Evaluates it.",
        scope: "reduced",
        scopeNote: "One seed.",
        dockerfile: "FROM a",
        command: "python eval.py",
        checks: [{ name: "accuracy", reported: "94.2%" }],
      },
    }),
  );
});
afterEach(cleanup);

async function start() {
  const onClose = vi.fn();
  render(
    <PaperExperimentPanel
      aiConfig={config}
      onOpenAiSettings={vi.fn()}
      onClose={onClose}
    />,
  );
  fireEvent.change(screen.getByLabelText("arXiv link"), {
    target: { value: "2401.00001" },
  });
  await click("Get Paper");
  await click("Start");
  return onClose;
}

it("shows each step, the log and the comparison", async () => {
  const onClose = await start();
  expect(api.openExperimentPaper).toHaveBeenCalledWith("2401.00001");
  expect(screen.getByText(/approve the plan/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Close" })).toBeNull();

  act(() => progress({ kind: "phase", phase: "run" }));
  act(() => progress({ kind: "log", text: "acc 0.942\n" }));
  expect(screen.getByRole("status").textContent).toBe(
    "Step 5 of 6: Run the experiment",
  );
  expect(screen.getByLabelText("Log").textContent).toContain("acc 0.942");
  expect(screen.getByText(/Smaller than the paper's own/).textContent).toContain(
    "One seed.",
  );
  await click("Hide details");
  expect(screen.queryByLabelText("Log")).toBeNull();
  expect(screen.getByRole("status").textContent).toContain("Step 5");

  vi.mocked(askAssistant).mockResolvedValueOnce(
    '{"values": [{"name": "accuracy", "value": "0.942", "line": "acc 0.942"}]}',
  );
  await act(async () => finishRun({ status: "done", output: "acc 0.942\n" }));
  expect(screen.getByRole("status").textContent).toBe("Finished");
  expect(screen.getByRole("cell", { name: "0.942" })).toBeTruthy();
  expect(screen.getByRole("cell", { name: "Same" })).toBeTruthy();
  await click("Close");
  expect(onClose).toHaveBeenCalled();
});

it("stops, and explains a failure at its step", async () => {
  await start();
  await click("Stop");
  expect(api.cancelExperiment).toHaveBeenCalled();
  await act(async () => finishRun({ status: "cancelled" }));
  expect(screen.getByRole("button", { name: "Start" })).toBeTruthy();

  api.fetchExperimentCode.mockRejectedValueOnce(
    new Error(
      "Error invoking remote method 'experiment:fetch-code': Error: It is private.",
    ),
  );
  await click("Start");
  expect(screen.getByRole("alert").textContent).toBe("It is private.");
  cleanup();
  expect(api.closeExperiment).toHaveBeenCalled();
});

it("asks for AI to be set up", async () => {
  const onOpenAiSettings = vi.fn();
  render(
    <PaperExperimentPanel
      aiConfig={{ ...config, provider: "off" }}
      onOpenAiSettings={onOpenAiSettings}
      onClose={vi.fn()}
    />,
  );
  await click("Choose a PDF…");
  expect(api.openExperimentPaper).toHaveBeenCalledWith(null);
  expect(
    (screen.getByRole("button", { name: "Start" }) as HTMLButtonElement).disabled,
  ).toBe(true);
  await click("Set Up AI");
  expect(onOpenAiSettings).toHaveBeenCalled();
});

it("formats times", () => {
  expect(formatElapsed(65_000)).toBe("1:05");
  expect(formatElapsed(3_725_000)).toBe("1:02:05");
});

it("runs a paper that is open already, and tells what came of it", async () => {
  api.openGivenExperimentPaper.mockResolvedValue({
    paperId: "g",
    fileName: "mine.pdf",
    text: "Accuracy is 94.2%.",
    repositories: ["https://github.com/a/b"],
  });
  const given = {
    fileName: "mine.pdf",
    data: new Uint8Array([1]),
    onOutcome: vi.fn(),
  };
  render(
    <PaperExperimentPanel
      aiConfig={config}
      given={given}
      onOpenAiSettings={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  expect((await screen.findAllByText("mine.pdf")).length).toBeGreaterThan(0);
  expect(api.openGivenExperimentPaper).toHaveBeenCalledWith("mine.pdf", given.data);
  // Nothing runs before the person starts it.
  expect(api.fetchExperimentCode).not.toHaveBeenCalled();
  await click("Start");
  vi.mocked(askAssistant).mockResolvedValueOnce(
    JSON.stringify({
      values: [{ name: "accuracy", measured: "94.2%", evidence: "accuracy 94.2%" }],
    }),
  );
  await act(async () => finishRun({ status: "done", output: "accuracy 94.2%" }));
  expect(given.onOutcome).toHaveBeenCalledTimes(1);
  expect(given.onOutcome.mock.calls[0]![0].plan.scope).toBe("reduced");
});

it("begins at once with the code someone named, when no other reads it", async () => {
  const given = {
    fileName: "a.pdf",
    data: new Uint8Array([1]),
    repository: "https://github.com/c/d",
    start: true,
    onOutcome: vi.fn(),
  };
  api.openGivenExperimentPaper.mockResolvedValue({
    paperId: "p",
    fileName: "a.pdf",
    text: "Accuracy is 94.2%.",
    repositories: ["https://github.com/a/b"],
  });
  const panel = (
    <PaperExperimentPanel
      aiConfig={config}
      given={given}
      onOpenAiSettings={vi.fn()}
      onClose={vi.fn()}
    />
  );
  const giveBack = takeCode("checker")!;
  render(panel);
  expect((await screen.findByRole("alert")).textContent).toContain("Checker");
  cleanup();
  expect(api.closeExperiment).not.toHaveBeenCalled();
  giveBack();
  await act(async () => void render(panel));
  expect(api.fetchExperimentCode).toHaveBeenCalledWith("p", "https://github.com/c/d");
  cleanup();
  expect(codeUser()).toBeNull();
});
