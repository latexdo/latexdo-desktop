import { Feather, X } from "lucide-react";
import { useState } from "react";
import "../features/onboarding/tips/featureTips.css";
import { notify } from "../features/notifications/notifications";
import {
  answerLite,
  describeComputer,
  isWeak,
  liteWasAnswered,
  switchLite,
  type Computer,
} from "./lite";

/** Saves everything first; when that fails, nothing changes. */
export async function openLite(save?: () => Promise<void>): Promise<void> {
  try {
    await save?.();
    switchLite(true);
  } catch {
    notify("Your paper could not be saved, so LatexDo stayed as it is.", {
      severity: "error",
    });
  }
}

/** Offered once, and only on a computer the full LatexDo is heavy for. */
export function useLiteOffer(computer: Computer | null, ready: boolean) {
  const [answered, setAnswered] = useState(liteWasAnswered);
  return {
    shown: ready && !answered && computer !== null && isWeak(computer),
    answer: () => {
      answerLite();
      setAnswered(true);
    },
  };
}

export function LiteOffer({
  computer,
  save,
  onAnswer,
}: {
  computer: Computer;
  save: () => Promise<void>;
  onAnswer: () => void;
}) {
  return (
    <aside className="feature-tip" role="complementary" aria-labelledby="lite-offer">
      <button
        type="button"
        className="feature-tip-close"
        onClick={onAnswer}
        aria-label="Not now"
        title="Not now"
      >
        <X size={14} />
      </button>
      <div className="feature-tip-badge" aria-hidden="true">
        <Feather size={20} strokeWidth={1.8} />
      </div>
      <div className="feature-tip-text">
        <h3 id="lite-offer">LatexDo Lite suits this computer</h3>
        <p>
          It has {describeComputer(computer)}. Lite is only writing and the PDF, so it
          stays quick. You can come back at any time.
        </p>
        <div className="feature-tip-actions">
          <button
            type="button"
            className="feature-tip-primary"
            onClick={() => {
              onAnswer();
              void openLite(save);
            }}
          >
            Use Lite
          </button>
          <button type="button" className="feature-tip-secondary" onClick={onAnswer}>
            Not now
          </button>
        </div>
      </div>
    </aside>
  );
}

/** The way there for everyone, in Settings. */
export function LiteSettingsRow({
  computer,
  save,
}: {
  computer: Computer | null;
  save: () => Promise<void>;
}) {
  if (window.latexdo?.runtime === "browser") return null;
  return (
    <div className="settings-row">
      <span>
        <strong>LatexDo Lite</strong>
        <small className="settings-value">
          {computer && isWeak(computer)
            ? "Suggested for this computer"
            : "Only writing and the PDF, for an older computer"}
        </small>
      </span>
      <button
        type="button"
        className="dialog-cancel"
        onClick={() => void openLite(save)}
      >
        Open
      </button>
    </div>
  );
}
