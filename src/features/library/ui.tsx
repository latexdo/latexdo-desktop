import type { ButtonHTMLAttributes, ReactNode } from "react";
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Info,
  type LucideIcon,
} from "lucide-react";
import { useHoverTip } from "../../components/hoverTip";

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
  const { hide, on, tip } = useHoverTip(label, hint);
  return (
    <>
      <button
        type="button"
        {...button}
        className={`reflib-tool ${tone ? `reflib-tool-${tone}` : ""}`.trim()}
        aria-label={label}
        aria-description={hint}
        {...on}
        onClick={(event) => {
          hide();
          button.onClick?.(event);
        }}
      >
        <Icon size={16} strokeWidth={1.8} aria-hidden="true" />
        {button["aria-haspopup"] ? <ChevronDown size={12} aria-hidden="true" /> : null}
        {badge ? <span className="reflib-tool-badge">{badge}</span> : null}
      </button>
      {tip}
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
