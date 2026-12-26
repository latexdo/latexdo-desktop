import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ColorChoice, type ColorSettings } from "./ColorChoice";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function show(start: Partial<ColorSettings> = {}) {
  const onChange = vi.fn();
  function Host() {
    const [settings, setSettings] = useState<ColorSettings>({
      customColors: ["#ff0000"],
      colorSlot: 1,
      colorIcon: true,
      ...start,
    });
    return (
      <ColorChoice
        settings={settings}
        onChange={(part) => {
          onChange(part);
          setSettings((current) => ({ ...current, ...part }));
        }}
      />
    );
  }
  render(<Host />);
  return onChange;
}

it("takes a color from the circle, the arrows, the brightness and the code", () => {
  const onChange = show();
  const circle = screen.getByRole("slider", { name: "Color circle" });
  vi.spyOn(circle, "getBoundingClientRect").mockReturnValue({
    left: 0,
    top: 0,
    width: 100,
    height: 100,
  } as DOMRect);
  // The bottom of the circle is cyan, across from red.
  fireEvent.pointerDown(circle, { clientX: 50, clientY: 100, buttons: 1 });
  fireEvent.pointerUp(circle);
  expect(onChange.mock.lastCall![0].customColors).toEqual(["#00ffff"]);
  fireEvent.keyDown(circle, { key: "ArrowDown" });
  vi.runAllTimers();
  expect(onChange.mock.lastCall![0].customColors).toEqual(["#0dffff"]);

  fireEvent.change(screen.getByLabelText("Brightness"), { target: { value: "0" } });
  vi.runAllTimers();
  expect(onChange.mock.lastCall![0].customColors).toEqual(["#000000"]);
  fireEvent.change(screen.getByLabelText("Code"), { target: { value: "12" } });
  expect(onChange.mock.lastCall![0].customColors).toEqual(["#000000"]);
  fireEvent.change(screen.getByLabelText("Code"), { target: { value: "ABCDEF" } });
  expect(onChange.mock.lastCall![0].customColors).toEqual(["#abcdef"]);
});

it("keeps a move of the circle when another color is chosen right after", () => {
  const onChange = show({ customColors: ["#ff0000", "#00ff00"] });
  const circle = screen.getByRole("slider", { name: "Color circle" });
  fireEvent.keyDown(circle, { key: "ArrowRight" });
  fireEvent.blur(circle);
  fireEvent.click(screen.getByRole("radio", { name: "My color 2" }));
  vi.runAllTimers();
  const colors = onChange.mock.calls.map(([part]) => part.customColors).filter(Boolean);
  expect(colors.at(-1)).toEqual(["#ff1500", "#00ff00"]);
  expect(screen.getByRole("radio", { name: "My color 2" })).toBeChecked();
});

it("offers one place to add a color, the first free one", () => {
  const onChange = show({ customColors: ["", "#00ff00"], colorSlot: 0 });
  expect(screen.getByRole("radio", { name: "LatexDo blue" })).toBeChecked();
  expect(screen.queryByRole("slider", { name: "Color circle" })).toBeNull();
  fireEvent.click(screen.getByRole("radio", { name: /^Create/ }));
  expect(onChange.mock.lastCall![0].customColors).toEqual(["#8b5cf6", "#00ff00"]);
  fireEvent.click(screen.getByRole("radio", { name: /^Create/ }));
  expect(onChange.mock.lastCall![0].customColors).toEqual([
    "#8b5cf6",
    "#00ff00",
    "#e5673a",
  ]);
  expect(screen.queryByRole("radio", { name: /^Create/ })).toBeNull();
});
