import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from "react";

export const clampPdfScale = (scale: number) =>
  Math.min(400, Math.max(30, Math.round(scale * 10) / 10));

interface Point {
  x: number;
  y: number;
}

/** The spot of a page that must not move while its size changes. */
interface Held extends Point {
  page: HTMLElement;
  across: number;
  down: number;
}

function hold(surface: HTMLElement, point: Point | null): Held | null {
  const room = surface.getBoundingClientRect();
  const { x, y } = point ?? {
    x: room.left + surface.clientWidth / 2,
    y: room.top + surface.clientHeight / 2,
  };
  let nearest: { page: HTMLElement; box: DOMRect; away: number } | null = null;
  for (const page of surface.querySelectorAll<HTMLElement>(".pdf-page")) {
    const box = page.getBoundingClientRect();
    const away = Math.max(box.top - y, y - box.bottom, 0);
    if (!nearest || away < nearest.away) nearest = { page, box, away };
    if (!away) break;
  }
  if (!nearest?.box.width || !nearest.box.height) return null;
  const { page, box } = nearest;
  return {
    page,
    x,
    y,
    across: (x - box.left) / box.width,
    down: (y - box.top) / box.height,
  };
}

const glideTime = 180;

/**
 * Zooms a PDF without a jump: a pinch follows the fingers and keeps what is
 * under them in place; a button glides to the next step.
 */
export function usePdfZoom({
  surface,
  scale,
  onScale,
  onStart,
}: {
  surface: RefObject<HTMLElement | null>;
  scale: number;
  onScale: (scale: number) => void;
  /** The person changes the size, not the window. */
  onStart?: () => void;
}) {
  const latest = useRef({ scale, onScale, onStart });
  latest.current = { scale, onScale, onStart };
  /** Where it is heading, so that quick presses add up. */
  const goal = useRef(scale);
  const frame = useRef(0);
  const held = useRef<Held | null>(null);
  const pinching = useRef(false);

  useLayoutEffect(() => {
    if (!frame.current) goal.current = scale;
    const element = surface.current;
    const spot = held.current;
    held.current = null;
    if (!element || !spot?.page.isConnected) return;
    const box = spot.page.getBoundingClientRect();
    element.scrollTop += box.top + spot.down * box.height - spot.y;
    element.scrollLeft += box.left + spot.across * box.width - spot.x;
  }, [scale, surface]);

  const show = useCallback(
    (next: number, point: Point | null) => {
      const value = clampPdfScale(next);
      if (value === latest.current.scale) return;
      held.current = surface.current && hold(surface.current, point);
      latest.current.onScale(value);
    },
    [surface],
  );

  const stop = useCallback(() => {
    cancelAnimationFrame(frame.current);
    frame.current = 0;
    pinching.current = false;
  }, []);
  useEffect(() => stop, [stop]);

  const glideTo = useCallback(
    (next: number) => {
      stop();
      goal.current = clampPdfScale(next);
      const from = latest.current.scale;
      if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
        show(goal.current, null);
        return;
      }
      const start = performance.now();
      const step = () => {
        const part = Math.min(1, (performance.now() - start) / glideTime);
        const eased = 1 - (1 - part) ** 3;
        frame.current = part < 1 ? requestAnimationFrame(step) : 0;
        show(from + (goal.current - from) * eased, null);
      };
      frame.current = requestAnimationFrame(step);
    },
    [show, stop],
  );

  /** To the next full ten, up or down. */
  const step = useCallback(
    (direction: 1 | -1) => {
      latest.current.onStart?.();
      const tens = goal.current / 10;
      glideTo(10 * (direction > 0 ? Math.floor(tens) + 1 : Math.ceil(tens) - 1));
    },
    [glideTo],
  );

  // React listens to the wheel passively, so its handlers cannot keep the page
  // from scrolling as well.
  useEffect(() => {
    const element = surface.current;
    if (!element) return;
    let point: Point = { x: 0, y: 0 };
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      latest.current.onStart?.();
      // A notch of a mouse wheel says 100 or more, fingers say 1 to 10.
      const travel = Math.max(-18, Math.min(18, event.deltaY));
      if (!pinching.current) stop();
      goal.current = Math.min(
        400,
        Math.max(30, goal.current * Math.exp(-travel * 0.01)),
      );
      point = { x: event.clientX, y: event.clientY };
      if (pinching.current) return;
      // Fingers move more often than the screen draws.
      pinching.current = true;
      frame.current = requestAnimationFrame(() => {
        pinching.current = false;
        frame.current = 0;
        show(goal.current, point);
      });
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [show, stop, surface]);

  return { step, glideTo, show };
}
