import { BellOff, Brain, ThumbsDown, ThumbsUp, X, type LucideIcon } from "lucide-react";
import {
  forgetLearned,
  guesses,
  howRight,
  learned,
  learnedSize,
  leaningWords,
  quietSources,
  unlearn,
} from "./learner";
import { unwanted } from "./clues";
import "./needs.css";

function Words({
  icon: Icon,
  name,
  words,
}: {
  icon: LucideIcon;
  name: string;
  words: readonly string[];
}) {
  return words.length ? (
    <ul className="interests" aria-label={name}>
      <li className="needs-sign" title={name}>
        <Icon size={14} aria-hidden="true" />
      </li>
      {words.map((word) => (
        <li key={word}>
          {word}
          <button
            type="button"
            aria-label={`Forget ${word}`}
            title="Forget"
            onClick={() => unlearn(word)}
          >
            <X size={12} aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
  ) : null;
}

/** What LatexDo learned, in plain sight, and the way to take it back. */
export function LearnedRow() {
  const from = learned.use();
  const { more, less } = leaningWords(from);
  const quiet = quietSources(from, unwanted);
  const right = howRight(guesses.use());
  const size = Math.max(1, Math.round(learnedSize(from) / 1024));
  return (
    <div className="settings-row settings-row-stack">
      <span>
        <strong className="needs-head">
          <Brain size={15} aria-hidden="true" />
          Learned from you
        </strong>
        <small>
          {from.examples.length
            ? `${size} KB, only on this computer`
            : "Open, save or send away a paper, and it learns."}
        </small>
        {right ? (
          <small>
            {`Right ${right.right} of ${right.of} times, ${right.without} without learning`}
          </small>
        ) : null}
      </span>
      <Words icon={ThumbsUp} name="More" words={more} />
      <Words icon={ThumbsDown} name="Less" words={less} />
      <Words icon={BellOff} name="No longer pops up" words={quiet} />
      {from.examples.length ? (
        <button
          type="button"
          className="needs-forget"
          onClick={() => {
            if (window.confirm("Forget everything LatexDo learned from you?"))
              forgetLearned();
          }}
        >
          Forget all
        </button>
      ) : null}
    </div>
  );
}
