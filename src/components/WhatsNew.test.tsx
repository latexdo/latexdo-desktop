import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WhatsNewResult } from "../types";
import { WhatsNew } from "./WhatsNew";
import { whatsNewTourSlideMs } from "./WhatsNewTour";

const result = (extra: Partial<WhatsNewResult> = {}): WhatsNewResult => ({
  fromVersion: "1.0.0",
  toVersion: "2.0.0",
  currentCommit: null,
  releases: [],
  shouldPresent: true,
  notesAvailable: false,
  buildChanges: [],
  buildChangesSinceUpdate: false,
  ...extra,
});

function open(extra?: Partial<WhatsNewResult>) {
  const onClose = vi.fn();
  render(
    <WhatsNew result={result(extra)} onClose={onClose} onViewFullNotes={vi.fn()} />,
  );
  return onClose;
}
const title = () => screen.getByRole("heading", { level: 2 }).textContent;

describe("What's New", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("tells people coming from version 1 that it is retired, and can be skipped", () => {
    const onClose = open();
    expect(title()).toBe("Welcome to LatexDo 2.0.");
    expect(screen.getByText(/Version 1\.0\.0 is retired/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("moves on by itself, waits under the pointer and stops when used", () => {
    open();
    const next = () => act(() => void vi.advanceTimersByTime(whatsNewTourSlideMs));
    next();
    expect(title()).toBe("All your papers, in one place.");
    fireEvent.mouseEnter(screen.getByRole("dialog"));
    next();
    expect(title()).toBe("All your papers, in one place.");
    fireEvent.mouseLeave(screen.getByRole("dialog"));
    next();
    expect(title()).toBe("Drag, drop, sorted.");
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    next();
    expect(title()).toBe("All your papers, in one place.");
  });

  it("ends on the last slide", () => {
    const onClose = open();
    const back = screen.getByRole("button", { name: "Back" });
    expect(back).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /^7 of 7/ }));
    expect(title()).toBe("Steadier checks, fewer false alarms.");
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(title()).toBe("Steadier checks, fewer false alarms.");
    fireEvent.click(back);
    expect(title()).toBe("Numbers that follow your results.");
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.click(screen.getByRole("button", { name: "Start writing" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("keeps the keyboard inside", () => {
    open();
    const buttons = screen
      .getAllByRole("button")
      .filter((button) => !(button as HTMLButtonElement).disabled);
    expect(screen.getByRole("button", { name: "Next" })).toHaveFocus();
    fireEvent.keyDown(window, { key: "Tab" });
    expect(buttons[0]).toHaveFocus();
    fireEvent.keyDown(window, { key: "Tab", shiftKey: true });
    expect(buttons.at(-1)).toHaveFocus();
  });

  it("stands still when the system asks for less motion", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    open();
    act(() => void vi.advanceTimersByTime(whatsNewTourSlideMs * 2));
    expect(title()).toBe("Welcome to LatexDo 2.0.");
  });

  it("leads to the complete list", () => {
    open();
    fireEvent.click(screen.getByRole("button", { name: "See all changes" }));
    expect(
      screen.getByRole("dialog", { name: /new in LatexDo 2\.0\.0/ }),
    ).toBeVisible();
  });

  it("shows the list for later updates, and the slides again from the menu", () => {
    open({ fromVersion: "2.0.0" });
    expect(
      screen.getByRole("dialog", { name: /new in LatexDo 2\.0\.0/ }),
    ).toBeVisible();
    cleanup();
    open({ fromVersion: "2.0.0", shouldPresent: false });
    expect(title()).toBe("Welcome to LatexDo 2.0.");
  });

  it("does not mention version 1 to people who never had it", () => {
    open({ fromVersion: null, shouldPresent: false });
    expect(title()).toBe("Welcome to LatexDo 2.0.");
    expect(screen.queryByText(/retired/)).toBeNull();
  });
});
