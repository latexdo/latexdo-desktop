import { ArrowUpRight, LoaderCircle, RefreshCw } from "lucide-react";
import { useState } from "react";
import { OwnPapersCard } from "../wellbeing/OwnPapersCard";
import { checkOutcomes, loadVenueChecks, venueTotals } from "./outcomes";
import { OutcomeIcon, outcomeNames } from "./ReviewEnvironment";
import type { Outcome, ReviewedPaper } from "./reviewedPapers";

const order: Outcome[] = ["accepted", "absent", "waiting"];

/** How the papers someone reviewed did, in total and per conference. */
export function ReviewOverview({
  papers,
  onOpen,
}: {
  papers: readonly ReviewedPaper[];
  onOpen: (paper: ReviewedPaper) => void;
}) {
  const [checking, setChecking] = useState(false);
  const [said, setSaid] = useState("");

  const check = async () => {
    setChecking(true);
    setSaid("");
    try {
      const news = await checkOutcomes({ force: true });
      // Asked for and shown right here: no card for it as well.
      setSaid(news.length ? "Up to date" : "Nothing new yet");
    } catch {
      setSaid("Could not check. Try again later.");
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="review-overview">
      <header>
        <h1>Your reviews</h1>
        <span role="status">{said}</span>
        <button
          type="button"
          className="reviewing-tool"
          aria-label="Look for new results"
          title="Look for new results"
          disabled={checking}
          onClick={() => void check()}
        >
          {checking ? (
            <LoaderCircle className="spin" size={16} />
          ) : (
            <RefreshCw size={16} />
          )}
        </button>
      </header>

      <ReviewNumbers papers={papers} onOpen={onOpen} />
      <OwnPapersCard />
    </div>
  );
}

export function ReviewNumbers({
  papers,
  onOpen,
}: {
  papers: readonly ReviewedPaper[];
  onOpen: (paper: ReviewedPaper) => void;
}) {
  const [chosen, setChosen] = useState<Outcome | null>(null);
  const count = (outcome: Outcome) =>
    papers.filter((paper) => paper.outcome === outcome).length;
  const totals = venueTotals(papers, loadVenueChecks());
  const most = Math.max(...totals.map((line) => line.reviewed));
  return (
    <>
      <div className="review-tiles">
        <div className="review-tile is-main">
          <strong>{papers.length}</strong>
          <span>Reviewed</span>
        </div>
        {order.map((outcome) => (
          <button
            key={outcome}
            type="button"
            className="review-tile"
            aria-pressed={chosen === outcome}
            disabled={!count(outcome)}
            onClick={() => setChosen(chosen === outcome ? null : outcome)}
          >
            <strong>{count(outcome)}</strong>
            <span>
              <OutcomeIcon outcome={outcome} />
              {outcomeNames[outcome]}
            </span>
          </button>
        ))}
      </div>

      {chosen ? (
        <ul className="review-chosen">
          {papers
            .filter((paper) => paper.outcome === chosen)
            .map((paper) => (
              <li key={paper.id}>
                <button type="button" onClick={() => onOpen(paper)}>
                  <strong>{paper.title}</strong>
                  <span>{[paper.venue, paper.year].filter(Boolean).join(" ")}</span>
                </button>
              </li>
            ))}
        </ul>
      ) : null}

      <h2>By conference</h2>
      <ul className="review-venues">
        {totals.map((line) => {
          const name = [line.venue || "No conference", line.year]
            .filter(Boolean)
            .join(" ");
          return (
            <li key={name}>
              <strong>{name}</strong>
              <div
                className="review-bar"
                role="img"
                aria-label={order
                  .filter((outcome) => line[outcome])
                  .map((outcome) => `${line[outcome]} ${outcomeNames[outcome]}`)
                  .join(", ")}
                style={{ width: `${(100 * line.reviewed) / most}%` }}
              >
                {order.map((outcome) =>
                  line[outcome] ? (
                    <i
                      key={outcome}
                      className={`is-${outcome}`}
                      title={`${line[outcome]} ${outcomeNames[outcome]}`}
                      style={{ flex: line[outcome] }}
                    />
                  ) : null,
                )}
              </div>
              <span>
                {line.accepted + line.absent
                  ? `${line.accepted} of ${line.accepted + line.absent}`
                  : "Waiting"}
              </span>
              {line.url && line.program ? (
                <button
                  type="button"
                  title="Open the list of the conference"
                  onClick={() => void window.latexdo.openExternalUrl(line.url!)}
                >
                  {line.program.toLocaleString()} accepted in all
                  <ArrowUpRight size={12} aria-hidden="true" />
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>
    </>
  );
}
