import type { ReactNode } from "react";
import { AlertOctagon, AlertTriangle, CheckCircle2, Info } from "lucide-react";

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
