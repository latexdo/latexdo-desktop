import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { UpdateDownloadProgress } from "../types";
import { UpdateScreen } from "./UpdateScreen";

type Listener = (progress: UpdateDownloadProgress) => void;

function installBridge() {
  let listener: Listener | null = null;
  (window as unknown as { latexdo: unknown }).latexdo = {
    onUpdateProgress: vi.fn((callback: Listener) => {
      listener = callback;
      return () => {
        listener = null;
      };
    }),
  };
  return (progress: Partial<UpdateDownloadProgress>) =>
    act(() =>
      listener?.({
        status: "installing",
        currentVersion: "0.3.0",
        latestVersion: "0.3.1",
        fileName: null,
        fileLabel: null,
        transferredBytes: 1,
        totalBytes: 1,
        percent: 100,
        ...progress,
      }),
    );
}

afterEach(() => {
  delete (window as unknown as { latexdo?: unknown }).latexdo;
});

describe("UpdateScreen", () => {
  it("stays hidden until the main process is about to quit", () => {
    const emit = installBridge();
    render(<UpdateScreen />);
    emit({ status: "downloading" });
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("fills its bar until LatexDo closes, without counting seconds", () => {
    const emit = installBridge();
    render(<UpdateScreen />);
    emit({ restartInSeconds: 5 });
    const dialog = screen.getByRole("alertdialog", {
      name: "Updating to LatexDo 0.3.1",
    });
    const bar = screen.getByRole("progressbar", { name: "Update progress" });
    expect(bar).toHaveAttribute("aria-valuenow", "0");
    expect(dialog).toHaveTextContent("Getting ready…");
    expect(dialog).toHaveTextContent(/open files are saved for you/);
    expect(dialog).toHaveTextContent(/opens again by itself/);
    expect(dialog).not.toHaveTextContent(/second/);
    emit({ restartInSeconds: 1 });
    expect(bar).toHaveAttribute("aria-valuenow", "80");
    emit({ restartInSeconds: 0 });
    expect(bar).toHaveAttribute("aria-valuenow", "100");
    expect(dialog).toHaveTextContent("Saving your files and closing…");
  });

  it("goes away when LatexDo stays open, and names no version when unknown", () => {
    const emit = installBridge();
    render(<UpdateScreen />);
    for (const status of ["error", "failed"] as const) {
      emit({ restartInSeconds: 0, latestVersion: null });
      expect(
        screen.getByRole("alertdialog", { name: "Updating LatexDo" }),
      ).toBeInTheDocument();
      emit({ status });
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    }
  });

  it("keeps typing away from the hidden editor, then gives the focus back", () => {
    const emit = installBridge();
    const typed = vi.fn();
    render(
      <>
        <textarea aria-label="Editor" onKeyDown={typed} />
        <UpdateScreen />
      </>,
    );
    const editor = screen.getByLabelText("Editor");
    editor.focus();
    emit({ restartInSeconds: 5 });
    expect(screen.getByRole("alertdialog")).toHaveFocus();
    fireEvent.keyDown(editor, { key: "a" });
    expect(typed).not.toHaveBeenCalled();
    // Tab cannot leave the screen; menu shortcuts are left alone.
    expect(fireEvent.keyDown(document.activeElement!, { key: "Tab" })).toBe(false);
    expect(
      fireEvent.keyDown(document.activeElement!, { key: "q", metaKey: true }),
    ).toBe(true);
    emit({ status: "error" });
    expect(editor).toHaveFocus();
    fireEvent.keyDown(editor, { key: "a" });
    expect(typed).toHaveBeenCalledOnce();
  });
});
