import { useLayoutEffect, useRef, useState } from "react";
import { useEscape } from "../../useEscape";
import { Check, ChevronLeft, ChevronRight, type LucideIcon } from "lucide-react";

export type MenuEntry =
  | { heading: string }
  | {
      label: string;
      icon?: LucideIcon;
      danger?: boolean;
      /** On or off, for entries that switch something. */
      checked?: boolean;
      run: () => void;
    }
  /** More of the same kind, one step further in. */
  | { label: string; icon?: LucideIcon; entries: MenuEntry[] };

export interface OpenMenu {
  label: string;
  /** Where it opens, in the window's coordinates. */
  x: number;
  y: number;
  entries: MenuEntry[];
}

/** Opens a menu for a right click (at the pointer) or a "…" button (under it). */
export type ShowMenu = (
  event: React.MouseEvent<HTMLElement>,
  label: string,
  entries: MenuEntry[],
) => void;

export function menuAt(event: React.MouseEvent<HTMLElement>) {
  event.preventDefault();
  event.stopPropagation();
  if (event.type === "contextmenu" && (event.clientX || event.clientY))
    return { x: event.clientX, y: event.clientY };
  const box = event.currentTarget.getBoundingClientRect();
  return { x: box.left, y: box.bottom + 4 };
}

export function LibraryMenu({
  menu,
  onClose,
}: {
  menu: OpenMenu;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEscape(onClose);
  const [inside, setInside] = useState<{ of: OpenMenu; at: number } | null>(null);
  const opened = inside?.of === menu ? menu.entries[inside.at] : undefined;
  const deeper = opened && "entries" in opened ? opened : null;
  const entries = deeper?.entries ?? menu.entries;
  const goInto = (at: number) => setInside({ of: menu, at });
  const goBack = () => setInside(null);

  useLayoutEffect(() => {
    const element = ref.current!;
    const before = document.activeElement;
    // Whole, inside the tab, wherever the click was.
    const area = element.parentElement!.getBoundingClientRect();
    const box = element.getBoundingClientRect();
    const fit = (at: number, size: number, room: number) =>
      Math.max(8, Math.min(at, room - size - 8));
    element.style.left = `${fit(menu.x - area.left, box.width, area.width)}px`;
    element.style.top = `${fit(menu.y - area.top, box.height, area.height)}px`;
    return () => {
      // Back where the keyboard was, unless the choice moved it elsewhere.
      if (
        before instanceof HTMLElement &&
        (document.activeElement === document.body ||
          element.contains(document.activeElement))
      )
        before.focus();
    };
  }, [menu]);
  useLayoutEffect(() => {
    const element = ref.current!;
    element.querySelector("button")?.focus();
    // A longer list still ends inside the tab.
    const area = element.parentElement!.getBoundingClientRect();
    const over = element.getBoundingClientRect().bottom - (area.bottom - 8);
    if (over > 0)
      element.style.top = `${Math.max(8, Number.parseFloat(element.style.top) - over)}px`;
  }, [menu, deeper]);

  return (
    <div
      className="reflib-layer"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div
        ref={ref}
        className="reflib-context-menu"
        role="menu"
        aria-label={menu.label}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) closeRef.current();
        }}
        onKeyDown={(event) => {
          if (event.key === "Tab") {
            event.preventDefault();
            onClose();
            return;
          }
          if (event.key === "ArrowLeft" && deeper) {
            event.preventDefault();
            goBack();
            return;
          }
          if (event.key === "ArrowRight") {
            const focused = document.activeElement as HTMLElement | null;
            if (focused?.getAttribute("aria-haspopup")) focused.click();
            return;
          }
          const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
          if (!step) return;
          event.preventDefault();
          const buttons = [...event.currentTarget.querySelectorAll("button")];
          const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
          buttons.at((at + step) % buttons.length)?.focus();
        }}
      >
        {deeper ? (
          <button
            type="button"
            role="menuitem"
            className="reflib-menu-back"
            aria-label="Back"
            onClick={goBack}
          >
            <ChevronLeft size={14} aria-hidden="true" />
            <span className="reflib-collection-name">{deeper.label}</span>
          </button>
        ) : null}
        {entries.map((entry, index) =>
          "heading" in entry ? (
            <p key={index} className="reflib-menu-title">
              {entry.heading}
            </p>
          ) : "entries" in entry ? (
            <button
              key={index}
              type="button"
              role="menuitem"
              aria-haspopup="menu"
              onClick={() => goInto(index)}
            >
              {entry.icon ? <entry.icon size={14} aria-hidden="true" /> : <span />}
              <span className="reflib-collection-name">{entry.label}</span>
              <ChevronRight size={13} aria-hidden="true" />
            </button>
          ) : (
            <button
              key={index}
              type="button"
              role={entry.checked === undefined ? "menuitem" : "menuitemcheckbox"}
              aria-checked={entry.checked}
              className={entry.danger ? "reflib-danger" : undefined}
              onClick={() => {
                onClose();
                entry.run();
              }}
            >
              {entry.checked ? (
                <Check size={14} aria-hidden="true" />
              ) : entry.icon ? (
                <entry.icon size={14} aria-hidden="true" />
              ) : (
                <span />
              )}
              <span className="reflib-collection-name">{entry.label}</span>
            </button>
          ),
        )}
      </div>
    </div>
  );
}
