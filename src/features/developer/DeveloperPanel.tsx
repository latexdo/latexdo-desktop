import { useEffect, useRef, useState } from "react";
import { Copy, Pause, Play, X } from "lucide-react";
import type { DeveloperReport, DeveloperState } from "../../../electron/developerMode";

type Filter = "all" | "slow" | "failed";
const filters: Record<Filter, string> = { all: "All", slow: "Slow", failed: "Failed" };
/** People notice a wait from about here. */
const slowMs = 100;

const duration = (ms: number) =>
  ms < 1000
    ? `${ms < 10 ? ms.toFixed(1) : Math.round(ms)} ms`
    : `${(ms / 1000).toFixed(1)} s`;

interface Frames {
  perSecond: number;
  longest: number;
}

/** How smoothly this window draws, measured once a second. */
function useFrames(paused: boolean): Frames | null {
  const [frames, setFrames] = useState<Frames | null>(null);
  useEffect(() => {
    if (paused) return;
    let request = 0;
    let started = 0;
    let last = 0;
    let count = 0;
    let longest = 0;
    const tick = (now: number) => {
      if (last) {
        count += 1;
        longest = Math.max(longest, now - last);
      } else started = now;
      last = now;
      if (now - started >= 1000) {
        setFrames({
          perSecond: Math.round((count * 1000) / (now - started)),
          longest: Math.round(longest),
        });
        started = now;
        count = 0;
        longest = 0;
      }
      request = requestAnimationFrame(tick);
    };
    const start = () => {
      cancelAnimationFrame(request);
      last = 0;
      count = 0;
      longest = 0;
      // A hidden window draws nothing, which is not a pause.
      if (!document.hidden) request = requestAnimationFrame(tick);
    };
    start();
    document.addEventListener("visibilitychange", start);
    return () => {
      cancelAnimationFrame(request);
      document.removeEventListener("visibilitychange", start);
    };
  }, [paused]);
  return frames;
}

/** What LatexDo is doing right now. Names and times only, never content. */
export function DeveloperPanel({
  state,
  onClose,
}: {
  state: DeveloperState;
  onClose: () => void;
}) {
  const [paused, setPaused] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [report, setReport] = useState<DeveloperReport | null>(null);
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef(0);
  const frames = useFrames(paused);

  useEffect(() => {
    if (paused) return;
    let current = true;
    const read = () =>
      void window.latexdo.getDeveloperReport().then(
        (next) => {
          if (current) setReport(next);
        },
        () => undefined,
      );
    read();
    const timer = window.setInterval(read, 1000);
    return () => {
      current = false;
      window.clearInterval(timer);
    };
  }, [paused]);
  useEffect(() => () => window.clearTimeout(copiedTimer.current), []);

  const requests = (report?.requests ?? [])
    .filter(
      ({ ms, ok }) => filter === "all" || (filter === "slow" ? ms >= slowMs : !ok),
    )
    .reverse();
  const numbers = [
    ["Frames a second", frames ? String(frames.perSecond) : "–"],
    ["Longest pause", frames ? `${frames.longest} ms` : "–"],
    ["Memory", report ? `${report.memory} MB` : "–"],
    ["Processor", report ? `${report.processor}%` : "–"],
  ];

  const copy = () => {
    const text = [
      ...numbers.map(([name, value]) => `${name}: ${value}`),
      "",
      ...requests.map(
        ({ name, at, ms, ok }) =>
          `${new Date(at).toISOString()}  ${name}  ${duration(ms)}${ok ? "" : "  failed"}`,
      ),
    ].join("\n");
    void navigator.clipboard.writeText(text).then(
      () => {
        setCopied(true);
        window.clearTimeout(copiedTimer.current);
        copiedTimer.current = window.setTimeout(() => setCopied(false), 1500);
      },
      () => undefined,
    );
  };

  return (
    <section className="developer-panel" aria-label="Developer panel">
      <header>
        <strong>Developer</strong>
        {state.network !== "normal" ? (
          <span className="developer-note">
            {state.network === "slow" ? "Slow internet" : "Offline"}
          </span>
        ) : null}
        {state.recording ? <span className="developer-note">Recording</span> : null}
        <button
          type="button"
          aria-label={paused ? "Continue" : "Pause"}
          title={paused ? "Continue" : "Pause"}
          onClick={() => setPaused(!paused)}
        >
          {paused ? <Play size={14} /> : <Pause size={14} />}
        </button>
        <button type="button" aria-label="Close" title="Close" onClick={onClose}>
          <X size={14} />
        </button>
      </header>
      <dl>
        {numbers.map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <div className="developer-tools">
        <div role="group" aria-label="Requests shown">
          {(Object.keys(filters) as Filter[]).map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={filter === id}
              onClick={() => setFilter(id)}
            >
              {filters[id]}
            </button>
          ))}
        </div>
        <button type="button" onClick={copy}>
          <Copy size={13} aria-hidden="true" /> {copied ? "Copied" : "Copy"}
        </button>
      </div>
      {requests.length ? (
        <ol aria-label="Requests">
          {requests.map(({ id, name, ms, ok }) => (
            <li
              key={id}
              data-failed={!ok || undefined}
              data-slow={ms >= slowMs || undefined}
            >
              <code>{name}</code>
              <span>{ok ? duration(ms) : `failed, ${duration(ms)}`}</span>
            </li>
          ))}
        </ol>
      ) : (
        <p>
          {filter === "all"
            ? "What the app does appears here."
            : `Nothing ${filters[filter].toLowerCase()} yet.`}
        </p>
      )}
      <footer>Names and times only. Your text is never listed.</footer>
    </section>
  );
}
