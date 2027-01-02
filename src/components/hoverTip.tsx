import {
  cloneElement,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type PointerEvent,
  type ReactElement,
} from "react";
import { createPortal } from "react-dom";
import "./hoverTip.css";

const tipWidth = 240;

/**
 * A button's name, and a line on what it does, shown at once under the
 * pointer or on keyboard focus. Spread `on` on the element, render `tip`.
 */
export function useHoverTip(
  label: string,
  hint?: string,
  place: "below" | "right" = "below",
) {
  const [at, setAt] = useState<{
    left: number;
    top: number;
    side: "top" | "bottom" | "right";
  } | null>(null);
  const show = (target: HTMLElement) => {
    const box = target.getBoundingClientRect();
    if (place === "right")
      return setAt({
        left: box.right + 8,
        top: box.top + box.height / 2,
        side: "right",
      });
    const up = box.bottom + 90 > window.innerHeight;
    // In the window's own coordinates, and never past its edges.
    const half = tipWidth / 2 + 8;
    const middle = box.left + box.width / 2;
    setAt({
      left: Math.max(half, Math.min(middle, window.innerWidth - half)),
      top: up ? box.top - 8 : box.bottom + 8,
      side: up ? "top" : "bottom",
    });
  };
  const hide = () => setAt(null);
  return {
    shown: at !== null,
    hide,
    on: {
      onPointerEnter: (event: PointerEvent<HTMLElement>) => {
        // A finger has no "over": there the tip would only get in the way.
        if (event.pointerType !== "touch") show(event.currentTarget);
      },
      onPointerLeave: hide,
      onFocus: (event: FocusEvent<HTMLElement>) => {
        if (event.target.matches(":focus-visible")) show(event.currentTarget);
      },
      onBlur: hide,
      onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
        if (event.key === "Escape") hide();
      },
    },
    tip: at
      ? createPortal(
          <div
            className="hover-tip"
            aria-hidden="true"
            data-side={at.side}
            style={{ left: at.left, top: at.top, maxWidth: tipWidth }}
          >
            <strong>{label}</strong>
            {hint ? <span>{hint}</span> : null}
          </div>,
          document.body,
        )
      : null,
  };
}

/** Shows a button's `title` as a tip beside it, instead of the system's. */
export function TipBeside({
  hint,
  children,
}: {
  hint?: string;
  children: ReactElement<{ title: string; "aria-label"?: string }>;
}) {
  const { title, "aria-label": name = title } = children.props;
  const { shown, hide, on, tip } = useHoverTip(title, hint, "right");
  return (
    <div {...on} data-own-tip="" onClick={hide} onDragStart={hide}>
      {cloneElement(children, {
        title: shown ? undefined : title,
        "aria-label": name,
      })}
      {tip}
    </div>
  );
}
