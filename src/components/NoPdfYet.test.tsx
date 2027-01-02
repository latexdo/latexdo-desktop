import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { NoPdfYet } from "./NoPdfYet";

afterEach(() => vi.unstubAllGlobals());

function show(shortcuts: object[], failed = false) {
  vi.stubGlobal("latexdo", { getMenuShortcuts: async () => shortcuts });
  const actions = { onCompile: vi.fn(), onShowProblems: vi.fn() };
  render(<NoPdfYet failed={failed} canCompile {...actions} />);
  return actions;
}

it("makes the PDF, and shows the keys the person chose for it", async () => {
  const { onCompile } = show([{ id: "build.compile", keys: "⌘R" }]);
  expect(await screen.findByText("⌘R")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Make PDF" }));
  expect(onCompile).toHaveBeenCalledOnce();
});

it("shows the keys for saving in the browser, which has no menu", async () => {
  show([]);
  expect(await screen.findByText(/^(⌘|Ctrl\+)S$/)).toBeVisible();
});

it("leads to the problems when the PDF could not be made", () => {
  const { onCompile, onShowProblems } = show([], true);
  fireEvent.click(screen.getByRole("button", { name: "Show Problems" }));
  expect(onShowProblems).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: "Try Again" }));
  expect(onCompile).toHaveBeenCalledOnce();
});
