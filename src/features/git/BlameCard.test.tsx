import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { BlameCard, pointAtBlame } from "./BlameCard";

const blame = {
  line: 1,
  hash: "a1b2c3d4e5",
  shortHash: "a1b2c3d",
  author: "Ada Lovelace",
  authorTime: new Date().toISOString(),
  summary: "Improve the *preamble*",
};
const place = { left: 10, top: 10, bottom: 30 };
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
const card = () => screen.queryByRole("region", { name: "Last change to this line" });

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it("waits, stays while the mouse is on it, and then goes", () => {
  render(<BlameCard onShowChanges={vi.fn()} />);
  act(() => pointAtBlame({ blame, place }));
  expect(card()).toBeNull();
  wait(300);
  expect(card()).toHaveTextContent("ALAda Lovelacejust now");
  expect(card()).toHaveTextContent("Improve the *preamble*");
  act(() => pointAtBlame(null));
  fireEvent.mouseEnter(card()!);
  wait(1000);
  expect(card()).not.toBeNull();
  fireEvent.mouseLeave(card()!);
  wait(300);
  expect(card()).toBeNull();
});

it("shows the changes, copies the ID, and closes with Escape", async () => {
  const writeText = vi.fn(async () => undefined);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
  const show = vi.fn();
  render(<BlameCard onShowChanges={show} />);
  const open = () => {
    act(() => pointAtBlame({ blame: { ...blame }, place }));
    wait(300);
  };
  open();
  await act(async () => void fireEvent.click(screen.getByText("a1b2c3d")));
  expect(writeText).toHaveBeenCalledWith("a1b2c3d4e5");
  expect(screen.getByText("Copied")).toBeVisible();
  fireEvent.keyDown(window, { key: "Escape" });
  expect(card()).toBeNull();
  open();
  fireEvent.click(screen.getByRole("button", { name: "Show Changes" }));
  expect(show).toHaveBeenCalledWith("a1b2c3d4e5");
  expect(card()).toBeNull();
});

it("says when a line is not committed", () => {
  render(<BlameCard onShowChanges={vi.fn()} />);
  act(() => pointAtBlame({ blame: { ...blame, hash: "0000" }, place }));
  wait(300);
  expect(card()).toHaveTextContent("Not committed yet");
});
