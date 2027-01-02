import { act, fireEvent, render, screen } from "@testing-library/react";
import { useRef, useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { usePdfZoom } from "./usePdfZoom";

let zoom: ReturnType<typeof usePdfZoom>;
const seen: number[] = [];
function Pages() {
  const surface = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(100);
  zoom = usePdfZoom({
    surface,
    scale,
    onScale: (next) => {
      seen.push(next);
      setScale(next);
    },
  });
  return (
    <div ref={surface} data-testid="surface">
      <div className="pdf-page" data-scale={scale} />
    </div>
  );
}

beforeEach(() => {
  seen.length = 0;
  vi.useFakeTimers({
    toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"],
  });
  // One page of 600 by 800 that starts at the top and scrolls with its surface.
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
    this: Element,
  ) {
    const scale = Number((this as HTMLElement).dataset.scale ?? 100) / 100;
    const scrolled = this.parentElement?.scrollTop ?? 0;
    return this.className === "pdf-page"
      ? new DOMRect(0, -scrolled, 600 * scale, 800 * scale)
      : new DOMRect(0, 0, 600, 400);
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
const later = (time: number) => act(() => void vi.advanceTimersByTime(time));

it("keeps what is under the fingers where it is", () => {
  render(<Pages />);
  const surface = screen.getByTestId("surface");
  surface.scrollTop = 200;
  // Line 500 of the page is at 300 on the screen.
  fireEvent.wheel(surface, { ctrlKey: true, deltaY: -10, clientX: 0, clientY: 300 });
  later(20);
  const [scale] = seen;
  expect(scale).toBeCloseTo(110.5, 1);
  expect((500 * scale) / 100 - surface.scrollTop).toBeCloseTo(300, 0);
});

it("draws once per frame, however fast the fingers are", () => {
  render(<Pages />);
  for (let i = 0; i < 5; i += 1)
    fireEvent.wheel(screen.getByTestId("surface"), { ctrlKey: true, deltaY: -2 });
  expect(seen).toEqual([]);
  later(20);
  expect(seen).toEqual([110.5]);
});

it("glides in small steps, and a pinch takes over at once", () => {
  render(<Pages />);
  act(() => zoom.step(1));
  later(400);
  expect(seen.length).toBeGreaterThan(4);
  expect(seen).toEqual([...seen].sort((a, b) => a - b));
  expect(seen.at(-1)).toBe(110);
  act(() => zoom.step(1));
  later(40);
  fireEvent.wheel(screen.getByTestId("surface"), { ctrlKey: true, deltaY: 18 });
  later(400);
  expect(seen.at(-1)).toBeLessThan(110);
  // And the buttons still work afterwards.
  act(() => zoom.step(-1));
  later(400);
  expect(seen.at(-1)! % 10).toBe(0);
});
