import { useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Info,
  type LucideIcon,
} from "lucide-react";

const tipWidth = 240;

/**
 * A button that shows only its icon. Its name, and a line on what it does,
 * appear at once under the pointer or on keyboard focus.
 */
export function IconButton({
  icon: Icon,
  label,
  hint,
  badge,
  tone,
  ...button
}: {
  icon: LucideIcon;
  label: string;
  hint?: string;
  /** A small number on the icon, such as how many comments there are. */
  badge?: number;
  tone?: "primary";
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "title" | "children">) {
  const [tip, setTip] = useState<{ left: number; top: number; up: boolean } | null>(
    null,
  );
  const show = (target: HTMLElement) => {
    const box = target.getBoundingClientRect();
    const up = box.bottom + 90 > window.innerHeight;
    // In the window's own coordinates, and never past its edges.
    const half = tipWidth / 2 + 8;
    const middle = box.left + box.width / 2;
    setTip({
      left: Math.max(half, Math.min(middle, window.innerWidth - half)),
      top: up ? box.top - 8 : box.bottom + 8,
      up,
    });
  };
  const hide = () => setTip(null);
  return (
    <>
      <button
        type="button"
        {...button}
        className={`reflib-tool ${tone ? `reflib-tool-${tone}` : ""}`.trim()}
        aria-label={label}
        aria-description={hint}
        onPointerEnter={(event) => {
          // A finger has no "over": there the tip would only get in the way.
          if (event.pointerType !== "touch") show(event.currentTarget);
        }}
        onPointerLeave={hide}
        onFocus={(event) => {
          if (event.currentTarget.matches(":focus-visible")) show(event.currentTarget);
        }}
        onBlur={hide}
        onKeyDown={(event) => {
          if (event.key === "Escape") hide();
        }}
        onClick={(event) => {
          hide();
          button.onClick?.(event);
        }}
      >
        <Icon size={17} strokeWidth={1.8} aria-hidden="true" />
        {button["aria-haspopup"] ? <ChevronDown size={12} aria-hidden="true" /> : null}
        {badge ? <span className="reflib-tool-badge">{badge}</span> : null}
      </button>
      {tip
        ? createPortal(
            <div
              className="reflib-tip"
              aria-hidden="true"
              data-up={tip.up || undefined}
              style={{ left: tip.left, top: tip.top, maxWidth: tipWidth }}
            >
              <strong>{label}</strong>
              {hint ? <span>{hint}</span> : null}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

export function Notice({
  tone = "info",
  title,
  children,
  action,
}: {
  tone?: "info" | "warn" | "error" | "good";
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  const Icon =
    tone === "error"
      ? AlertOctagon
      : tone === "warn"
        ? AlertTriangle
        : tone === "good"
          ? CheckCircle2
          : Info;
  return (
    <div
      className={`reflib-notice reflib-${tone}`}
      role={tone === "error" ? "alert" : undefined}
    >
      <Icon size={16} aria-hidden="true" />
      <div>
        <strong>{title}</strong>
        {children ? <div>{children}</div> : null}
        {action ? <div className="reflib-notice-actions">{action}</div> : null}
      </div>
    </div>
  );
}

export function LoadingLine({ active }: { active: boolean }) {
  return active ? (
    <div className="reflib-loading-line" role="progressbar" aria-label="Working" />
  ) : null;
}

/** What an IPC call's error says, without Electron's wrapper text. */
export function errorText(reason: unknown): string {
  const text = reason instanceof Error ? reason.message : String(reason);
  return text.replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
}
