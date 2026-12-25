import { useEffect, useState } from "react";
import "./CompilingScene.css";

/** What happens in the kitchen, by how far the compile is. */
const steps = [
  { from: 0, text: "Gathering the ingredients…" },
  { from: 15, text: "Chopping the sections…" },
  { from: 35, text: "Stirring in the equations…" },
  { from: 55, text: "Adding a pinch of citations…" },
  { from: 75, text: "Letting it simmer…" },
  { from: 92, text: "Plating your PDF…" },
];

export function compilingStep(progress: number): string {
  return [...steps].reverse().find((step) => progress >= step.from)!.text;
}

function Pot() {
  return (
    <svg className="compiling-pot" viewBox="0 0 120 110" aria-hidden="true">
      <g className="compiling-steam">
        <path d="M44 34c-6-7 6-11 0-19" />
        <path d="M60 32c-6-7 6-11 0-19" />
        <path d="M76 34c-6-7 6-11 0-19" />
      </g>
      <g className="compiling-letters">
        <text x="38" y="48">
          ∑
        </text>
        <text x="55" y="48">
          T
        </text>
        <text x="72" y="48">
          π
        </text>
      </g>
      <g className="compiling-lid">
        <path d="M26 50h68c-4-10-18-14-34-14s-30 4-34 14z" />
        <circle cx="60" cy="33" r="4" />
      </g>
      <path
        className="compiling-body"
        d="M24 53h72v24c0 8-6 14-14 14H38c-8 0-14-6-14-14z"
      />
      <path className="compiling-handles" d="M24 61h-9M96 61h9" />
      <g className="compiling-flames">
        <path d="M44 106c-5-4-1-8 0-11 3 3 6 7 0 11z" />
        <path d="M60 107c-6-5-1-9 0-13 4 4 7 8 0 13z" />
        <path d="M76 106c-5-4-1-8 0-11 3 3 6 7 0 11z" />
      </g>
    </svg>
  );
}

/**
 * The paper is cooking. A full scene when there is no PDF to look at yet, a
 * small card over the previous one otherwise — and only for a compile long
 * enough to wait for, so automatic ones do not flicker.
 */
export function CompilingScene({
  progress,
  compact,
}: {
  progress: number;
  compact: boolean;
}) {
  const [shown, setShown] = useState(!compact);
  useEffect(() => {
    if (!compact) {
      setShown(true);
      return;
    }
    const timer = window.setTimeout(() => setShown(true), 700);
    return () => window.clearTimeout(timer);
  }, [compact]);
  if (!shown) return null;
  const percent = Math.max(0, Math.min(100, Math.round(progress)));
  return (
    <div
      className={`compiling-scene ${compact ? "is-compact" : ""}`}
      role="status"
      aria-label="Compiling the PDF"
    >
      <Pot />
      <div className="compiling-words">
        <strong>Cooking your PDF</strong>
        <span key={compilingStep(percent)}>{compilingStep(percent)}</span>
        <i aria-hidden="true">
          <b
            className={percent ? undefined : "is-waiting"}
            style={percent ? { width: `${percent}%` } : undefined}
          />
        </i>
      </div>
    </div>
  );
}
