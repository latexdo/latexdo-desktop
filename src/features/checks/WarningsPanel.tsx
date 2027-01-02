import type { ReactNode } from "react";
import { changeChecks, restoreFinding, type ProjectChecks } from "./checksStore";
import "./WarningsPanel.css";

/** Every warning of the open paper, apart from the checks. */
export function WarningsPanel({
  projectId,
  checks,
  onOpenChecks,
  children,
}: {
  projectId: string;
  checks: ProjectChecks;
  onOpenChecks: () => void;
  /** The list itself. */
  children: ReactNode;
}) {
  if (!projectId)
    return <p className="warnings-empty">Open a paper to see its warnings.</p>;
  const { dismissed, off } = checks;
  // Before warnings had their own button, this was a check that could be skipped.
  const hidden = off.includes("warnings");
  return (
    <div className="warnings-panel">
      {hidden ? (
        <div className="warnings-note">
          <p>LaTeX warnings are hidden for this project.</p>
          <button
            type="button"
            className="check-link"
            onClick={() =>
              changeChecks(projectId, (current) => ({
                ...current,
                off: current.off.filter((id) => id !== "warnings"),
              }))
            }
          >
            Show Them
          </button>
        </div>
      ) : null}
      {children}
      {dismissed.length ? (
        <details className="warnings-dismissed">
          <summary>{dismissed.length} dismissed</summary>
          <ul>
            {dismissed.map((item) => (
              <li key={`${item.check}:${item.key}`}>
                <span>{item.finding.message}</span>
                <button
                  type="button"
                  className="check-link"
                  onClick={() => restoreFinding(projectId, item)}
                >
                  Bring Back
                </button>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {off.some((id) => id !== "warnings") ? (
        <div className="warnings-note">
          <p>Warnings from checks you skipped are not shown.</p>
          <button type="button" className="check-link" onClick={onOpenChecks}>
            Open Checks
          </button>
        </div>
      ) : null}
    </div>
  );
}
