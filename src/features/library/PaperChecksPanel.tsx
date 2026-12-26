import { useState } from "react";
import { FileCheck2, LoaderCircle, SearchX } from "lucide-react";
import type { Item } from "../../../electron/library/types";
import type { PaperCheck } from "./usePaperChecks";
import { creatorSummary, year } from "./view";

/** What the online check found for each paper, to accept or leave. */
export function PaperChecksPanel({
  checks,
  items,
  busy,
  onAccept,
  onTitle,
  onMerge,
  onRetry,
  onDismiss,
}: {
  checks: PaperCheck[];
  items: Item[];
  busy: boolean;
  onAccept: (checks: PaperCheck[], writeToPdf: boolean) => void;
  onTitle: (check: PaperCheck) => void;
  /** The paper was in the library already: put the PDF there. */
  onMerge: (check: PaperCheck) => void;
  onRetry: (item: Item) => void;
  onDismiss: (itemId: string) => void;
}) {
  const [writeToPdf, setWriteToPdf] = useState(true);
  const rows = checks.flatMap((check) => {
    const item = items.find((entry) => entry.id === check.itemId && !entry.deleted);
    return item ? [{ check, item }] : [];
  });
  if (!rows.length) return null;
  const matched = rows.filter(({ check }) => check.match && !check.match.duplicateId);
  const waiting = rows.filter(
    ({ check }) => check.state === "waiting" || check.state === "checking",
  ).length;
  const stored = matched.some(({ item }) =>
    item.attachments.some((entry) => entry.kind === "stored"),
  );
  return (
    <section className="reflib-checks reflib-card" aria-label="Papers checked online">
      <header>
        <strong role="status">
          {waiting
            ? `Looking online for ${waiting} ${waiting === 1 ? "paper" : "papers"}…`
            : "Checked online"}
        </strong>
        {stored ? (
          <label>
            <input
              type="checkbox"
              checked={writeToPdf}
              onChange={(event) => setWriteToPdf(event.target.checked)}
            />
            Also write the details into the library&apos;s copy of the PDF
          </label>
        ) : null}
        {matched.length > 1 ? (
          <button
            type="button"
            className="reflib-button reflib-primary"
            disabled={busy}
            onClick={() =>
              onAccept(
                matched.map(({ check }) => check),
                writeToPdf,
              )
            }
          >
            Accept all {matched.length}
          </button>
        ) : null}
      </header>
      <ul>
        {rows.map(({ check, item }) => {
          const duplicate = items.find(
            (entry) => entry.id === check.match?.duplicateId,
          );
          const details = check.match?.details;
          return (
            <li key={check.itemId}>
              {check.match ? (
                <FileCheck2 size={16} aria-hidden="true" />
              ) : check.state === "none" || check.state === "failed" ? (
                <SearchX size={16} aria-hidden="true" />
              ) : (
                <LoaderCircle size={16} className="spin" aria-hidden="true" />
              )}
              <div>
                <span className="reflib-muted">{item.title}</span>
                {details ? (
                  <>
                    <strong>{details.title}</strong>
                    <span>
                      {[
                        creatorSummary({ creators: details.creators ?? [] }),
                        year({ date: details.date ?? "" }),
                        // Of a preprint this is only "arXiv" once more.
                        details.arxiv
                          ? ""
                          : details.containerTitle || details.publisher,
                        details.doi || (details.arxiv ? `arXiv ${details.arxiv}` : ""),
                        `found in ${check.match!.service}`,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </>
                ) : check.state === "none" ? (
                  <span>
                    Not found online.
                    {check.title ? ` The PDF's title is “${check.title}”.` : ""}
                  </span>
                ) : check.state === "failed" ? (
                  <span className="reflib-outcome-error">{check.error}</span>
                ) : null}
                {duplicate ? (
                  <span>You already have this paper in this library.</span>
                ) : null}
              </div>
              <div className="reflib-add-actions">
                {duplicate ? (
                  <button
                    type="button"
                    className="reflib-button reflib-primary"
                    disabled={busy}
                    onClick={() => onMerge(check)}
                  >
                    Add the PDF to it
                  </button>
                ) : null}
                {details ? (
                  <button
                    type="button"
                    className={`reflib-button ${duplicate ? "" : "reflib-primary"}`}
                    disabled={busy}
                    onClick={() => onAccept([check], writeToPdf)}
                  >
                    Use these details
                  </button>
                ) : null}
                {check.state === "none" && check.title ? (
                  <button
                    type="button"
                    className="reflib-button"
                    disabled={busy}
                    onClick={() => onTitle(check)}
                  >
                    Use that title
                  </button>
                ) : null}
                {check.state === "failed" ? (
                  <button
                    type="button"
                    className="reflib-button"
                    onClick={() => onRetry(item)}
                  >
                    Try again
                  </button>
                ) : null}
                <button
                  type="button"
                  className="reflib-link-button"
                  onClick={() => onDismiss(check.itemId)}
                >
                  {details ? "Leave as it is" : "Close"}
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
