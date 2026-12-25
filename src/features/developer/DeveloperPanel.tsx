import { useEffect, useRef, useState, type ReactNode } from "react";
import { Copy, Pause, Play, X } from "lucide-react";
import {
  describeCompile,
  describeSetup,
  type CompileInsight,
} from "../../../electron/compileInsight";
import type { DeveloperReport, DeveloperState } from "../../../electron/developerMode";
import { describeProblem, problemTypes } from "../../../electron/developerText";
import type { RecordedProblem } from "../../../electron/problemLog";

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

function CopyButton({
  text,
  children = "Copy",
}: {
  text: () => string;
  children?: ReactNode;
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const copy = () =>
    void navigator.clipboard.writeText(text()).then(
      () => {
        setCopied(true);
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setCopied(false), 1500);
      },
      () => undefined,
    );
  return (
    <button type="button" onClick={copy}>
      <Copy size={13} aria-hidden="true" /> {copied ? "Copied" : children}
    </button>
  );
}

/** Asks again each time the app says there is something new. */
function useLatest<T>(ask: () => Promise<T>, version: number | undefined): T | null {
  const [value, setValue] = useState<T | null>(null);
  const asking = useRef(ask);
  useEffect(() => {
    if (version === undefined) return;
    let current = true;
    void asking.current().then(
      (next) => {
        if (current) setValue(next);
      },
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [version]);
  return value;
}

/** What LatexDo is doing right now. Names and times only, never content. */
function Activity({
  report,
  paused,
}: {
  report: DeveloperReport | null;
  paused: boolean;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const frames = useFrames(paused);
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
  const text = () =>
    [
      ...numbers.map(([name, value]) => `${name}: ${value}`),
      "",
      ...requests.map(
        ({ name, at, ms, ok }) =>
          `${new Date(at).toISOString()}  ${name}  ${duration(ms)}${ok ? "" : "  failed"}`,
      ),
    ].join("\n");

  return (
    <>
      <Numbers items={numbers} />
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
        <CopyButton text={text} />
      </div>
      {requests.length ? (
        <ol className="developer-scroll" aria-label="Requests">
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
        <p className="developer-scroll">
          {filter === "all"
            ? "What the app does appears here."
            : `Nothing ${filters[filter].toLowerCase()} yet.`}
        </p>
      )}
      <footer>Names and times only. Your text is never listed.</footer>
    </>
  );
}

function Numbers({ items }: { items: string[][] }) {
  return (
    <dl>
      {items.map(([name, value]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

/** The crashes and errors LatexDo wrote down, one line for each bug. */
function Problems({ version }: { version: number | undefined }) {
  const problems = useLatest(() => window.latexdo.getDeveloperProblems(), version);
  return (
    <>
      <div className="developer-scroll">
        {problems?.length ? (
          problems.map((problem: RecordedProblem) => (
            <details key={problem.id}>
              <summary>
                <strong>{problem.title}</strong>
                <span>
                  {problemTypes[problem.type]}
                  {problem.count > 1 ? `, ${problem.count} times` : ""}
                  {problem.longest
                    ? `, longest ${duration(problem.longest)}`
                    : ""} · {when(problem.lastAt)} · {problem.versions[0]}
                </span>
              </summary>
              <pre>{problem.stack}</pre>
              <div className="developer-actions">
                <CopyButton text={() => describeProblem(problem)} />
                {problem.type === "freeze" ? null : (
                  <button
                    type="button"
                    title="Opens a filled-in page in your browser. Nothing is sent until you post it."
                    onClick={() =>
                      void window.latexdo
                        .openDeveloperProblemIssue(problem.id)
                        .catch(() => undefined)
                    }
                  >
                    Report on GitHub…
                  </button>
                )}
              </div>
            </details>
          ))
        ) : (
          <p>{problems ? "No crashes or errors recorded." : "Reading the log…"}</p>
        )}
      </div>
      <footer>Kept on this computer. Names, folders and keys are removed.</footer>
    </>
  );
}

const size = (bytes: number) =>
  bytes < 1_000_000
    ? `${Math.max(1, Math.round(bytes / 1000))} KB`
    : `${(bytes / 1_000_000).toFixed(1)} MB`;

/** Where the time went the last times a paper was compiled. */
function Compiles({ version }: { version: number | undefined }) {
  const compiles = useLatest(() => window.latexdo.getDeveloperCompiles(), version);
  const [chosen, setChosen] = useState<number | null>(null);
  const shown: CompileInsight | undefined =
    compiles?.find(({ id }) => id === chosen) ?? compiles?.[0];
  if (!compiles || !shown)
    return (
      <>
        <p className="developer-scroll">
          Compile your paper to see what took the time.
        </p>
        <footer>Only compiles made while Developer Mode is on.</footer>
      </>
    );
  const longest = Math.max(1, ...shown.passes.map(({ ms }) => ms));
  return (
    <>
      <Numbers
        items={[
          [shown.ok ? "Compiled in" : "Failed after", duration(shown.ms)],
          [
            "Pages",
            shown.pages === null
              ? "–"
              : `${shown.pages}${shown.bytes ? ` (${size(shown.bytes)})` : ""}`,
          ],
          ["Lines too wide", String(shown.overfull)],
          ["Missing references", String(shown.unresolved)],
        ]}
      />
      <div className="developer-scroll">
        <h3>Where the time went</h3>
        <ol aria-label="Steps">
          {shown.passes.map(({ tool, ms, reason }, index) => (
            <li key={index} className="developer-pass">
              <code>{tool}</code>
              <span>{duration(ms)}</span>
              <i style={{ width: `${(ms / longest) * 100}%` }} aria-hidden="true" />
              {reason ? <small>{reason}</small> : null}
            </li>
          ))}
        </ol>
        {shown.packages.length ? (
          <details>
            <summary>
              <strong>
                {shown.packages.length === 1
                  ? "1 package"
                  : `${shown.packages.length} packages`}
              </strong>
              <span>{shown.engine}</span>
            </summary>
            <ol aria-label="Packages">
              {shown.packages.map((item) => (
                <li key={item.name}>
                  <code>{item.name}</code>
                  <span>{item.version || item.date}</span>
                </li>
              ))}
            </ol>
          </details>
        ) : null}
        {compiles.length > 1 ? (
          <>
            <h3>Last compiles</h3>
            <div role="group" aria-label="Last compiles" className="developer-history">
              {compiles.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={item === shown}
                  onClick={() => setChosen(item === compiles[0] ? null : item.id)}
                >
                  <span>
                    {new Date(item.at).toLocaleTimeString()} {item.file}
                  </span>
                  <span>
                    {item.ok ? "" : "failed, "}
                    {duration(item.ms)}
                  </span>
                </button>
              ))}
            </div>
          </>
        ) : null}
      </div>
      <footer className="developer-actions">
        <CopyButton text={() => describeCompile(shown)}>Copy Details</CopyButton>
        <CopyButton text={() => describeSetup(shown)}>Copy TeX Setup</CopyButton>
      </footer>
    </>
  );
}

const tabs = { activity: "Activity", problems: "Problems", compile: "Compile" };
type Tab = keyof typeof tabs;

export function DeveloperPanel({
  state,
  onClose,
}: {
  state: DeveloperState;
  onClose: () => void;
}) {
  const [paused, setPaused] = useState(false);
  const [tab, setTab] = useState<Tab>("activity");
  const [report, setReport] = useState<DeveloperReport | null>(null);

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
      <nav aria-label="Developer panel sections">
        {(Object.keys(tabs) as Tab[]).map((id) => (
          <button
            key={id}
            type="button"
            aria-pressed={tab === id}
            onClick={() => setTab(id)}
          >
            {tabs[id]}
          </button>
        ))}
      </nav>
      {tab === "activity" ? (
        <Activity report={report} paused={paused} />
      ) : tab === "problems" ? (
        <Problems version={report?.changes.problems} />
      ) : (
        <Compiles version={report?.changes.compiles} />
      )}
    </section>
  );
}
