import { useEffect, useState, type CSSProperties } from "react";
import {
  environmentIds,
  hasEnvironment,
} from "../../features/environments/environment";
import {
  environmentHints,
  environmentIcons,
  environmentNames,
} from "../../features/environments/environmentLooks";
import { texLetters } from "./texLetters";
import "./HelloScreen.css";

const greetings = [
  { language: "en", word: "Hello" },
  { language: "fr", word: "Bonjour" },
  { language: "es", word: "Hola" },
  { language: "it", word: "Ciao" },
  { language: "de", word: "Hallo" },
];
/** Written, read, and gone again: as long as the animation in the styles. */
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

/** The very first thing LatexDo shows: a greeting, and what can be done here. */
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
    >
      <svg
        key={turn}
        className="hello-word"
        viewBox={`-20 -760 ${width + 40} 1000`}
        role="img"
        aria-label={word}
        lang={language}
      >
        {letters.map(({ path, x }, index) => (
          <g key={x} transform={`translate(${x} 0) scale(1 -1)`}>
            <path
              d={`M${path}Z`}
              pathLength="1"
              style={{ "--after": `${index * 0.12}s` } as CSSProperties}
            />
          </g>
        ))}
      </svg>
      <ul className="hello-places" aria-label="What you can do here">
        {environmentIds.filter(hasEnvironment).map((id) => {
          const Icon = environmentIcons[id];
          return (
            <li key={id} title={environmentHints[id]}>
              <Icon size={22} strokeWidth={1.5} aria-hidden="true" />
              {environmentNames[id]}
            </li>
          );
        })}
      </ul>
      <button type="button" className="hello-start" autoFocus onClick={onStart}>
        Get Started
      </button>
    </div>
  );
}
