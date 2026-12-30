import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { greetingsFor, HelloScreen } from "./HelloScreen";
import { texLetters } from "./texLetters";

afterEach(() => {
  vi.useRealTimers();
  document.documentElement.removeAttribute("data-reduce-motion");
});

describe("HelloScreen", () => {
  it("greets in the person's own language first, and can write every greeting", () => {
    expect(greetingsFor("fr-FR").map(({ word }) => word)).toEqual([
      "Bonjour",
      "Hello",
      "Hola",
      "Ciao",
      "Hallo",
    ]);
    expect(greetingsFor("ja")[0]!.word).toBe("Hello");
    for (const { word } of greetingsFor("en"))
      for (const letter of word) expect(texLetters[letter]?.path).toBeTruthy();
  });

  it("goes from one greeting to the next until the person starts", () => {
    vi.useFakeTimers();
    const onStart = vi.fn();
    render(<HelloScreen productName="LatexDo" onStart={onStart} />);
    expect(screen.getByRole("img", { name: "Hello" })).toBeVisible();
    act(() => vi.advanceTimersByTime(4600));
    expect(screen.getByRole("img", { name: "Bonjour" })).toBeVisible();
    expect(onStart).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Get Started" }));
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it("keeps still for someone who asked for less movement", () => {
    vi.useFakeTimers();
    document.documentElement.setAttribute("data-reduce-motion", "");
    render(<HelloScreen productName="LatexDo" onStart={vi.fn()} />);
    act(() => vi.advanceTimersByTime(20_000));
    expect(screen.getByRole("img", { name: "Hello" })).toBeVisible();
  });

  it("names each environment", () => {
    render(<HelloScreen productName="LatexDo" onStart={vi.fn()} />);
    expect(
      screen.getAllByRole("listitem").map(({ textContent }) => textContent),
    ).toEqual(["Library", "Review", "Write", "Tools", "Statistics", "AI"]);
  });
});
