import { expect, it } from "vitest";
import { lastBodyPage, secondsToRead } from "./readingSignals";

const page = (...lines: string[]) => {
  const element = document.createElement("div");
  for (const line of lines) {
    const span = document.createElement("span");
    span.textContent = line;
    element.append(span, " ");
  }
  return element;
};

it("asks more time for a full page than for a figure", () => {
  expect(secondsToRead(undefined)).toBe(3);
  expect(secondsToRead(page("Figure 1"))).toBe(3);
  expect(secondsToRead(page("word ".repeat(400)))).toBe(8);
  expect(secondsToRead(page("word ".repeat(5000)))).toBe(12);
});

it("finds where the references start", () => {
  const body = page("Introduction", "We cite the references below.");
  expect(lastBodyPage([page("Contents", "References"), body, body])).toBeNull();
  expect(lastBodyPage([body, body, page("7. References"), page("[9] A")])).toBe(3);
  expect(lastBodyPage([body, page("R", "EFERENCES"), page("[9] A")])).toBe(2);
  // A page whose text arrives later is looked at again.
  const late = page();
  expect(lastBodyPage([body, late])).toBeNull();
  late.append(...page("Bibliography").childNodes);
  expect(lastBodyPage([body, late])).toBe(2);
});
