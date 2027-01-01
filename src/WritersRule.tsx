import { useEffect, useState } from "react";
import { Pause, Play } from "lucide-react";

/** True of papers, and of a window that has to begin again. */
export const writersRules = [
  "Every good paper needs a second draft. So does this window.",
  "When you are stuck, start with a blank page.",
  "A full stop is not the end of the paper.",
  "Lose the sentence. Keep the idea.",
  "If it broke, it was only a draft.",
  "Even Reviewer 2 takes a break.",
  "Look away for a minute. Then read it again.",
  "Nobody will ever see the first version.",
];

const typeMs = 38;
const eraseMs = 14;
const readMs = 5200;

/** As chosen in LatexDo, or for the whole computer. */
const isStill = () =>
  (document.documentElement.hasAttribute("data-reduce-motion") ||
    window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) ??
  false;

/** One rule that writes itself, and after a while makes room for the next. */
export function WritersRule() {
  const [still] = useState(isStill);
  const [index, setIndex] = useState(() =>
    Math.floor(Math.random() * writersRules.length),
  );
  const rule = writersRules[index];
  const [length, setLength] = useState(still ? rule.length : 0);
  const [erasing, setErasing] = useState(false);
  const [paused, setPaused] = useState(false);
  // It also waits for whoever is at it.
  const [held, setHeld] = useState(false);
  const next = () => {
    const following = (index + 1) % writersRules.length;
    setIndex(following);
    setErasing(false);
    setLength(still ? writersRules[following].length : 0);
  };

  const written = length === rule.length;
  useEffect(() => {
    if (still || paused || (held && written)) return;
    const timer = window.setTimeout(
      () => {
        if (erasing && length === 0) next();
        else if (erasing) setLength(length - 1);
        else if (written) setErasing(true);
        else setLength(length + 1);
      },
      // A breath after each sentence, as when someone writes.
      erasing ? eraseMs : written ? readMs : rule[length - 1] === "." ? 420 : typeMs,
    );
    return () => window.clearTimeout(timer);
    // `next` only reads what is listed here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [erasing, held, length, paused, rule, still]);

  return (
    <div className="writers-rules">
      <button
        type="button"
        className="writers-rule"
        aria-label={rule}
        title="Another rule"
        onClick={next}
        onPointerEnter={() => setHeld(true)}
        onPointerLeave={() => setHeld(false)}
        onFocus={() => setHeld(true)}
        onBlur={() => setHeld(false)}
      >
        <small>Rule no. {index + 1}</small>
        {/* All of it is there from the start, so nothing moves as it is written. */}
        <span data-writing={length < rule.length || undefined}>
          {rule.slice(0, length)}
          {still ? null : <i />}
          <span>{rule.slice(length)}</span>
        </span>
      </button>
      {still ? null : (
        <button
          type="button"
          className="writers-pause"
          aria-label={paused ? "Go on with the rules" : "Pause the rules"}
          title={paused ? "Go on" : "Pause"}
          onClick={() => {
            // What is being written is written to its end.
            if (!paused) {
              setErasing(false);
              setLength(rule.length);
            }
            setPaused(!paused);
          }}
        >
          {paused ? <Play size={16} /> : <Pause size={16} />}
        </button>
      )}
    </div>
  );
}
