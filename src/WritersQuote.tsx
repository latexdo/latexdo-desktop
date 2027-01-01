import { useEffect, useState } from "react";
import { Pause, Play } from "lucide-react";
import { writersQuotes } from "./writersQuotes";

const typeMs = 38;
const eraseMs = 14;
const readMs = 5200;

/** As chosen in LatexDo, or for the whole computer. */
const isStill = () =>
  (document.documentElement.hasAttribute("data-reduce-motion") ||
    window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) ??
  false;

/** One quote that writes itself, and after a while makes room for the next. */
export function WritersQuote() {
  const [still] = useState(isStill);
  const [index, setIndex] = useState(() =>
    Math.floor(Math.random() * writersQuotes.length),
  );
  const { text: quote, by, from } = writersQuotes[index]!;
  const [length, setLength] = useState(still ? quote.length : 0);
  const [erasing, setErasing] = useState(false);
  const [paused, setPaused] = useState(false);
  // It also waits for whoever is at it.
  const [held, setHeld] = useState(false);
  const next = () => {
    const following = (index + 1) % writersQuotes.length;
    setIndex(following);
    setErasing(false);
    setLength(still ? writersQuotes[following]!.text.length : 0);
  };

  const written = length === quote.length;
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
      erasing ? eraseMs : written ? readMs : quote[length - 1] === "." ? 420 : typeMs,
    );
    return () => window.clearTimeout(timer);
    // `next` only reads what is listed here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [erasing, held, length, paused, quote, still]);

  return (
    <div className="writers-quotes">
      <button
        type="button"
        className="writers-quote"
        aria-label={`${quote} ${by}, ${from}`}
        title={from}
        onClick={next}
        onPointerEnter={() => setHeld(true)}
        onPointerLeave={() => setHeld(false)}
        onFocus={() => setHeld(true)}
        onBlur={() => setHeld(false)}
      >
        {/* All of it is there from the start, so nothing moves as it is written. */}
        <span data-writing={length < quote.length || undefined}>
          {quote.slice(0, length)}
          {still ? null : <i />}
          <span>{quote.slice(length)}</span>
        </span>
        <small>{by}</small>
      </button>
      {still ? null : (
        <button
          type="button"
          className="writers-pause"
          aria-label={paused ? "Go on with the quotes" : "Pause the quotes"}
          title={paused ? "Go on" : "Pause"}
          onClick={() => {
            // What is being written is written to its end.
            if (!paused) {
              setErasing(false);
              setLength(quote.length);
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
