import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { greetingsFor, HelloScreen } from "./HelloScreen";
import { handwrite } from "./handwriting";

afterEach(() => {
  vi.useRealTimers();
  document.documentElement.removeAttribute("data-reduce-motion");
});

describe("HelloScreen", () => {
  it("greets in the person's own language first, and can write every greeting", () => {
    expect(greetingsFor("fr-FR").map(({ word }) => word)).toEqual([
      "bonjour",
      "hello",
      "hola",
      "ciao",
      "hallo",
    ]);
    expect(greetingsFor("ja")[0]!.word).toBe("hello");
    for (const { word } of greetingsFor("en"))
      expect(handwrite(word).path).not.toMatch(/NaN|undefined/);
  });

  it("goes from one greeting to the next until the person starts", () => {
    vi.useFakeTimers();
    const onStart = vi.fn();
    render(<HelloScreen productName="LatexDo" onStart={onStart} />);
    expect(screen.getByRole("img", { name: "hello" })).toBeVisible();
    act(() => vi.advanceTimersByTime(4200));
    expect(screen.getByRole("img", { name: "bonjour" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Get Started" }));
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it("keeps still for someone who asked for less movement", () => {
    vi.useFakeTimers();
    document.documentElement.setAttribute("data-reduce-motion", "");
    render(<HelloScreen productName="LatexDo" onStart={vi.fn()} />);
    act(() => vi.advanceTimersByTime(20_000));
    expect(screen.getByRole("img", { name: "hello" })).toBeVisible();
  });
});
