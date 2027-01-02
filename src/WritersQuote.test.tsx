import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WritersQuote } from "./WritersQuote";
import { writersQuotes } from "./writersQuotes";

const texts = writersQuotes.map(({ text }) => text);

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

const quote = () => document.querySelector<HTMLElement>(".writers-quote")!;
const written = () => quote().querySelector(":scope > span")!.firstChild!.textContent;
const pass = (times: number) => {
  for (let i = 0; i < times; i++) act(() => vi.runOnlyPendingTimers());
};

it("writes a quote, leaves it to be read, and goes on to the next", () => {
  render(<WritersQuote />);
  pass(5);
  expect(written()).toBe(texts[0].slice(0, 5));
  pass(texts[0].length - 5);
  expect(written()).toBe(texts[0]);
  act(() => vi.advanceTimersByTime(4000));
  expect(written()).toBe(texts[0]);
  pass(texts[0].length + 2 + texts[1].length);
  expect(written()).toBe(texts[1]);
});

it("keeps still for who wants no motion, and changes on a click", () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  render(<WritersQuote />);
  expect(written()).toBe(texts[0]);
  act(() => vi.advanceTimersByTime(60_000));
  expect(written()).toBe(texts[0]);
  for (let i = 1; i <= texts.length; i++) fireEvent.click(quote());
  expect(written()).toBe(texts[0]);
});

it("waits for a slow reader: at the quote, and when it is paused", () => {
  render(<WritersQuote />);
  pass(texts[0].length);
  fireEvent.pointerEnter(quote());
  act(() => vi.advanceTimersByTime(60_000));
  expect(written()).toBe(texts[0]);
  fireEvent.pointerLeave(quote());
  pass(5);
  expect(written()).not.toBe(texts[0]);

  fireEvent.click(screen.getByRole("button", { name: "Pause the quotes" }));
  expect(written()).toBe(texts[0]);
  act(() => vi.advanceTimersByTime(60_000));
  expect(written()).toBe(texts[0]);
  fireEvent.click(screen.getByRole("button", { name: "Go on with the quotes" }));
  pass(texts[0].length + 2 + texts[1].length);
  expect(written()).toBe(texts[1]);
});

it("has a hundred quotes, each once, short, and with where it is from", () => {
  expect(texts.length).toBeGreaterThanOrEqual(100);
  expect(new Set(texts).size).toBe(texts.length);
  for (const { text, by, from } of writersQuotes) {
    expect(text.length).toBeGreaterThan(10);
    expect(text.length).toBeLessThanOrEqual(125);
    expect(by && from).toBeTruthy();
  }
  render(<WritersQuote />);
  expect(screen.getByText(writersQuotes[0]!.by)).toBeVisible();
});
