import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WritersRule, writersRules } from "./WritersRule";

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(Math, "random").mockReturnValue(0);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const rule = () => screen.getByTitle("Another rule");
const written = () => rule().querySelector(":scope > span")!.firstChild!.textContent;
const pass = (times: number) => {
  for (let i = 0; i < times; i++) act(() => vi.runOnlyPendingTimers());
};

it("writes a rule, leaves it to be read, and goes on to the next", () => {
  render(<WritersRule />);
  pass(5);
  expect(written()).toBe(writersRules[0].slice(0, 5));
  pass(writersRules[0].length - 5);
  expect(written()).toBe(writersRules[0]);
  act(() => vi.advanceTimersByTime(4000));
  expect(written()).toBe(writersRules[0]);
  pass(writersRules[0].length + 2 + writersRules[1].length);
  expect(written()).toBe(writersRules[1]);
});

it("keeps still for who wants no motion, and changes on a click", () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  render(<WritersRule />);
  expect(written()).toBe(writersRules[0]);
  act(() => vi.advanceTimersByTime(60_000));
  expect(written()).toBe(writersRules[0]);
  for (let i = 1; i <= writersRules.length; i++) fireEvent.click(rule());
  expect(written()).toBe(writersRules[0]);
});

it("waits for a slow reader: at the rule, and when it is paused", () => {
  render(<WritersRule />);
  pass(writersRules[0].length);
  fireEvent.pointerEnter(rule());
  act(() => vi.advanceTimersByTime(60_000));
  expect(written()).toBe(writersRules[0]);
  fireEvent.pointerLeave(rule());
  pass(5);
  expect(written()).not.toBe(writersRules[0]);

  fireEvent.click(screen.getByRole("button", { name: "Pause the rules" }));
  expect(written()).toBe(writersRules[0]);
  act(() => vi.advanceTimersByTime(60_000));
  expect(written()).toBe(writersRules[0]);
  fireEvent.click(screen.getByRole("button", { name: "Go on with the rules" }));
  pass(writersRules[0].length + 2 + writersRules[1].length);
  expect(written()).toBe(writersRules[1]);
});
