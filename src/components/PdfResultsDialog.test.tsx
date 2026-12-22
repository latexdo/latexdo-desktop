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

it("compares the PDF's values and files with the open folder", () => {
  const onClose = vi.fn();
  render(
    <PdfResultsDialog
      report={{
        fileName: "paper.pdf",
        inspectionId: "i",
        reproducible: false,
        repository: "https://example.org/code",
        problems: ["Something is off."],
        results: [
          {
            name: "acc",
            value: "94.2",
            localValue: "90",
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
    />,
  );
  expect(screen.getByRole("heading").textContent).toBe("Results in paper.pdf");
  for (const text of [
    "https://example.org/code",
    "Something is off.",
    "90 (different)",
    "Recorded 2026-12-22",
    /0123456789, with uncommitted/,
    /edited after/,
    "different file",
    "Never recorded",
  ]) {
    expect(screen.getByText(text)).toBeTruthy();
  }
  expect(screen.queryByRole("button", { name: /Reproduce/ })).toBeNull();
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
        results: [],
      }}
      onClose={onClose}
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
