import { expect, it, vi } from "vitest";
import { letTabLeave } from "./leaveEditor";

it("lets Tab leave the editor, but only right after Escape", () => {
  let press = (_: unknown) => {};
  let blur = () => {};
  const dom = document.createElement("div");
  letTabLeave({
    updateOptions: vi.fn(),
    getDomNode: () => dom,
    onKeyDown: (run: typeof press) => void (press = run),
    onDidBlurEditorText: (run: typeof blur) => void (blur = run),
  } as never);
  /** Presses them in turn; true when the last one is kept from the editor. */
  const keys = (...names: string[]) => {
    const stopPropagation = vi.fn();
    names.forEach((key, index) =>
      press({
        browserEvent: { key },
        stopPropagation: index === names.length - 1 ? stopPropagation : vi.fn(),
      }),
    );
    return stopPropagation.mock.calls.length > 0;
  };

  expect(keys("Tab")).toBe(false);
  expect(keys("Escape", "Tab")).toBe(true);
  blur();
  expect(keys("Tab")).toBe(false);
  expect(keys("Escape", "Shift", "Tab")).toBe(true);
  expect(keys("Escape", "a", "Tab")).toBe(false);

  // This Escape is for the suggestions.
  dom.innerHTML = '<div class="suggest-widget visible"></div>';
  expect(keys("Escape", "Tab")).toBe(false);
});
