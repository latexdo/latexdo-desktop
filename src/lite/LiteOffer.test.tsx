import { fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { describeComputer, isWeak, liteIsOn } from "./lite";
import { LiteOffer, useLiteOffer } from "./LiteOffer";

const computer = (gigabytes: number, cpuCount: number) => ({
  totalRamBytes: gigabytes * 1024 ** 3,
  cpuCount,
});
const reloadWindow = vi.fn(async () => undefined);

beforeEach(() => {
  window.localStorage.clear();
  window.latexdo = { reloadWindow } as never;
});
afterEach(() => {
  vi.clearAllMocks();
});

it.each([
  [2, 2, true],
  [3.8, 4, true],
  [8, 2, true],
  [8, 4, false],
  [16, 2, false],
  [32, 10, false],
  [0, 0, false],
])("%s GB and %s processors: weak is %s", (gigabytes, cpus, weak) => {
  expect(isWeak(computer(gigabytes, cpus))).toBe(weak);
});

it("says what the computer has, rounded as it was sold", () => {
  expect(describeComputer(computer(3.8, 2))).toBe("4 GB of memory and 2 processors");
  expect(describeComputer(computer(2, 1))).toBe("2 GB of memory and 1 processor");
});

it("offers once, when nothing else is open, and only to a weak computer", () => {
  const weak = computer(4, 2);
  expect(renderHook(() => useLiteOffer(weak, false)).result.current.shown).toBe(false);
  expect(renderHook(() => useLiteOffer(null, true)).result.current.shown).toBe(false);
  expect(
    renderHook(() => useLiteOffer(computer(16, 8), true)).result.current.shown,
  ).toBe(false);
  const { result } = renderHook(() => useLiteOffer(weak, true));
  expect(result.current.shown).toBe(true);
  act(() => result.current.answer());
  expect(result.current.shown).toBe(false);
  expect(renderHook(() => useLiteOffer(weak, true)).result.current.shown).toBe(false);
});

it("saves before it opens Lite, and stays when saving fails", async () => {
  const save = vi.fn(async () => undefined);
  const onAnswer = vi.fn();
  const { rerender } = render(
    <LiteOffer computer={computer(4, 2)} save={save} onAnswer={onAnswer} />,
  );
  fireEvent.click(screen.getByText("Not now"));
  expect(onAnswer).toHaveBeenCalledTimes(1);
  expect(save).not.toHaveBeenCalled();

  const fails = vi.fn(() => Promise.reject(new Error("disk full")));
  rerender(<LiteOffer computer={computer(4, 2)} save={fails} onAnswer={onAnswer} />);
  fireEvent.click(screen.getByRole("button", { name: "Use Lite" }));
  await waitFor(() => expect(fails).toHaveBeenCalled());
  await Promise.resolve();
  expect(liteIsOn()).toBe(false);
  expect(reloadWindow).not.toHaveBeenCalled();

  rerender(<LiteOffer computer={computer(4, 2)} save={save} onAnswer={onAnswer} />);
  fireEvent.click(screen.getByRole("button", { name: "Use Lite" }));
  await waitFor(() => expect(reloadWindow).toHaveBeenCalled());
  expect(save).toHaveBeenCalled();
  expect(liteIsOn()).toBe(true);
});
