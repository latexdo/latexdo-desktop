import { useEffect, useState, type CSSProperties } from "react";
import { texLetters } from "./texLetters";
import "./HelloScreen.css";

const greetings = [
  { language: "en", word: "Hello" },
  { language: "fr", word: "Bonjour" },
  { language: "es", word: "Hola" },
  { language: "it", word: "Ciao" },
  { language: "de", word: "Hallo" },
];
/** Typed, typeset, read, and gone again: as long as the animation in the styles. */
const timePerWord = 4600;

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

/** Where each letter stands, and how wide the word is. */
function typeset(word: string) {
  let width = 0;
  const letters = [...word].map((letter) => {
    const { path, width: advance } = texLetters[letter]!;
    const x = width;
    width += advance;
    return { path, x };
  });
  return { letters, width };
}

/** The very first thing LatexDo shows, and what it does: source becomes a page. */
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
  const { letters, width } = typeset(word);
  const source = `\\title{${word}}`;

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
      <div key={turn} className="hello-scene" lang={language}>
        <code
          className="hello-source"
          aria-hidden="true"
          style={{ "--letters": source.length } as CSSProperties}
        >
          <span>
            <b>\title</b>
            {"{"}
            {word}
            {"}"}
          </span>
        </code>
        <div className="hello-page">
          <svg
            className="hello-word"
            viewBox={`0 -760 ${width} 1000`}
            role="img"
            aria-label={word}
          >
            {letters.map(({ path, x }, index) => (
              <g key={x} transform={`translate(${x} 0) scale(1 -1)`}>
                <path
                  d={`M${path}Z`}
                  style={{ animationDelay: `${1.5 + index * 0.05}s` }}
                />
              </g>
            ))}
          </svg>
          <i />
          <i />
          <i />
          <i />
          <i />
        </div>
      </div>
      {/* A click anywhere starts, and this one is for the keyboard. */}
      <button type="button" className="hello-start" autoFocus>
        Get Started
      </button>
    </div>
  );
}
