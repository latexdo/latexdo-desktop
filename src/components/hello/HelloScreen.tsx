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
import { EnvironmentPicture } from "../../features/environments/EnvironmentPicture";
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

/** How far a card stands from the front one, the shortest way around. */
const away = (index: number, front: number, count: number) => {
  const half = Math.floor(count / 2);
  return ((index - front + count + half) % count) - half;
};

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
  // The greeting changes with the card, so both begin and end together.
  const [{ turn, front }, setShown] = useState({ turn: 0, front: 0 });
  const show = (next: number) =>
    setShown((now) => ({ turn: now.turn + 1, front: next }));
  const [environments] = useState(() => environmentIds.filter(hasEnvironment));
  const { language, word } = words[turn % words.length]!;
  const { letters, width } = typeset(word);
  const count = environments.length;

  // Someone who picks a card gets the whole time to look at it.
  useEffect(() => {
    if (still) return;
    const timer = window.setTimeout(
      () => setShown((now) => ({ turn: now.turn + 1, front: (now.front + 1) % count })),
      timePerWord,
    );
    return () => window.clearTimeout(timer);
  }, [still, turn, count]);

  return (
    <div
      className={`hello ${still ? "is-still" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label={`Welcome to ${productName}`}
      onKeyDown={(event) => {
        const step = { ArrowRight: 1, ArrowLeft: count - 1 }[event.key];
        if (step) show((front + step) % count);
      }}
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
      <div className="hello-cards" role="group" aria-label="What you can do here">
        {environments.map((id, index) => {
          const distance = away(index, front, count);
          const Icon = environmentIcons[id];
          return (
            <button
              key={id}
              type="button"
              className="hello-card"
              aria-pressed={!distance}
              aria-label={`${environmentNames[id]}: ${environmentHints[id]}`}
              style={
                { "--away": distance, "--far": Math.abs(distance) } as CSSProperties
              }
              onClick={() => {
                if (distance) show(index);
              }}
            >
              <EnvironmentPicture
                key={distance ? "waiting" : "playing"}
                of={id}
                still={still || Boolean(distance)}
              />
              <span>
                <Icon size={20} aria-hidden="true" />
                <strong>{environmentNames[id]}</strong>
                <small>{environmentHints[id]}</small>
              </span>
            </button>
          );
        })}
      </div>
      <button type="button" className="hello-start" autoFocus onClick={onStart}>
        Get Started
      </button>
    </div>
  );
}
