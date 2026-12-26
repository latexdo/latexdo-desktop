import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LinkedResult } from "../../electron/linkedResults";
import { LinkedResultsDialog } from "./LinkedResultsDialog";

const api = {
  runLinkedResults: vi.fn(),
  cancelLinkedResultsRun: vi.fn(),
  acceptLinkedResults: vi.fn(),
};
const result = (name: string, status: LinkedResult["status"]): LinkedResult => ({
  name,
  value: "94.2",
  inputs: ["eval.py"],
  command: "python3 'eval.py'",
  status,
  affectedInputs: ["eval.py"],
});
const button = (name: string) => screen.getByRole("button", { name });

function open() {
  const onClose = vi.fn();
  const onAccepted = vi.fn();
  render(
    <LinkedResultsDialog
      projectId="p"
      rootFile="main.tex"
      results={[result("acc", "outdated"), result("f1", "current")]}
      onClose={onClose}
      onAccepted={onAccepted}
    />,
  );
  return { onClose, onAccepted };
}

beforeEach(() => {
  vi.resetAllMocks();
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
  window.latexdo = api as unknown as typeof window.latexdo;
});
afterEach(cleanup);

describe("updating linked results", () => {
  it("runs the outdated results and accepts only the checked values", async () => {
    api.runLinkedResults.mockResolvedValue({
      status: "review",
      runId: "r1",
      proposals: [
        { name: "acc", oldValue: "94.2", newValue: "95.1" },
        { name: "f1", oldValue: "0.9", newValue: "0.8" },
        { name: "extra", newValue: "3" },
      ],
      ignored: ["other"],
    });
    api.acceptLinkedResults.mockResolvedValue({});
    const { onAccepted } = open();
    fireEvent.click(button("Run…"));
    await screen.findByText("95.1");
    expect(api.runLinkedResults).toHaveBeenCalledWith("p", "main.tex", ["acc"]);
    expect(screen.getByText(/other/)).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox", { name: "f1" }));
    fireEvent.click(button("Accept and Compile"));
    await vi.waitFor(() => expect(onAccepted).toHaveBeenCalled());
    expect(api.acceptLinkedResults).toHaveBeenCalledWith("p", "main.tex", "r1", [
      "acc",
    ]);
  });

  it("shows why a script failed and lets the author go back", async () => {
    api.runLinkedResults.mockResolvedValue({
      status: "failed",
      message: "It broke.",
      output: "Traceback",
    });
    open();
    fireEvent.click(button("Run…"));
    expect((await screen.findByRole("alert")).textContent).toContain("It broke.");
    expect(screen.getByText("Traceback")).toBeTruthy();
    fireEvent.click(button("Back"));
    expect(button("Run…")).toBeTruthy();
  });

  it("stays open while a script runs, and can stop it", async () => {
    let finish!: (value: unknown) => void;
    api.runLinkedResults.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    api.cancelLinkedResultsRun.mockResolvedValue(true);
    const { onClose } = open();
    fireEvent.click(button("Run…"));
    fireEvent(
      screen.getByRole("dialog"),
      new Event("cancel", { bubbles: false, cancelable: true }),
    );
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(button("Stop"));
    expect(api.cancelLinkedResultsRun).toHaveBeenCalledWith("p", "main.tex");
    finish({ status: "cancelled" });
    expect(await screen.findByRole("button", { name: "Run…" })).toBeTruthy();
  });
});
