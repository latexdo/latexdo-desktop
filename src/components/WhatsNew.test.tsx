import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { WhatsNewResult } from "../types";
import { WhatsNew } from "./WhatsNew";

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
const highlights = () =>
  screen.queryByRole("dialog", { name: "What’s New in LatexDo 2.0" });
const list = () => screen.queryByRole("dialog", { name: /new in LatexDo 2\.0\.0/ });
const kept = () => screen.queryByText("Your projects and settings have not changed.");

describe("What's New", () => {
  it("presents a new major version in one window, closed by Continue or Escape", () => {
    const onClose = open();
    expect(highlights()).toBeVisible();
    expect(screen.getAllByRole("listitem")).toHaveLength(4);
    expect(kept()).toBeVisible();
    const button = screen.getByRole("button", { name: "Continue" });
    expect(button).toHaveFocus();
    fireEvent.click(button);
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("keeps the keyboard inside and gives the focus back", () => {
    const before = document.body.appendChild(document.createElement("button"));
    before.focus();
    open();
    const [first, last] = screen
      .getAllByRole("button")
      .filter((button) => button !== before);
    fireEvent.keyDown(window, { key: "Tab" });
    expect(last).toHaveFocus();
    fireEvent.keyDown(window, { key: "Tab" });
    expect(first).toHaveFocus();
    fireEvent.keyDown(window, { key: "Tab", shiftKey: true });
    expect(last).toHaveFocus();
    cleanup();
    expect(before).toHaveFocus();
    before.remove();
  });

  it("leads to the complete list", () => {
    open();
    fireEvent.click(screen.getByRole("button", { name: "See all changes" }));
    expect(list()).toBeVisible();
    expect(highlights()).toBeNull();
  });

  it("shows the list for later updates, and the highlights again from the menu", () => {
    open({ fromVersion: "2.0.0" });
    expect(list()).toBeVisible();
    cleanup();
    open({ fromVersion: "2.0.0", shouldPresent: false });
    expect(highlights()).toBeVisible();
  });

  it("speaks of kept projects only after an update from version 1", () => {
    open({ fromVersion: null, shouldPresent: false });
    expect(highlights()).toBeVisible();
    expect(kept()).toBeNull();
  });
});
