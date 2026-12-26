import { useEffect, useState } from "react";
import {
  Activity as ActivityIcon,
  FileCode2,
  FlaskConical,
  Globe,
  Pause,
  Play,
  SquareTerminal,
  TriangleAlert,
  X,
} from "lucide-react";
import {
  describeCommand,
  describeCompile,
  describeSetup,
  type CompileInsight,
} from "../../../electron/compileInsight";
import type {
  DeveloperReport,
  DeveloperState,
  EngineResult,
} from "../../../electron/developerMode";
import { describeProblem, problemTypes } from "../../../electron/developerText";
import type { RecordedProblem } from "../../../electron/problemLog";
import { Console, Network, TryOut } from "./DeveloperTools";
import { CopyButton, duration, Numbers, size, useLatest } from "./developerParts";

type Filter = "all" | "slow" | "failed";
const filters: Record<Filter, string> = { all: "All", slow: "Slow", failed: "Failed" };
/** People notice a wait from about here. */
const slowMs = 100;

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

const engineNames = { pdflatex: "pdfLaTeX", xelatex: "XeLaTeX", lualatex: "LuaLaTeX" };

/** The same paper with each engine: the fastest one that works is worth knowing. */
function Engines() {
  const [results, setResults] = useState<EngineResult[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState("");
  const longest = Math.max(1, ...(results ?? []).map(({ ms }) => ms));
  const compare = () => {
    setBusy(true);
    setFailed("");
    void window.latexdo
      .compareDeveloperEngines()
      .then(setResults, (error: unknown) =>
        setFailed(
          String(error instanceof Error ? error.message : error).replace(
            /^.*Error: /,
            "",
          ),
        ),
      )
      .finally(() => setBusy(false));
  };
  return (
    <>
      <h3>Which engine is best for this paper?</h3>
      {results ? (
        <ol aria-label="Engines">
          {results.map(({ engine, ok, ms, pages, bytes }) => (
            <li key={engine} className="developer-pass" data-failed={!ok || undefined}>
              <code>{engineNames[engine]}</code>
              <span>
                {ok
                  ? [
                      duration(ms),
                      pages === null
                        ? ""
                        : `${pages} ${pages === 1 ? "page" : "pages"}`,
                      bytes ? size(bytes) : "",
                    ]
                      .filter(Boolean)
                      .join(", ")
                  : "does not work"}
              </span>
              <i
                style={{ width: `${ok ? (ms / longest) * 100 : 0}%` }}
                aria-hidden="true"
              />
            </li>
          ))}
        </ol>
      ) : null}
      {failed ? <p role="alert">{failed}</p> : null}
      <button
        type="button"
        className="developer-main"
        disabled={busy}
        onClick={compare}
      >
        {busy
          ? "Compiling three times…"
          : results
            ? "Compare Again"
            : "Compare Engines"}
      </button>
    </>
  );
}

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
        <Engines />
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
        <CopyButton text={() => describeCommand(shown)}>Copy Command</CopyButton>
      </footer>
    </>
  );
}

export const developerTabs = {
  activity: {
    label: "Activity",
    about: "What LatexDo is doing right now",
    icon: ActivityIcon,
  },
  problems: {
    label: "Problems",
    about: "Errors and freezes, ready to report",
    icon: TriangleAlert,
  },
  compile: {
    label: "Compile",
    about: "Where the time goes, and which engine is fastest",
    icon: FileCode2,
  },
  network: {
    label: "Network",
    about: "Which servers are contacted, and why",
    icon: Globe,
  },
  console: {
    label: "Console",
    about: "Messages from the app, as they come",
    icon: SquareTerminal,
  },
  tryOut: {
    label: "Try Out",
    about: "Color blindness, bad Wi-Fi, a slow computer",
    icon: FlaskConical,
  },
};
export type DeveloperTab = keyof typeof developerTabs;

export function DeveloperPanel({
  state,
  tab,
  onTab,
  onClose,
  onInspect,
  onLite,
}: {
  state: DeveloperState;
  tab: DeveloperTab;
  onTab: (tab: DeveloperTab) => void;
  onClose: () => void;
  onInspect: () => void;
  onLite: () => void;
}) {
  const [paused, setPaused] = useState(false);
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
        {(Object.keys(developerTabs) as DeveloperTab[]).map((id) => {
          const { label, icon: Icon } = developerTabs[id];
          return (
            <button
              key={id}
              type="button"
              aria-pressed={tab === id}
              onClick={() => onTab(id)}
            >
              <Icon size={15} strokeWidth={1.8} aria-hidden="true" />
              {label}
            </button>
          );
        })}
      </nav>
      <div className="developer-page">
        {tab === "activity" ? (
          <Activity report={report} paused={paused} />
        ) : tab === "problems" ? (
          <Problems version={report?.changes.problems} />
        ) : tab === "compile" ? (
          <Compiles version={report?.changes.compiles} />
        ) : tab === "network" ? (
          <Network version={report?.changes.network} />
        ) : tab === "console" ? (
          <Console version={report?.changes.console} />
        ) : (
          <TryOut state={state} onInspect={onInspect} onLite={onLite} />
        )}
      </div>
    </section>
  );
}
