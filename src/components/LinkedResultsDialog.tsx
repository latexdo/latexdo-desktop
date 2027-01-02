import { useEffect, useRef, useState } from "react";
import type { LinkedResult } from "../../electron/linkedResults";
import type { LinkedResultsRunOutcome } from "../../electron/linkedResultsRun";
import { describeLinkedResult } from "../checks/linkedResults";
import "./LinkedResultsDialog.css";

interface Props {
  projectId: string;
  rootFile: string;
  /** Results that can be computed again. */
  results: LinkedResult[];
  /** Run all of them at once: choosing was done before. */
  wholePaper?: boolean;
  onClose: () => void;
  onAccepted: () => void;
}

type Review = Extract<LinkedResultsRunOutcome, { status: "review" }>;
type Step =
  | { name: "choose" }
  | { name: "running" }
  | { name: "failed"; message: string; output: string }
  | ({ name: "review" } & Review);

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Choose results, run their scripts, then accept or reject each new value. */
export function LinkedResultsDialog({
  projectId,
  rootFile,
  results,
  wholePaper = false,
  onClose,
  onAccepted,
}: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [step, setStep] = useState<Step>({ name: "choose" });
  const [selected, setSelected] = useState<ReadonlySet<string>>(
    () =>
      new Set(
        results
          .filter((r) => wholePaper || r.status !== "current")
          .map((result) => result.name),
      ),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  const toggle = (name: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (!next.delete(name)) next.add(name);
      return next;
    });

  const run = async () => {
    setError("");
    setStep({ name: "running" });
    try {
      const outcome = await window.latexdo.runLinkedResults(projectId, rootFile, [
        ...selected,
      ]);
      if (outcome.status === "review") {
        // New results are opt-in: they were not asked for.
        setSelected(
          new Set(
            outcome.proposals
              .filter((p) => p.oldValue !== undefined)
              .map((p) => p.name),
          ),
        );
        setStep({ name: "review", ...outcome });
      } else if (outcome.status === "failed") {
        setStep({ name: "failed", ...outcome });
      } else {
        setStep({ name: "choose" });
      }
    } catch (reason) {
      setStep({ name: "failed", message: errorMessage(reason), output: "" });
    }
  };

  const started = useRef(false);
  useEffect(() => {
    if (!wholePaper || started.current) return;
    started.current = true;
    void run();
    // Only when it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const accept = async (review: Review) => {
    setSaving(true);
    setError("");
    try {
      await window.latexdo.acceptLinkedResults(projectId, rootFile, review.runId, [
        ...selected,
      ]);
      onAccepted();
    } catch (reason) {
      setError(errorMessage(reason));
      setSaving(false);
    }
  };

  const cancelRun = () =>
    void window.latexdo
      .cancelLinkedResultsRun(projectId, rootFile)
      .catch((reason: unknown) => setError(errorMessage(reason)));

  const checkbox = (name: string) => (
    <input
      type="checkbox"
      aria-label={name}
      checked={selected.has(name)}
      onChange={() => toggle(name)}
    />
  );

  return (
    <dialog
      ref={ref}
      className="word-count-dialog linked-results-dialog"
      aria-labelledby="linked-results-title"
      onCancel={(event) => {
        event.preventDefault();
        // Escape must not leave a script running unseen.
        if (step.name !== "running" && !saving) onClose();
      }}
    >
      <header>
        <div>
          <h2 id="linked-results-title">Update linked results</h2>
          <p>
            {step.name === "review"
              ? "Nothing has changed yet. Choose the values to put in the paper."
              : "Run the scripts again and compare the values before they change."}
          </p>
        </div>
      </header>
      <div className="word-count-scroll" aria-live="polite">
        {step.name === "choose" ? (
          <table className="linked-results-table">
            <thead>
              <tr>
                <th />
                <th>Result</th>
                <th>Command</th>
                <th>Value</th>
              </tr>
            </thead>
            <tbody>
              {results.map((result) => (
                <tr key={result.name}>
                  <td>{checkbox(result.name)}</td>
                  <td>
                    {result.name}
                    <small>{describeLinkedResult(result)}</small>
                  </td>
                  <td>
                    <code>{result.command}</code>
                  </td>
                  <td>{result.value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
        {step.name === "running" ? (
          <p>Running the scripts. The paper keeps its current values meanwhile.</p>
        ) : null}
        {step.name === "failed" ? (
          <>
            <p role="alert">{step.message} No values were changed.</p>
            {step.output ? (
              <pre className="linked-results-output">{step.output}</pre>
            ) : null}
          </>
        ) : null}
        {step.name === "review" ? (
          <>
            <table className="linked-results-table">
              <thead>
                <tr>
                  <th />
                  <th>Result</th>
                  <th>Old value</th>
                  <th>New value</th>
                </tr>
              </thead>
              <tbody>
                {step.proposals.map(({ name, oldValue, newValue }) => (
                  <tr key={name} data-changed={oldValue !== newValue}>
                    <td>{checkbox(name)}</td>
                    <td>
                      {name}
                      {oldValue === undefined ? <small>New result</small> : null}
                      {oldValue === newValue ? <small>Same value</small> : null}
                    </td>
                    <td>{oldValue ?? "—"}</td>
                    <td>{newValue}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {step.ignored.length ? (
              <p className="word-count-hint">
                Also changed, but left alone because their own script did not run:{" "}
                {step.ignored.join(", ")}.
              </p>
            ) : null}
          </>
        ) : null}
        {error ? <p role="alert">{error}</p> : null}
      </div>
      <div className="dialog-actions">
        {step.name === "running" ? (
          <button type="button" className="dialog-cancel" onClick={cancelRun}>
            Stop
          </button>
        ) : (
          <button
            type="button"
            className="dialog-cancel"
            disabled={saving}
            onClick={onClose}
          >
            {step.name === "review" ? "Discard" : "Close"}
          </button>
        )}
        {step.name === "choose" ? (
          <button
            type="button"
            className="dialog-submit"
            disabled={!selected.size}
            onClick={() => void run()}
          >
            Run…
          </button>
        ) : null}
        {step.name === "failed" ? (
          <button
            type="button"
            className="dialog-submit"
            onClick={() => setStep({ name: "choose" })}
          >
            Back
          </button>
        ) : null}
        {step.name === "review" ? (
          <button
            type="button"
            className="dialog-submit"
            disabled={!selected.size || saving}
            onClick={() => void accept(step)}
          >
            Accept and Compile
          </button>
        ) : null}
      </div>
    </dialog>
  );
}
