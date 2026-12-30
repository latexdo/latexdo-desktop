import { useEscape } from "../../useEscape";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";

/**
 * What a tool of the bar opens: over the papers, under its button, so nothing
 * on the page moves. A click elsewhere or Escape closes it.
 */
export function ToolPopup({
  tool,
  onClose,
  children,
}: {
  /** The `data-tool` of the button it belongs to. */
  tool: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const popup = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState({ left: 0, tip: 0 });
  const button = () =>
    popup.current?.parentElement?.querySelector<HTMLElement>(`[data-tool="${tool}"]`);

  useLayoutEffect(() => {
    const measure = () => {
      const bar = popup.current?.parentElement;
      const anchor = button();
      if (!bar || !anchor) return;
      const edge = bar.getBoundingClientRect();
      const { left, width } = anchor.getBoundingClientRect();
      const middle = left + width / 2 - edge.left;
      const room = Math.max(0, edge.width - popup.current!.offsetWidth);
      const start = Math.min(room, Math.max(0, middle - 60));
      setPlace({ left: start, tip: middle - start });
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool]);

  const latest = useRef(onClose);
  latest.current = onClose;
  useEscape(() => {
    onClose();
    button()?.focus();
  });
  useEffect(() => {
    const elsewhere = (event: PointerEvent) => {
      const target = event.target as Node;
      if (popup.current?.contains(target) || button()?.contains(target)) return;
      // A list that was looked up is not lost to a stray click.
      if (popup.current?.querySelector("[data-keep-open]")) return;
      latest.current();
    };
    document.addEventListener("pointerdown", elsewhere);
    return () => {
      document.removeEventListener("pointerdown", elsewhere);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool]);

  return (
    <div
      ref={popup}
      className="reflib-popup"
      style={{ left: place.left, "--tip": `${place.tip}px` } as CSSProperties}
    >
      {children}
    </div>
  );
}
