import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { clamp, startPaneDrag } from "../features/layout/paneLayout";
import "./CodePanelHandle.css";

const storageKey = "latexdo.codePanelWidth";
const DEFAULT_WIDTH = 380;
const MIN_WIDTH = 260;
/** What the drawing (or the table) keeps, however wide the code gets. */
const MIN_CANVAS_WIDTH = 260;

function savedWidth(): number {
  const width = Number(window.localStorage.getItem(storageKey));
  return Number.isFinite(width) && width >= MIN_WIDTH ? width : DEFAULT_WIDTH;
}

/** The slider between a drawing canvas and its code, used by both canvas tools. */
export function CodePanelHandle() {
  const handleRef = useRef<HTMLDivElement>(null);
  const [width, setWidthState] = useState(savedWidth);
  // The code panel is the handle's neighbour, so the width goes on their parent.
  useLayoutEffect(() => {
    handleRef.current?.parentElement?.style.setProperty(
      "--code-panel-width",
      `${width}px`,
    );
  }, [width]);
  const setWidth = useCallback((next: number, available: number) => {
    const max = Math.max(MIN_WIDTH, available - MIN_CANVAS_WIDTH);
    const value = Math.round(clamp(next, MIN_WIDTH, max));
    setWidthState(value);
    try {
      window.localStorage.setItem(storageKey, String(value));
    } catch {
      // It still holds until the tab is closed.
    }
  }, []);

  return (
    <div
      ref={handleRef}
      className="code-panel-handle"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize the canvas and the code"
      aria-valuemin={MIN_WIDTH}
      aria-valuenow={width}
      title="Drag to resize · double-click to reset"
      tabIndex={0}
      onPointerDown={(event) => {
        const root = event.currentTarget.parentElement;
        if (!root) return;
        startPaneDrag(event, (clientX) => {
          const rect = root.getBoundingClientRect();
          setWidth(rect.right - clientX, rect.width);
        });
      }}
      onDoubleClick={(event) =>
        setWidth(DEFAULT_WIDTH, event.currentTarget.parentElement?.clientWidth ?? 0)
      }
      onKeyDown={(event) => {
        const available = event.currentTarget.parentElement?.clientWidth ?? 0;
        const step = event.shiftKey ? 64 : 16;
        if (event.key === "ArrowLeft") setWidth(width + step, available);
        else if (event.key === "ArrowRight") setWidth(width - step, available);
        else if (event.key === "Home" || event.key === "Enter")
          setWidth(DEFAULT_WIDTH, available);
        else return;
        event.preventDefault();
      }}
    />
  );
}
