import { useEffect, useId, useState, type CSSProperties } from "react";
import "./CompilingScene.css";

const steps = [
  { from: 0, text: "Reading your files…" },
  { from: 10, text: "Setting the pages…" },
  { from: 46, text: "Adding the references…" },
  { from: 75, text: "Checking every page…" },
  { from: 92, text: "Finishing…" },
];

export function compilingStep(progress: number): string {
  return [...steps].reverse().find((step) => progress >= step.from)!.text;
}

/** Shorter compiles show nothing over the PDF, so automatic ones do not flicker. */
const waitMs = 700;
const readyMs = { card: 1500, full: 750 };

const page =
  "M680 174 806 300v429c0 61-49 110-110 110H328c-61 0-110-49-110-110V284c0-61 49-110 110-110h352Z";
/** Repeats every 400, the distance the animation moves it. */
const wave = `M-400 0${"q100-44 200 0t200 0".repeat(4)}V900H-400Z`;

/** What is written on the page of the logo. */
function Writing() {
  return (
    <>
      <path d="M357 385h310M357 680h310" strokeWidth="28" opacity=".6" />
      <path d="M387 452h250M387 615h250" strokeWidth="20" opacity=".45" />
      <path d="M411 535h202" strokeWidth="22" />
      <path className="compiling-letter" d="M470 470h44v111h72v42H470Z" />
    </>
  );
}

/** The LatexDo logo. Its page fills up, and the writing lights up on the way. */
function FillingLogo({ percent }: { percent: number }) {
  const id = useId();
  const level = { "--level": `${800 - percent * 6.6}px` } as CSSProperties;
  return (
    <svg
      className="compiling-logo"
      viewBox="52 52 920 920"
      style={level}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`${id}tile`} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#789fff" />
          <stop offset=".55" stopColor="#5079d4" />
          <stop offset="1" stopColor="#3155a5" />
        </linearGradient>
        <linearGradient id={`${id}ink`} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#4a7bea" />
          <stop offset="1" stopColor="#234592" />
        </linearGradient>
        <clipPath id={`${id}page`}>
          <path d={page} />
        </clipPath>
        <mask id={`${id}filled`} maskUnits="userSpaceOnUse" width="1024" height="1024">
          <g className="compiling-level">
            <path className="compiling-wave" d={wave} fill="#fff" />
          </g>
        </mask>
      </defs>
      <rect x="52" y="52" width="920" height="920" rx="220" fill={`url(#${id}tile)`} />
      <path d={page} fill="#fff" />
      <g className="compiling-writing">
        <Writing />
      </g>
      <g clipPath={`url(#${id}page)`}>
        <g className="compiling-level">
          <path className="compiling-wave is-behind" d={wave} />
          <path className="compiling-wave" d={wave} fill={`url(#${id}ink)`} />
        </g>
        <g mask={`url(#${id}filled)`}>
          <g className="compiling-symbols">
            <text x="290" y="800">
              ∑
            </text>
            <text x="500" y="800">
              π
            </text>
            <text x="690" y="800">
              ∫
            </text>
          </g>
          <g className="compiling-writing is-filled">
            <Writing />
          </g>
        </g>
        <path className="compiling-shine" d="M-140 100h150L-190 900h-150Z" />
      </g>
      <path d="M680 174v80c0 36 30 66 66 66h60L680 174Z" fill="#c5d3f1" />
      <path className="compiling-edge" d={page} />
    </svg>
  );
}

type View = "hidden" | "card" | "full";

/**
 * Which one to show. It stays a moment after a success: the card to say so, the
 * full scene to fill to the top while the new PDF is drawn behind it.
 */
function useView(compiling: boolean, hasPdf: boolean, succeeded: boolean) {
  const [view, setView] = useState<View>("hidden");
  useEffect(() => {
    if (compiling) {
      if (!hasPdf) {
        setView("full");
        return;
      }
      const timer = window.setTimeout(() => setView("card"), waitMs);
      return () => window.clearTimeout(timer);
    }
    if (view === "hidden") return;
    if (!succeeded || !hasPdf) {
      setView("hidden");
      return;
    }
    const timer = window.setTimeout(() => setView("hidden"), readyMs[view]);
    return () => window.clearTimeout(timer);
    // Decided when a compile starts and when it ends, not in between.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compiling]);
  return compiling && !hasPdf ? "full" : view;
}

/**
 * The PDF being made: the logo fills up with the real progress. A full scene
 * when there is no PDF to look at yet, a small card over the previous one
 * otherwise.
 */
export function CompilingScene({
  progress,
  compiling,
  hasPdf,
}: {
  progress: number;
  compiling: boolean;
  hasPdf: boolean;
}) {
  const percent = Math.max(0, Math.min(100, Math.round(progress)));
  const view = useView(compiling, hasPdf, percent >= 100);
  if (view === "hidden") return null;
  const ready = !compiling && hasPdf && percent >= 100;
  if (!compiling && !ready) return null;
  const step = ready ? "Up to date" : compilingStep(percent);
  return (
    <div
      className={`compiling-scene ${view === "card" ? "is-compact" : ""} ${ready ? "is-ready" : ""}`}
      role="status"
    >
      <FillingLogo percent={percent} />
      <div className="compiling-words">
        <strong>{ready ? "Your PDF is ready" : "Making your PDF"}</strong>
        <span key={step}>{step}</span>
      </div>
    </div>
  );
}
