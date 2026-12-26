import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PdfResultsDialog } from "./PdfResultsDialog";

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
});
afterEach(cleanup);

it("compares, saves baselines and opens the paper", async () => {
  const onClose = vi.fn();
  const onOpenPaper = vi.fn().mockResolvedValue(undefined);
  const onUseBaselines = vi.fn().mockRejectedValue(new Error("Save it first."));
  const opened = { project: { id: "p" }, found: true };
  const openPaperFromPdf = vi
    .fn()
    .mockResolvedValueOnce(null)
    .mockResolvedValue(opened);
  window.latexdo = { openPaperFromPdf } as unknown as typeof window.latexdo;
  render(
    <PdfResultsDialog
      report={{
        fileName: "paper.pdf",
        inspectionId: "i",
        reproducible: false,
        repository: "https://example.org/code",
        problems: ["Something is off."],
        local: [
          { name: "acc", value: "90" },
          { name: "ours", value: "95" },
        ],
        results: [
          {
            name: "acc",
            value: "94.2",
            recordedAt: "2026-12-22T10:00:00.000Z",
            commit: "0123456789abcdef",
            uncommittedChanges: true,
            changedAfterRecording: true,
            inputs: [{ path: "a.csv", match: "different" }],
          },
          { name: "bare", value: "1", changedAfterRecording: false, inputs: [] },
        ],
      }}
      onClose={onClose}
      onUseBaselines={onUseBaselines}
      onOpenPaper={onOpenPaper}
    />,
  );
  expect(screen.getByRole("heading").textContent).toBe("Results in paper.pdf");
  for (const text of [
    "https://example.org/code",
    "Something is off.",
    "90 (-4.2)",
    "Recorded 2026-12-22",
    /0123456789, with uncommitted/,
    /edited after/,
    "different file",
    "Never recorded",
  ]) {
    expect(screen.getByText(text)).toBeTruthy();
  }
  expect(screen.queryByRole("button", { name: /Reproduce/ })).toBeNull();
  fireEvent.change(screen.getByLabelText("Compare acc with"), {
    target: { value: "ours" },
  });
  expect(screen.getByText("95 (+0.8)")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Use as Baselines" }));
  expect(await screen.findByText("Save it first.")).toBeTruthy();
  expect(onUseBaselines).toHaveBeenCalledWith([{ result: "acc", compareWith: "ours" }]);

  const edit = () => screen.findByRole("button", { name: "Edit This Paper…" });
  fireEvent.click(await edit());
  fireEvent.click(await edit());
  await vi.waitFor(() => expect(onOpenPaper).toHaveBeenCalledWith(opened));
  expect(onOpenPaper).toHaveBeenCalledTimes(1);
  await edit();
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(onClose).toHaveBeenCalled();
});

it("reproduces the paper, shows progress and compares the values", async () => {
  let progress!: (message: string) => void;
  let finish!: (outcome: unknown) => void;
  const unsubscribe = vi.fn();
  const api = {
    onReproductionProgress: vi.fn((callback: typeof progress) => {
      progress = callback;
      return unsubscribe;
    }),
    reproducePdfResults: vi
      .fn()
      .mockRejectedValueOnce(new Error("Docker is not running."))
      .mockReturnValueOnce(new Promise((resolve) => (finish = resolve))),
    cancelReproduction: vi.fn().mockResolvedValue(true),
  };
  window.latexdo = api as unknown as typeof window.latexdo;
  const onClose = vi.fn();
  render(
    <PdfResultsDialog
      report={{
        fileName: "paper.pdf",
        inspectionId: "i",
        reproducible: true,
        problems: [],
        local: [],
        results: [],
      }}
      onClose={onClose}
      onUseBaselines={vi.fn()}
      onOpenPaper={vi.fn()}
    />,
  );
  const start = () =>
    fireEvent.click(screen.getByRole("button", { name: "Reproduce in Docker…" }));
  start();
  expect((await screen.findByRole("alert")).textContent).toBe("Docker is not running.");

  start();
  act(() => progress("Running eval"));
  expect(screen.getByRole("status").textContent).toBe("Running eval");
  fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Stop" }));
  expect(api.cancelReproduction).toHaveBeenCalled();

  finish({
    status: "done",
    output: "log",
    results: [
      {
        name: "acc",
        reported: "94.2",
        reproduced: "94.5",
        verdict: "close",
        differentInputs: ["a.csv"],
      },
      {
        name: "f1",
        reported: "1",
        verdict: "failed",
        detail: "It broke.",
        differentInputs: [],
      },
    ],
  });
  for (const text of ["94.5", "Close, within 1%", /a\.csv/, "It broke.", "log"]) {
    expect(await screen.findByText(text)).toBeTruthy();
  }
  expect(api.reproducePdfResults).toHaveBeenLastCalledWith("i");
  expect(unsubscribe).toHaveBeenCalledTimes(2);
});
