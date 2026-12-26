import {
  CircleCheck,
  CircleMinus,
  Clock3,
  LoaderCircle,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import {
  changeReviewedPaper,
  type Outcome,
  type ReviewedPaper,
} from "./reviewedPapers";

export const outcomeNames: Record<Outcome, string> = {
  waiting: "Waiting",
  accepted: "Accepted",
  absent: "Not accepted",
};

export function OutcomeIcon({ outcome }: { outcome: Outcome }) {
  const Icon =
    outcome === "accepted" ? CircleCheck : outcome === "absent" ? CircleMinus : Clock3;
  return <Icon size={15} className={`outcome-icon is-${outcome}`} aria-hidden="true" />;
}

const order: Outcome[] = ["accepted", "absent", "waiting"];

/** The papers someone reviews, with what became of each. */
export function ReviewOverview({
  papers,
  adding,
  onAdd,
  onOpen,
  onDelete,
}: {
  papers: readonly ReviewedPaper[];
  adding: boolean;
  onAdd: () => void;
  onOpen: (paper: ReviewedPaper) => void;
  onDelete: (paper: ReviewedPaper) => void;
}) {
  const [chosen, setChosen] = useState<Outcome | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const shown = papers.filter((paper) => !chosen || paper.outcome === chosen);
  return (
    <div className="review-overview">
      <header>
        <h1>Your reviews</h1>
        <button
          type="button"
          className="reviewing-choose is-small"
          disabled={adding}
          onClick={onAdd}
        >
          {adding ? (
            <LoaderCircle className="spin" size={15} aria-hidden="true" />
          ) : (
            <Plus size={15} strokeWidth={2.4} aria-hidden="true" />
          )}
          Add Paper
        </button>
      </header>
      <ReviewNumbers papers={papers} chosen={chosen} onChoose={setChosen} />
      <ul className="review-papers" aria-label="Papers you review">
        {(shown.length ? shown : papers).map((paper) => (
          <li key={paper.id}>
            {renaming === paper.id ? (
              <input
                className="review-paper-name"
                aria-label="Title"
                defaultValue={paper.title}
                maxLength={400}
                autoFocus
                onKeyDown={(event) => {
                  if (event.key === "Escape") event.currentTarget.value = paper.title;
                  if (event.key === "Enter" || event.key === "Escape")
                    event.currentTarget.blur();
                }}
                onBlur={(event) => {
                  const title = event.currentTarget.value.trim();
                  if (title && title !== paper.title)
                    changeReviewedPaper(paper.id, { title });
                  setRenaming(null);
                }}
              />
            ) : (
              <button
                type="button"
                className="review-paper-open"
                onClick={() => onOpen(paper)}
              >
                {paper.title}
              </button>
            )}
            <button
              type="button"
              className="review-paper-tool"
              aria-label={`Rename ${paper.title}`}
              title="Rename"
              onClick={() => setRenaming(paper.id)}
            >
              <Pencil size={14} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="review-paper-tool is-delete"
              aria-label={`Delete ${paper.title}`}
              title="Delete"
              onClick={() => onDelete(paper)}
            >
              <Trash2 size={15} aria-hidden="true" />
            </button>
            <div
              className="reviewing-outcome"
              role="group"
              aria-label={`What became of ${paper.title}`}
            >
              {(["waiting", "accepted", "absent"] as const).map((outcome) => (
                <button
                  key={outcome}
                  type="button"
                  aria-pressed={paper.outcome === outcome}
                  aria-label={outcomeNames[outcome]}
                  title={outcomeNames[outcome]}
                  onClick={() => changeReviewedPaper(paper.id, { outcome })}
                >
                  <OutcomeIcon outcome={outcome} />
                </button>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** How many there are; each number shows its papers where that is possible. */
export function ReviewNumbers({
  papers,
  chosen = null,
  onChoose,
}: {
  papers: readonly ReviewedPaper[];
  chosen?: Outcome | null;
  onChoose?: (outcome: Outcome | null) => void;
}) {
  const count = (outcome: Outcome) =>
    papers.filter((paper) => paper.outcome === outcome).length;
  return (
    <div className="review-tiles">
      <div className="review-tile is-main">
        <strong>{papers.length}</strong>
        <span>Reviewed</span>
      </div>
      {order.map((outcome) => {
        const inside = (
          <>
            <strong>{count(outcome)}</strong>
            <span>
              <OutcomeIcon outcome={outcome} />
              {outcomeNames[outcome]}
            </span>
          </>
        );
        return onChoose ? (
          <button
            key={outcome}
            type="button"
            className="review-tile"
            aria-pressed={chosen === outcome}
            disabled={!count(outcome)}
            onClick={() => onChoose(chosen === outcome ? null : outcome)}
          >
            {inside}
          </button>
        ) : (
          <div key={outcome} className="review-tile">
            {inside}
          </div>
        );
      })}
    </div>
  );
}
