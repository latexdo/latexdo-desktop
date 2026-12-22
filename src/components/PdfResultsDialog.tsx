import { useEffect, useRef, useState } from "react";
import type { PdfResult, PdfResultsReport } from "../../electron/linkedResultsPdf";
import type {
  ReproducedResult,
  ReproductionOutcome,
} from "../../electron/linkedResultsReproduce";
import "./LinkedResultsDialog.css";

const matchLabels: Record<PdfResult["inputs"][number]["match"], string> = {
  same: "same file",
  different: "different file",
  missing: "not in this folder",
  unrecorded: "never recorded",
};

const verdictLabels: Record<ReproducedResult["verdict"], string> = {
  same: "Reproduced",
  close: "Close, within 1%",
  different: "Different value",
  failed: "Could not be run",
  "not-run": "Not run",
};

type Reproduction =
  | { state: "idle"; error?: string }
  | { state: "running"; message: string }
  | ({ state: "done" } & Extract<ReproductionOutcome, { status: "done" }>);

function valueComparison(result: PdfResult): string {
  if (result.localValue === undefined) return "—";
  return result.localValue === result.value
    ? `${result.localValue} (same)`
    : `${result.localValue} (different)`;
}

/** What a PDF says about its results, next to the open paper folder. */
export function PdfResultsDialog({
  report,
  onClose,
}: {
  report: PdfResultsReport & { fileName: string; inspectionId: string };
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [reproduction, setReproduction] = useState<Reproduction>({ state: "idle" });
  const running = reproduction.state === "running";

  const reproduce = async () => {
    setReproduction({ state: "running", message: "Checking Docker" });
    const unsubscribe = window.latexdo.onReproductionProgress((message) =>
      setReproduction({ state: "running", message }),
    );
    try {
      const outcome = await window.latexdo.reproducePdfResults(report.inspectionId);
      setReproduction(
        outcome.status === "done" ? { state: "done", ...outcome } : { state: "idle" },
      );
    } catch (error) {
      setReproduction({
        state: "idle",
        error: error instanceof Error ? error.message : String(error),
      });
    } finally {
      unsubscribe();
    }
  };
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={ref}
      className="word-count-dialog linked-results-dialog"
      aria-labelledby="pdf-results-title"
      onCancel={(event) => {
        event.preventDefault();
        // Escape must not leave containers running unseen.
        if (!running) onClose();
      }}
    >
      <header>
        <div>
          <h2 id="pdf-results-title">Results in {report.fileName}</h2>
          <p>
            {reproduction.state === "done"
              ? "Computed again from the authors' code. The same value shows that a result can be reproduced, not that it is correct."
              : "Reported by the PDF's authors and compared with the open folder. Nothing was run, so this does not show that a result is correct."}
          </p>
        </div>
      </header>
      <div className="word-count-scroll">
        {report.repository ? (
          <p>
            Code: <code>{report.repository}</code>
          </p>
        ) : null}
        {report.problems.map((problem) => (
          <p key={problem} role="alert">
            {problem}
          </p>
        ))}
        {reproduction.state === "idle" && reproduction.error ? (
          <p role="alert">{reproduction.error}</p>
        ) : null}
        {running ? <p role="status">{reproduction.message}</p> : null}
        {reproduction.state === "done" ? (
          <>
            <table className="linked-results-table linked-results-pdf">
              <thead>
                <tr>
                  <th>Result</th>
                  <th>In the PDF</th>
                  <th>Computed again</th>
                  <th>Outcome</th>
                </tr>
              </thead>
              <tbody>
                {reproduction.results.map((result) => (
                  <tr key={result.name}>
                    <td>{result.name}</td>
                    <td>{result.reported}</td>
                    <td>{result.reproduced ?? "—"}</td>
                    <td>
                      {verdictLabels[result.verdict]}
                      {result.detail ? <small>{result.detail}</small> : null}
                      {result.differentInputs.length ? (
                        <small>
                          Not the files the authors recorded:{" "}
                          {result.differentInputs.join(", ")}
                        </small>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {reproduction.output ? (
              <details>
                <summary>Output</summary>
                <pre className="linked-results-output">{reproduction.output}</pre>
              </details>
            ) : null}
            <h3>Reported by the authors</h3>
          </>
        ) : null}
        <table className="linked-results-table linked-results-pdf">
          <thead>
            <tr>
              <th>Result</th>
              <th>In the PDF</th>
              <th>In this folder</th>
              <th>Script and data</th>
            </tr>
          </thead>
          <tbody>
            {report.results.map((result) => (
              <tr key={result.name}>
                <td>
                  {result.name}
                  {result.command ? <small>{result.command}</small> : null}
                </td>
                <td>
                  {result.value}
                  {result.recordedAt ? (
                    <small>Recorded {result.recordedAt.slice(0, 10)}</small>
                  ) : (
                    <small>Never recorded</small>
                  )}
                  {result.commit ? (
                    <small>
                      Commit {result.commit.slice(0, 10)}
                      {result.uncommittedChanges ? ", with uncommitted changes" : ""}
                    </small>
                  ) : null}
                  {result.changedAfterRecording ? (
                    <small>Value edited after it was recorded</small>
                  ) : null}
                </td>
                <td>{valueComparison(result)}</td>
                <td>
                  {result.inputs.length
                    ? result.inputs.map((input) => (
                        <div key={input.path}>
                          {input.path}
                          <small>{matchLabels[input.match]}</small>
                        </div>
                      ))
                    : "None given"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="dialog-actions">
        {running ? (
          <button
            type="button"
            className="dialog-cancel"
            onClick={() => void window.latexdo.cancelReproduction()}
          >
            Stop
          </button>
        ) : (
          <button type="button" className="dialog-cancel" onClick={onClose}>
            Close
          </button>
        )}
        {report.reproducible && !running ? (
          <button
            type="button"
            className="dialog-submit"
            onClick={() => void reproduce()}
          >
            Reproduce in Docker…
          </button>
        ) : null}
      </div>
    </dialog>
  );
}
