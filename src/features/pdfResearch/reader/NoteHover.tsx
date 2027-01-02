import React from "react";
import type { PdfRect } from "../domain/PdfAnchor";
import type { PdfAnnotation } from "../domain/PdfAnnotation";
import { markedLines } from "./markedLines";

interface Shown {
  notes: PdfAnnotation[];
  left: number;
  /** Where the passage starts and ends: the comment goes under or over it. */
  above: number;
  below: number;
}

const width = 320;
/** Time to go from the text to its comment, to scroll or copy it. */
const patience = 180;

/** The comments under the pointer. The marks let clicks through to the text. */
function notesAt(
  annotations: readonly PdfAnnotation[],
  target: Element,
  x: number,
  y: number,
): Shown | null {
  const page = target.closest<HTMLElement>(".pdf-page");
  if (!page) return null;
  const room = page.getBoundingClientRect();
  if (!room.width || !room.height) return null;
  const at = { x: (x - room.left) / room.width, y: (y - room.top) / room.height };
  const pageNumber = Number(page.dataset.pageNumber);
  const lines: PdfRect[] = [];
  let line: PdfRect | undefined;
  const notes = annotations.filter((annotation) => {
    if (!annotation.comment || annotation.pageNumber !== pageNumber) return false;
    const marked = markedLines(annotation.anchor.geometry);
    const on = marked.find(
      (rect) =>
        at.x >= rect.x &&
        at.x <= rect.x + rect.width &&
        at.y >= rect.y &&
        at.y <= rect.y + rect.height,
    );
    if (!on) return false;
    line = on;
    // Of a passage that goes on in the next column, only this one.
    lines.push(
      ...marked.filter(
        (rect) => rect.x < on.x + on.width && on.x < rect.x + rect.width,
      ),
    );
    return true;
  });
  if (!line) return null;
  const top = (rects: PdfRect[]) =>
    room.top + Math.min(...rects.map(({ y }) => y)) * room.height;
  const bottom = (rects: PdfRect[]) =>
    room.top + Math.max(...rects.map(({ y, height }) => y + height)) * room.height;
  const left = Math.min(window.innerWidth - width - 16, Math.max(16, x - width / 2));
  // Clear of the whole passage; beside the line when that fills the window.
  const around =
    bottom(lines) < window.innerHeight * 0.7 || top(lines) > window.innerHeight * 0.3
      ? lines
      : [line];
  return { notes, left, above: top(around), below: bottom(around) };
}

const names = (shown: Shown | null) => shown?.notes.map(({ id }) => id).join();

/** Shows the comment of a marked passage while the pointer is on it. */
export function useNoteHover(annotations: readonly PdfAnnotation[], quiet: boolean) {
  const [shown, setShown] = React.useState<Shown | null>(null);
  const timer = React.useRef(0);
  const stay = () => {
    window.clearTimeout(timer.current);
    timer.current = 0;
  };
  const hide = () => {
    stay();
    setShown(null);
  };
  const leave = () => {
    // Counted from the first step away, however long the pointer keeps moving.
    timer.current ||= window.setTimeout(hide, patience);
  };
  React.useEffect(() => () => window.clearTimeout(timer.current), []);
  // A comment deleted or changed meanwhile is not shown as it was.
  React.useEffect(() => setShown(null), [annotations]);

  const visible = quiet ? null : shown;
  return {
    hide,
    surface: {
      onPointerMove: (event: React.PointerEvent<HTMLElement>) => {
        // While text is being selected nothing comes in the way.
        if (event.buttons) return hide();
        const found = notesAt(
          annotations,
          event.target as Element,
          event.clientX,
          event.clientY,
        );
        if (!found) return leave();
        stay();
        // It stays where it opened while the pointer goes along the text.
        setShown((now) => (names(now) === names(found) ? now : found));
      },
      onPointerLeave: leave,
    },
    bubble: visible ? (
      <div
        className="reader-comment"
        role="tooltip"
        style={{
          left: visible.left,
          width,
          ...(visible.below < window.innerHeight * 0.7
            ? {
                top: visible.below + 6,
                maxHeight: window.innerHeight - visible.below - 22,
              }
            : {
                bottom: window.innerHeight - visible.above + 6,
                maxHeight: visible.above - 22,
              }),
        }}
        onPointerEnter={stay}
        onPointerLeave={leave}
        // Its own text is not a passage of the paper.
        onMouseUp={(event) => event.stopPropagation()}
      >
        {visible.notes.map(({ id, comment }) => (
          <p key={id}>{comment}</p>
        ))}
      </div>
    ) : null,
  };
}
