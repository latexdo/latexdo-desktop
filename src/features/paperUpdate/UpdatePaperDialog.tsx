import { useState } from "react";
import { CalendarDays, FileText, FlaskConical, RefreshCw } from "lucide-react";
import { Sheet } from "../../components/Sheet";
import type { PaperDate } from "./paperDates";
import "../../components/ProfileDialog.css"; // The switch.
import "./UpdatePaperDialog.css";

export interface PaperUpdate {
  dates: PaperDate[];
  /** Numbers whose script can run again. */
  results: number;
}

/** One button for everything in the paper that gets old. */
export function UpdatePaperDialog({
  dates,
  results,
  onClose,
  onUpdate,
}: PaperUpdate & {
  onClose: () => void;
  onUpdate: (choice: { dates: boolean; results: boolean }) => Promise<void>;
}) {
  const old = dates.filter(({ before, after }) => before !== after);
  const [withDates, setWithDates] = useState(old.length > 0);
  const [withResults, setWithResults] = useState(results > 0);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  const update = async () => {
    setBusy(true);
    setProblem("");
    try {
      await onUpdate({ dates: withDates, results: withResults });
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
      setBusy(false);
    }
  };

  return (
    <Sheet
      title="Update your paper"
      picture={
        <span className="update-paper-picture" aria-hidden="true">
          <RefreshCw size={34} strokeWidth={1.6} />
        </span>
      }
      onClose={busy ? undefined : onClose}
      footer={
        <>
          <button
            type="button"
            className="sheet-main"
            autoFocus
            disabled={busy}
            onClick={() => void update()}
          >
            {busy ? "Updating…" : "Update Paper"}
          </button>
          <button
            type="button"
            className="sheet-link"
            disabled={busy}
            onClick={onClose}
          >
            Cancel
          </button>
        </>
      }
    >
      <div className="sheet-rows">
        <label className="sheet-row">
          <CalendarDays size={20} strokeWidth={1.7} aria-hidden="true" />
          <span className="sheet-row-text">
            <strong>Date</strong>
            {old.length ? (
              old.map(({ start, before, after }) => (
                <small key={start}>
                  <s>{before.trim()}</s> → <b>{after.trim()}</b>
                </small>
              ))
            ) : (
              <small>
                {dates.length ? "Already today" : "No written date to change"}
              </small>
            )}
          </span>
          <input
            type="checkbox"
            role="switch"
            className="account-switch"
            aria-label="Date"
            disabled={!old.length || busy}
            checked={withDates}
            onChange={(event) => setWithDates(event.target.checked)}
          />
        </label>
        <label className="sheet-row">
          <FlaskConical size={20} strokeWidth={1.7} aria-hidden="true" />
          <span className="sheet-row-text">
            <strong>Results</strong>
            <small>
              {results
                ? `Runs your scripts again for ${results} ${results === 1 ? "number" : "numbers"}. You check them first.`
                : "No results linked to a script"}
            </small>
          </span>
          <input
            type="checkbox"
            role="switch"
            className="account-switch"
            aria-label="Results"
            disabled={!results || busy}
            checked={withResults}
            onChange={(event) => setWithResults(event.target.checked)}
          />
        </label>
        <div className="sheet-row">
          <FileText size={20} strokeWidth={1.7} aria-hidden="true" />
          <span className="sheet-row-text">
            <strong>PDF</strong>
            <small>Made again at the end</small>
          </span>
        </div>
      </div>
      {problem ? (
        <p className="update-paper-problem" role="alert">
          {problem}
        </p>
      ) : null}
    </Sheet>
  );
}
