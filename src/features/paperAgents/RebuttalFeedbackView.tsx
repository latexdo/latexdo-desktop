import { useState } from "react";
import type { RebuttalItem } from "../../types";
import { feedbackSubject, type RebuttalFeedback } from "./rebuttalFeedback";
import "./RebuttalFeedbackView.css";

/** What the sidebar needs to have the answers checked. */
export interface RebuttalFeedbackTools {
  feedback: Readonly<Record<string, RebuttalFeedback>>;
  /** The comment being checked now. */
  checking: string | null;
  error: string;
  onCheck: (id: string) => void;
  onCheckAll: () => void;
  onStop: () => void;
}

const addressedLabels: Record<RebuttalFeedback["addressed"], string> = {
  yes: "Answers the comment",
  partly: "Answers it only in part",
  no: "Does not answer the comment",
};
const confidenceLabels: Record<RebuttalFeedback["confidence"], string> = {
  high: "Convincing",
  medium: "Fairly convincing",
  low: "Not convincing",
};

export function RebuttalFeedbackView({
  item,
  feedback,
  onUseAnswer,
}: {
  item: RebuttalItem;
  feedback: RebuttalFeedback;
  onUseAnswer: (answer: string) => void;
}) {
  const [replaced, setReplaced] = useState<{ before: string; after: string } | null>(
    null,
  );
  const old = feedback.about !== feedbackSubject(item);
  const undo = replaced && item.authorComment === replaced.after ? replaced : null;
  return (
    <section className="rebuttal-feedback" aria-label="Feedback on your response">
      <p>
        <strong data-level={feedback.addressed}>
          {addressedLabels[feedback.addressed]}
        </strong>
        {" · "}
        <strong data-level={feedback.confidence}>
          {confidenceLabels[feedback.confidence]}
        </strong>
      </p>
      {old ? <p>You changed this item since. Check it again.</p> : null}
      {feedback.confidenceReason ? <p>{feedback.confidenceReason}</p> : null}
      {feedback.missing.length ? (
        <>
          <p>Still open:</p>
          <ul>
            {feedback.missing.map((point) => (
              <li key={point}>{point}</li>
            ))}
          </ul>
        </>
      ) : null}
      {feedback.tone ? <p>Tone: {feedback.tone}</p> : null}
      {feedback.changes.length ? (
        <>
          <p>Changes you say you made:</p>
          <ul>
            {feedback.changes.map(({ claim, quote }) => (
              <li key={claim}>
                {claim}{" "}
                {quote ? (
                  <q>{quote}</q>
                ) : (
                  <strong data-level="low">Not seen in the paper</strong>
                )}
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {feedback.betterAnswer ? (
        <details>
          <summary>Suggested response</summary>
          <p className="rebuttal-feedback-answer">{feedback.betterAnswer}</p>
          <button
            type="button"
            className="dialog-cancel"
            onClick={() => {
              if (undo) {
                setReplaced(null);
                onUseAnswer(undo.before);
                return;
              }
              setReplaced({ before: item.authorComment, after: feedback.betterAnswer });
              onUseAnswer(feedback.betterAnswer);
            }}
          >
            {undo ? "Undo" : "Use This Response"}
          </button>
        </details>
      ) : null}
    </section>
  );
}
