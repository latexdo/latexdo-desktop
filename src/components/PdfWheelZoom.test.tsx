import { fireEvent, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { describe, expect, it, vi } from "vitest";
import { PdfWheelZoom } from "./PdfWheelZoom";

function Surface({ onStep }: { onStep: (direction: 1 | -1) => void }) {
  const surface = useRef<HTMLDivElement | null>(null);
  return (
    <div ref={surface} data-testid="surface">
      <PdfWheelZoom surface={surface} onStep={onStep} />
    </div>
  );
}

describe("PdfWheelZoom", () => {
  it("zooms without scrolling, and leaves plain scrolling alone", () => {
    const onStep = vi.fn();
    const { unmount } = render(<Surface onStep={onStep} />);
    const surface = screen.getByTestId("surface");
    // fireEvent answers false when the default action was prevented.
    expect(fireEvent.wheel(surface, { deltaY: 100 })).toBe(true);
    expect(onStep).not.toHaveBeenCalled();
    expect(fireEvent.wheel(surface, { deltaY: 100, ctrlKey: true })).toBe(false);
    expect(fireEvent.wheel(surface, { deltaY: -100, metaKey: true })).toBe(false);
    expect(onStep.mock.calls).toEqual([[-1], [1]]);
    unmount();
    fireEvent.wheel(surface, { deltaY: 100, ctrlKey: true });
    expect(onStep).toHaveBeenCalledTimes(2);
  });

  it("needs a real pinch for a step, and starts over when it turns back", () => {
    const onStep = vi.fn();
    render(<Surface onStep={onStep} />);
    const surface = screen.getByTestId("surface");
    const pinch = (deltaY: number) =>
      fireEvent.wheel(surface, { deltaY, ctrlKey: true });
    pinch(-12);
    pinch(12);
    expect(onStep).not.toHaveBeenCalled();
    pinch(12);
    expect(onStep.mock.calls).toEqual([[-1]]);
  });
});
