import { useEffect, useRef } from "react";
import type { PdfResult, PdfResultsReport } from "../../electron/linkedResultsPdf";
import "./LinkedResultsDialog.css";

const matchLabels: Record<PdfResult["inputs"][number]["match"], string> = {
  same: "same file",
  different: "different file",
  missing: "not in this folder",
  unrecorded: "never recorded",
};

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
  report: PdfResultsReport & { fileName: string };
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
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
        onClose();
      }}
    >
      <header>
        <div>
          <h2 id="pdf-results-title">Results in {report.fileName}</h2>
          <p>
            Reported by the PDF's authors and compared with the open folder. Nothing was
            run, so this does not show that a result is correct.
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
        <button type="button" className="dialog-submit" onClick={onClose}>
          Close
        </button>
      </div>
    </dialog>
  );
}
