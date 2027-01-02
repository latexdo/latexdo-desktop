import { useEffect, useRef, useState } from "react";
import type { PdfResult, PdfResultsReport } from "../../electron/linkedResultsPdf";
import type {
  ReproducedResult,
  ReproductionOutcome,
} from "../../electron/linkedResultsReproduce";
import { valueDifference } from "../../electron/resultValues";
import type { OpenProject } from "../types";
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

/** Your value, and how far it is from theirs. */
function valueComparison(mine: string, theirs: string): string {
  if (mine === theirs) return `${mine} (same)`;
  return `${mine} (${valueDifference(mine, theirs) ?? "different"})`;
}

/** What a PDF says about its results: reuse, reproduce or compare with them. */
export function PdfResultsDialog({
  report,
  onClose,
  onUseBaselines,
  onOpenPaper,
}: {
  report: PdfResultsReport & { fileName: string; inspectionId: string };
  onClose: () => void;
  /** Saves their values in the open paper, each next to one of its own. */
  onUseBaselines: (
    choices: Array<{ result: string; compareWith: string }>,
  ) => Promise<void>;
  onOpenPaper: (opened: { project: OpenProject; found: boolean }) => Promise<void>;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [reproduction, setReproduction] = useState<Reproduction>({ state: "idle" });
  const [comparisons, setComparisons] = useState<ReadonlyMap<string, string>>(
    () =>
      new Map(
        report.results
          .filter(({ name }) => report.local.some((mine) => mine.name === name))
          .map(({ name }) => [name, name]),
      ),
  );
  const running = reproduction.state === "running";

  const attempt = async (message: string, action: () => Promise<void>) => {
    setReproduction({ state: "running", message });
    try {
      await action();
      setReproduction({ state: "idle" });
    } catch (error) {
      setReproduction({
        state: "idle",
        error: error instanceof Error ? error.message : String(error),
      });
    }
  };
  const openPaper = () =>
    attempt("Downloading the paper and its code", async () => {
      const opened = await window.latexdo.openPaperFromPdf(report.inspectionId);
      if (opened) await onOpenPaper(opened);
    });
  const saveBaselines = () =>
    attempt("Saving the baselines", () =>
      onUseBaselines(
        [...comparisons].map(([result, compareWith]) => ({ result, compareWith })),
      ),
    );
  const compareWith = (result: string, mine: string) =>
    setComparisons((current) => {
      const next = new Map(current);
      if (mine) next.set(result, mine);
      else next.delete(result);
      return next;
    });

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
              : "Reported by the PDF's authors. Nothing was run, so this does not show that a result is correct."}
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
              <th>Your result</th>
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
                <td>
                  {report.local.length ? (
                    <select
                      aria-label={`Compare ${result.name} with`}
                      value={comparisons.get(result.name) ?? ""}
                      disabled={running}
                      onChange={(event) => compareWith(result.name, event.target.value)}
                    >
                      <option value="">Do not compare</option>
                      {report.local.map(({ name }) => (
                        <option key={name}>{name}</option>
                      ))}
                    </select>
                  ) : (
                    "—"
                  )}
                  {report.local
                    .filter(({ name }) => name === comparisons.get(result.name))
                    .map(({ name, value }) => (
                      <small key={name}>{valueComparison(value, result.value)}</small>
                    ))}
                </td>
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
        {comparisons.size && !running ? (
          <button
            type="button"
            className="dialog-cancel"
            onClick={() => void saveBaselines()}
          >
            Use as Baselines
          </button>
        ) : null}
        {report.repository && !running ? (
          <button
            type="button"
            className="dialog-submit"
            onClick={() => void openPaper()}
          >
            Edit This Paper…
          </button>
        ) : null}
        {report.reproducible && !running ? (
          <button
            type="button"
            className="dialog-cancel"
            onClick={() => void reproduce()}
          >
            Reproduce in Docker…
          </button>
        ) : null}
      </div>
    </dialog>
  );
}
