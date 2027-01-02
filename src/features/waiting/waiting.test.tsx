import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NotificationCenter } from "../../components/NotificationCenter";
import {
  forgetEnvironment,
  getEnvironment,
  setEnvironment,
} from "../environments/environment";
import { saveNotificationMode } from "../notifications/notifications";
import { forgetReviewedPapers } from "../reviewing/reviewedPapers";
import { news } from "../wellbeing/news";
import { forgetWaiting, getWaiting, startWaiting, usualTime } from "./waiting";

const minute = 60_000;
const show = vi.fn();
const begin = () =>
  startWaiting({
    kind: "research",
    model: "m",
    onThisComputer: false,
    about: "Does sleep help?",
    show,
  });

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  forgetWaiting();
  forgetEnvironment();
  forgetReviewedPapers();
  news.forget();
  saveNotificationMode("reviewing");
  setEnvironment("ai");
  show.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("tells the time left, offers a coffee, and says when it is ready", () => {
  render(<NotificationCenter />);
  let task!: ReturnType<typeof begin>;
  act(() => void (task = begin()));
  const card = screen.getByRole("group", { name: "Deep research" });
  expect(card).toHaveTextContent("About 5 min left. Time for a coffee.");
  act(() => task.note("3 searches"));
  expect(card).toHaveTextContent("3 searches");

  // The popup goes; the time stays beside the bell.
  act(() => vi.advanceTimersByTime(21_000));
  expect(screen.queryByRole("group", { name: "Deep research" })).toBeNull();
  expect(
    screen.getByRole("button", { name: /^Deep research, About/ }),
  ).toHaveTextContent("5 min");
  act(() => vi.advanceTimersByTime(6 * minute));
  expect(
    screen.getByRole("button", { name: /Longer than usual, still working/ }),
  ).toBeVisible();

  // Away for long: it still waits.
  act(() => task.end("ready"));
  act(() => vi.advanceTimersByTime(30 * minute));
  expect(screen.getByText("Does sleep help?")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "See" }));
  expect(show).toHaveBeenCalledTimes(1);
  expect(getWaiting()).toEqual([]);
});

it("learns how long it takes here, only from what was finished", () => {
  for (const [took, result] of [
    [9, "ready"],
    [1, "stopped"],
    [2, "failed"],
    [8, "ready"],
    [40, "ready"],
  ] as const) {
    const task = begin();
    vi.advanceTimersByTime(took * minute);
    task.end(result);
    task.end("failed");
  }
  expect(usualTime("research", "m", false)).toBe(9 * minute);
  expect(usualTime("research", "other", true)).toBe(12 * minute);
  // What someone stopped leaves nothing.
  expect(getWaiting().map(({ state }) => state)).toEqual([
    "ready",
    "ready",
    "failed",
    "ready",
  ]);
});

it("proposes only what waits for them, and goes there", () => {
  render(<NotificationCenter />);
  act(() => void begin());
  expect(screen.queryByRole("button", { name: /news/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Write" }));
  expect(getEnvironment()).toBe("write");
  expect(screen.queryByRole("group", { name: "Deep research" })).toBeNull();
});

it("shows no popup in Do Not Disturb, only the time", () => {
  saveNotificationMode("do-not-disturb");
  render(<NotificationCenter />);
  act(() => void begin());
  expect(screen.queryByRole("group", { name: "Deep research" })).toBeNull();
  expect(screen.getByRole("button", { name: /^Deep research, About/ })).toBeVisible();
});

it.each([
  ["reviewing", 1],
  ["writing", 1],
  ["reading", 0],
  ["do-not-disturb", 0],
] as const)("tells the system in %s mode: %i", (mode, times) => {
  const system = Object.assign(vi.fn(), { permission: "granted" });
  vi.stubGlobal("Notification", system);
  vi.spyOn(document, "hasFocus").mockReturnValue(false);
  saveNotificationMode(mode);
  begin().end("ready");
  expect(system).toHaveBeenCalledTimes(times);
});
