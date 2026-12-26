import { useEffect, useMemo, useState } from "react";
import { handwrite } from "./handwriting";
import "./HelloScreen.css";

const greetings = [
  { language: "en", word: "hello" },
  { language: "fr", word: "bonjour" },
  { language: "es", word: "hola" },
  { language: "it", word: "ciao" },
  { language: "de", word: "hallo" },
];
/** Written, read, and gone again: as long as the animation in the styles. */
const timePerWord = 4200;

/** Everyone is greeted in their own language first. */
export function greetingsFor(language: string) {
  const own = greetings.findIndex((item) =>
    language.toLowerCase().startsWith(item.language),
  );
  return own > 0
    ? [greetings[own]!, ...greetings.filter((_, index) => index !== own)]
    : greetings;
}

const wantsStillness = () =>
  document.documentElement.hasAttribute("data-reduce-motion") ||
  Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);

/** The very first thing LatexDo shows: a greeting that writes itself. */
export function HelloScreen({
  productName,
  onStart,
}: {
  productName: string;
  onStart: () => void;
}) {
  const [words] = useState(() => greetingsFor(navigator.language || "en"));
  const [still] = useState(wantsStillness);
  const [turn, setTurn] = useState(0);
  const { language, word } = words[turn % words.length]!;
  const { path, dots, width } = useMemo(() => handwrite(word), [word]);

  useEffect(() => {
    if (still) return;
    const timer = window.setInterval(() => setTurn((now) => now + 1), timePerWord);
    return () => window.clearInterval(timer);
  }, [still]);

  return (
    <div
      className={`hello ${still ? "is-still" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label={`Welcome to ${productName}`}
      onClick={onStart}
    >
      <svg
        key={turn}
        className="hello-word"
        viewBox={`-30 -135 ${width + 60} 195`}
        role="img"
        aria-label={word}
        lang={language}
      >
        <defs>
          <linearGradient id="hello-ink" x1="0" x2="1" y1="0" y2="0.4">
            <stop offset="0" className="hello-ink-start" />
            <stop offset="1" className="hello-ink-end" />
          </linearGradient>
        </defs>
        <g transform="skewX(-10)">
          <path d={path} pathLength={1} stroke="url(#hello-ink)" />
          {dots.map(([x, y]) => (
            <circle key={x} cx={x} cy={y} r={6} fill="url(#hello-ink)" />
          ))}
        </g>
      </svg>
      {/* A click anywhere starts, and this one is for the keyboard. */}
      <button type="button" className="hello-start" autoFocus>
        Get Started
      </button>
    </div>
  );
}
