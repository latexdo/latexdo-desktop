import { cleanup, fireEvent, render, screen } from "@testing-library/react";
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
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(onClose).toHaveBeenCalled();
});
