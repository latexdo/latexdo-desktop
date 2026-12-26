import React from "react";
import { useAppIconUrl } from "../app/appIcon";
import "./Sheet.css";

const focusable = ":is(a[href], button, input, select, summary):not(:disabled)";

export interface SheetProps {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  /** Names the window when the title is not its name. */
  label?: string;
  /** Drawn above the title; the app icon unless something else is given. */
  picture?: React.ReactNode;
  /** The buttons, which stay in sight while the rest scrolls. */
  footer: React.ReactNode;
  /** Absent for a question that has to be answered. */
  onClose?: () => void;
  className?: string;
  children: React.ReactNode;
}

/**
 * The window LatexDo uses to present something calmly: a picture, a title, what
 * there is to know or do, and one main button. For moments of their own, such as
 * an update or the account; a quick question keeps its small dialog.
 */
export const Sheet: React.FC<SheetProps> = ({
  title,
  subtitle,
  label,
  picture,
  footer,
  onClose,
  className = "",
  children,
}) => {
  const titleId = React.useId();
  const appIconUrl = useAppIconUrl();
  const dialogRef = React.useRef<HTMLElement | null>(null);
  // Read during the first render: autoFocus moves the focus before effects run.
  const previousFocus = React.useRef(document.activeElement as HTMLElement | null);

  React.useEffect(() => {
    const focused = previousFocus.current;
    return () => focused?.focus();
  }, []);

  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && onClose) {
        // Something small is open on top: Escape closes that first.
        if (dialogRef.current?.querySelector("[data-popup-open]")) return;
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }
      if (event.key !== "Tab") return;
      // The keyboard goes round inside the window.
      const all = [
        ...(dialogRef.current?.querySelectorAll<HTMLElement>(focusable) ?? []),
      ];
      if (!all.length) return;
      const at = all.indexOf(document.activeElement as HTMLElement);
      const edge = event.shiftKey ? 0 : all.length - 1;
      if (at !== -1 && at !== edge) return;
      event.preventDefault();
      all[event.shiftKey ? all.length - 1 : 0].focus();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onClose]);

  return (
    <div
      className="sheet-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose?.();
      }}
    >
      <section
        ref={dialogRef}
        className={`sheet ${className}`}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        aria-labelledby={label ? undefined : titleId}
        tabIndex={-1}
      >
        <div className="sheet-body">
          <header className="sheet-header">
            {picture ?? <img src={appIconUrl} alt="" draggable={false} />}
            <h2 id={titleId}>{title}</h2>
            {subtitle ? <p>{subtitle}</p> : null}
          </header>
          {children}
        </div>
        <footer className="sheet-footer">{footer}</footer>
      </section>
    </div>
  );
};
