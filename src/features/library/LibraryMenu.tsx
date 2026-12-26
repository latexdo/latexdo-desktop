import { useLayoutEffect, useRef } from "react";
import { Check, type LucideIcon } from "lucide-react";

export type MenuEntry =
  | { heading: string }
  | {
      label: string;
      icon?: LucideIcon;
      danger?: boolean;
      /** On or off, for entries that switch something. */
      checked?: boolean;
      run: () => void;
    };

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
    element.querySelector("button")?.focus();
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
          if (event.key === "Escape" || event.key === "Tab") {
            event.preventDefault();
            onClose();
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
        {menu.entries.map((entry, index) =>
          "heading" in entry ? (
            <p key={index} className="reflib-menu-title">
              {entry.heading}
            </p>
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
