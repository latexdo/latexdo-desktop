import { useEffect, useId, useState, type CSSProperties } from "react";
import { useAppIconUrl } from "../app/appIcon";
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

/** Time to fill to the top, be seen full, and fade. Matches the CSS. */
const readyMs = 1150;

/** Repeats every 400, the distance the animation moves it. */
const wave = `M-400 0${"q100-44 200 0t200 0".repeat(4)}V1200H-400Z`;

/** The LatexDo logo itself, pale at first, coming in from the bottom. */
function FillingLogo({ percent }: { percent: number }) {
  const id = useId();
  const appIconUrl = useAppIconUrl();
  // From just above the bottom edge to over the top one, waves included.
  const level = { "--level": `${930 - percent * 9.3}px` } as CSSProperties;
  return (
    <svg
      className="compiling-logo"
      viewBox="0 0 1024 1024"
      style={level}
      aria-hidden="true"
    >
      <mask id={id} maskUnits="userSpaceOnUse" x="0" y="0" width="1024" height="1024">
        <g className="compiling-level">
          <path className="compiling-wave" d={wave} fill="#fff" />
        </g>
      </mask>
      <image className="compiling-empty" href={appIconUrl} width="1024" height="1024" />
      <g mask={`url(#${id})`}>
        <image href={appIconUrl} width="1024" height="1024" />
      </g>
    </svg>
  );
}

/**
 * The PDF being made, in the PDF's place: the logo fills up with the real
 * progress. The new PDF is drawn behind it and shows only once the logo is full.
 * A compile nobody asked for (while typing) leaves the PDF on screen alone.
 */
export function CompilingScene({
  progress,
  compiling,
  hasPdf,
  background,
}: {
  progress: number;
  compiling: boolean;
  hasPdf: boolean;
  background: boolean;
}) {
  const percent = Math.max(0, Math.min(100, Math.round(progress)));
  const working = compiling && !(background && hasPdf);
  // Kept from the start of a compile until the logo has had time to fill up.
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (working) {
      setOpen(true);
      return;
    }
    const timer = window.setTimeout(() => setOpen(false), readyMs);
    return () => window.clearTimeout(timer);
  }, [working]);
  const ready = open && !compiling && hasPdf && percent >= 100;
  if (!working && !ready) return null;
  const step = ready ? "Up to date" : compilingStep(percent);
  return (
    <div
      className={`compiling-scene ${ready ? "is-ready" : ""}`}
      // The app already announces the end of a compile.
      role={ready ? undefined : "status"}
    >
      <FillingLogo percent={percent} />
      <div className="compiling-words">
        <strong>{ready ? "Your PDF is ready" : "Making your PDF"}</strong>
        <span key={step}>{step}</span>
      </div>
    </div>
  );
}
