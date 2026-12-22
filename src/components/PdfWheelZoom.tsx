import { useEffect, useRef } from "react";
import type { RefObject } from "react";

/** Finger travel for one zoom step; one notch of a mouse wheel is more. */
const stepTravel = 20;

/**
 * Pinching, or scrolling with Ctrl/⌘, zooms the PDF. React listens to the
 * wheel passively, so its handlers cannot keep the page from scrolling too.
 */
export function PdfWheelZoom({
  surface,
  onStep,
}: {
  surface: RefObject<HTMLElement | null>;
  onStep: (direction: 1 | -1) => void;
}) {
  const step = useRef(onStep);
  useEffect(() => {
    step.current = onStep;
  });
  useEffect(() => {
    const element = surface.current;
    if (!element) return;
    let travel = 0;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) {
        travel = 0;
        return;
      }
      event.preventDefault();
      if (travel * event.deltaY < 0) travel = 0;
      travel += event.deltaY;
      if (Math.abs(travel) < stepTravel) return;
      step.current(travel > 0 ? -1 : 1);
      travel = 0;
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [surface]);
  return null;
}
