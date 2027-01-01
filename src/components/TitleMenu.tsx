import { useEscape } from "../useEscape";
import React from "react";
import "./titleMenu.css";

/** A button in the title bar that opens a menu: arrows, Escape, click outside. */
export function TitleMenu({
  label,
  title = label,
  className,
  align = "right",
  button,
  tourId,
  children,
}: {
  label: string;
  title?: string;
  className: string;
  align?: "center" | "right";
  button: React.ReactNode;
  /** What the tour calls it. */
  tourId?: string;
  /** Gets a function that closes the menu, then does what was chosen. */
  children: (run: (action: () => void) => void) => React.ReactNode;
}) {
  const [open, setOpen] = React.useState(false);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const buttonRef = React.useRef<HTMLButtonElement>(null);
  const menuRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!open) return;
    menuRef.current?.focus();
    const closeOnOutside = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const close = () => setOpen(false);
    window.addEventListener("pointerdown", closeOnOutside);
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("pointerdown", closeOnOutside);
      window.removeEventListener("blur", close);
    };
  }, [open]);

  useEscape(
    open &&
      (() => {
        setOpen(false);
        buttonRef.current?.focus();
      }),
  );

  const run = (action: () => void) => {
    setOpen(false);
    action();
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>(
        '[role^="menuitem"]:not(:disabled)',
      ) ?? [],
    );
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = index < 0 && step < 0 ? items.length - 1 : index + step;
    items[(next + items.length) % items.length]?.focus();
  };

  return (
    <div
      className="layout-menu title-menu"
      data-align={align}
      data-tour-id={tourId}
      ref={rootRef}
    >
      <button
        ref={buttonRef}
        type="button"
        className={`${className} ${open ? "active" : ""}`}
        onClick={() => setOpen((value) => !value)}
        title={title}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        {button}
      </button>
      {open ? (
        <div
          ref={menuRef}
          className="layout-menu-popup"
          role="menu"
          aria-label={label}
          tabIndex={-1}
          onKeyDown={onKeyDown}
        >
          {children(run)}
        </div>
      ) : null}
    </div>
  );
}
