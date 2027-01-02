import { useEscape } from "../../useEscape";
import { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Circle,
  FlaskConical,
  LoaderCircle,
  X,
} from "lucide-react";
import type { ExperimentPaper } from "../../../electron/paperExperiment";
import { isAiReady, type AiConfig } from "../ai/aiConfig";
import { abortGeneration, isLocalRuntimeAvailable } from "../ai/aiClient";
import { askAssistant, newExperimentRequestId } from "./askAssistant";
import { takeCode } from "./inUse";
import {
  ExperimentCancelled,
  experimentSteps,
  runPaperExperiment,
  shortenOutput,
  type ExperimentOutcome,
  type ExperimentPlan,
  type ExperimentStepId,
  type ExperimentValue,
} from "./experimentAgent";
import "./PaperExperimentPanel.css";

const maxLogLength = 100_000;

const verdictLabels: Record<ExperimentValue["verdict"], string> = {
  same: "Same",
  close: "Close, within 1%",
  different: "Different",
  missing: "Not in the output",
};

export interface ExperimentRequest {
  fileName: string;
  data: Uint8Array;
  /** Where its code is, when the person said so. */
  repository?: string;
  /** Begins at once; Docker still asks before anything runs. */
  start?: boolean;
  onOutcome: (outcome: ExperimentOutcome) => void;
}

type Stage =
  | { name: "setup"; error?: string }
  | { name: "running"; step: ExperimentStepId; note: string }
  | { name: "failed"; step: ExperimentStepId; message: string }
  | { name: "done"; outcome: ExperimentOutcome };

export function formatElapsed(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(seconds / 60);
  const two = (value: number) => String(value).padStart(2, "0");
  return minutes < 60
    ? `${minutes}:${two(seconds % 60)}`
    : `${Math.floor(minutes / 60)}:${two(minutes % 60)}:${two(seconds % 60)}`;
}

function errorText(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  // Electron puts its own words before an error from the main process.
  return message.replace(/^Error invoking remote method '[^']*': (?:\w*Error: )?/, "");
}

function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return <time className="paper-experiment-time">{formatElapsed(now - since)}</time>;
}

function Steps({ stage, since }: { stage: Stage; since: number }) {
  const current =
    stage.name === "running" || stage.name === "failed"
      ? experimentSteps.findIndex(({ id }) => id === stage.step)
      : experimentSteps.length;
  return (
    <ol className="paper-experiment-steps">
      {experimentSteps.map(({ id, label }, index) => {
        const state =
          index < current
            ? "done"
            : index > current
              ? "waiting"
              : stage.name === "failed"
                ? "failed"
                : "active";
        const Icon = { done: Check, waiting: Circle, failed: X, active: LoaderCircle }[
          state
        ];
        return (
          <li
            key={id}
            data-state={state}
            aria-current={state === "active" ? "step" : undefined}
          >
            <Icon size={15} aria-hidden="true" />
            <div>
              <span>{label}</span>
              {state === "active" && stage.name === "running" && stage.note ? (
                <small>{stage.note}</small>
              ) : null}
            </div>
            {state === "active" ? <Elapsed key={id} since={since} /> : null}
          </li>
        );
      })}
    </ol>
  );
}

function Log({ text }: { text: string }) {
  const ref = useRef<HTMLPreElement>(null);
  const following = useRef(true);
  useEffect(() => {
    const log = ref.current;
    if (log && following.current) log.scrollTop = log.scrollHeight;
  }, [text]);
  return (
    <pre
      ref={ref}
      className="paper-experiment-log"
      aria-label="Log"
      tabIndex={0}
      onScroll={({ currentTarget: log }) => {
        // Scrolling up to read stops it from jumping to the end.
        following.current = log.scrollHeight - log.scrollTop - log.clientHeight < 24;
      }}
    >
      {text}
    </pre>
  );
}

function PlanDetails({ plan }: { plan: ExperimentPlan }) {
  return (
    <>
      {plan.summary ? <p>{plan.summary}</p> : null}
      {plan.scope === "reduced" ? (
        <p className="paper-experiment-notice">
          Smaller than the paper's own experiment. {plan.scopeNote}
        </p>
      ) : null}
      <details>
        <summary>Command and Dockerfile</summary>
        <pre className="paper-experiment-log">{`${plan.command}\n\n${plan.dockerfile}`}</pre>
      </details>
    </>
  );
}

function Results({ outcome }: { outcome: ExperimentOutcome }) {
  if (!outcome.values.length) {
    return (
      <p>
        The experiment finished. The plan named no number from the paper to compare, so
        see the log for what it printed.
      </p>
    );
  }
  return (
    <table className="paper-experiment-results">
      <thead>
        <tr>
          <th>Result</th>
          <th>Paper</th>
          <th>This run</th>
          <th>Outcome</th>
        </tr>
      </thead>
      <tbody>
        {outcome.values.map((value) => (
          <tr key={value.name} data-verdict={value.verdict}>
            <td>{value.name}</td>
            <td>{value.reported}</td>
            <td title={value.evidence}>{value.measured ?? "—"}</td>
            <td>{verdictLabels[value.verdict]}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * Runs a paper's experiment with the AI assistant and shows where it is. It
 * floats over a corner, so writing can go on while an experiment runs.
 */
export function PaperExperimentPanel({
  aiConfig,
  given,
  onOpenAiSettings,
  onClose,
}: {
  aiConfig: AiConfig;
  /** The paper to run, when it is known already. */
  given?: ExperimentRequest | null;
  onOpenAiSettings: () => void;
  onClose: () => void;
}) {
  const [paper, setPaper] = useState<ExperimentPaper | null>(null);
  const [link, setLink] = useState("");
  const [repository, setRepository] = useState("");
  const [loading, setLoading] = useState(false);
  const [beginNow, setBeginNow] = useState(false);
  const [stage, setStage] = useState<Stage>({ name: "setup" });
  const [plan, setPlan] = useState<ExperimentPlan | null>(null);
  const [log, setLog] = useState("");
  const [since, setSince] = useState(0);
  const [collapsed, setCollapsed] = useState(false);
  // Out of the way, not gone: an experiment can run for hours.
  useEscape(!collapsed && (() => setCollapsed(true)), { shared: true });
  const [stopping, setStopping] = useState(false);
  /** The run this panel shows; a stopped one no longer changes anything. */
  const run = useRef<{ cancelled: boolean; requestId: string } | null>(null);

  const running = stage.name === "running";
  const ready = isAiReady(aiConfig, isLocalRuntimeAvailable());

  const stop = () => {
    const current = run.current;
    if (!current) return;
    current.cancelled = true;
    setStopping(true);
    void abortGeneration(current.requestId).catch(() => undefined);
    void window.latexdo.cancelExperiment().catch(() => undefined);
  };

  /** Gives the code back; null while the Checker still reads it. */
  const release = useRef<(() => void) | null>(null);
  useEffect(() => {
    release.current ??= takeCode("experiment");
    return () => {
      const current = run.current;
      if (current) {
        current.cancelled = true;
        void abortGeneration(current.requestId).catch(() => undefined);
      }
      if (!release.current) return;
      release.current();
      release.current = null;
      void window.latexdo.closeExperiment().catch(() => undefined);
    };
  }, []);

  /** The given paper, as the runner calls it. */
  const givenId = useRef("");
  const openPaper = async (arxivLink: string | ExperimentRequest | null) => {
    setLoading(true);
    setStage({ name: "setup" });
    try {
      release.current ??= takeCode("experiment");
      if (!release.current)
        throw new Error(
          "The Checker is reading a paper's code. Try again when it is done.",
        );
      const opened =
        arxivLink && typeof arxivLink === "object"
          ? await window.latexdo.openGivenExperimentPaper(
              arxivLink.fileName,
              arxivLink.data,
            )
          : await window.latexdo.openExperimentPaper(arxivLink);
      if (opened) {
        setPaper(opened);
        givenId.current =
          typeof arxivLink === "object" && arxivLink ? opened.paperId : "";
        const asked = typeof arxivLink === "object" ? arxivLink : null;
        setRepository(asked?.repository ?? opened.repositories[0] ?? "");
        setBeginNow(Boolean(asked?.start));
      }
    } catch (error) {
      setStage({ name: "setup", error: errorText(error) });
    } finally {
      setLoading(false);
    }
  };

  const openGiven = useRef(openPaper);
  openGiven.current = openPaper;
  useEffect(() => {
    if (given) void openGiven.current(given);
  }, [given]);

  const start = async () => {
    if (!paper || run.current) return;
    const current = { cancelled: false, requestId: "" };
    run.current = current;
    let step: ExperimentStepId = "code";
    const show = (next: ExperimentStepId, note = "") => {
      if (current.cancelled) return;
      if (next !== step || next === "code") setSince(Date.now());
      step = next;
      setStage({ name: "running", step: next, note });
    };
    setPlan(null);
    setLog("");
    setStopping(false);
    show("code");
    const unsubscribe = window.latexdo.onExperimentProgress((progress) => {
      if (progress.kind === "log") {
        setLog((text) => (text + progress.text).slice(-maxLogLength));
        return;
      }
      // Each try starts a log of its own.
      if (progress.phase === "docker") setLog("");
      show(progress.phase);
    });
    try {
      const outcome = await runPaperExperiment(
        paper,
        repository.trim(),
        {
          ask: (messages) => {
            current.requestId = newExperimentRequestId();
            return askAssistant(aiConfig, messages, current.requestId);
          },
          fetchCode: (address) =>
            window.latexdo.fetchExperimentCode(paper.paperId, address),
          readFiles: (paths) =>
            window.latexdo.readExperimentFiles(paper.paperId, paths),
          run: ({ dockerfile, command }, correction) =>
            window.latexdo.runExperiment(
              paper.paperId,
              { dockerfile, command },
              correction,
            ),
        },
        { onStep: show, onPlan: setPlan, isCancelled: () => current.cancelled },
      );
      setStage({ name: "done", outcome });
      // Another paper may have been chosen here since.
      if (paper.paperId === givenId.current) given?.onOutcome(outcome);
      setCollapsed(false);
    } catch (error) {
      if (current.cancelled || error instanceof ExperimentCancelled) {
        setStage({ name: "setup" });
      } else {
        setStage({ name: "failed", step, message: errorText(error) });
        setCollapsed(false);
      }
    } finally {
      unsubscribe();
      run.current = null;
      setStopping(false);
    }
  };

  const startRef = useRef(start);
  startRef.current = start;
  useEffect(() => {
    if (!beginNow || !paper || !ready || !repository.trim()) return;
    setBeginNow(false);
    void startRef.current();
  }, [beginNow, paper, ready, repository]);

  const currentIndex = running
    ? experimentSteps.findIndex(({ id }) => id === stage.step)
    : -1;
  const status = running
    ? `Step ${currentIndex + 1} of ${experimentSteps.length}: ${experimentSteps[currentIndex]!.label}`
    : stage.name === "done"
      ? "Finished"
      : stage.name === "failed"
        ? "Stopped with a problem"
        : (paper?.fileName ?? "Choose a paper to start");

  return (
    <section className="paper-experiment" aria-labelledby="paper-experiment-title">
      <header>
        {running ? (
          <LoaderCircle
            className="paper-experiment-spin"
            size={16}
            aria-hidden="true"
          />
        ) : (
          <FlaskConical size={16} aria-hidden="true" />
        )}
        <div>
          <h2 id="paper-experiment-title">Run a paper's experiment</h2>
          <p role="status">{status}</p>
        </div>
        <button
          type="button"
          aria-label={collapsed ? "Show details" : "Hide details"}
          aria-expanded={!collapsed}
          onClick={() => setCollapsed(!collapsed)}
        >
          {collapsed ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </button>
        {running ? null : (
          <button type="button" aria-label="Close" onClick={onClose}>
            <X size={16} />
          </button>
        )}
      </header>
      {collapsed ? null : (
        <>
          <div className="paper-experiment-body">
            {stage.name === "setup" ? (
              <>
                {given ? null : (
                  <>
                    <form
                      onSubmit={(event) => {
                        event.preventDefault();
                        if (link.trim()) void openPaper(link.trim());
                      }}
                    >
                      <label htmlFor="paper-experiment-link">arXiv link</label>
                      <div className="paper-experiment-row">
                        <input
                          id="paper-experiment-link"
                          value={link}
                          placeholder="arxiv.org/abs/..."
                          disabled={loading}
                          onChange={(event) => setLink(event.target.value)}
                        />
                        <button type="submit" disabled={loading || !link.trim()}>
                          Get Paper
                        </button>
                      </div>
                    </form>
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => void openPaper(null)}
                    >
                      Choose a PDF…
                    </button>
                  </>
                )}
                {loading ? <p>Getting the paper…</p> : null}
                {paper && !loading ? (
                  <>
                    <p className="paper-experiment-paper">
                      <Check size={15} aria-hidden="true" /> {paper.fileName}
                    </p>
                    <label htmlFor="paper-experiment-code">Code repository</label>
                    <input
                      id="paper-experiment-code"
                      value={repository}
                      list="paper-experiment-repositories"
                      placeholder="https://github.com/..."
                      onChange={(event) => setRepository(event.target.value)}
                    />
                    <datalist id="paper-experiment-repositories">
                      {paper.repositories.map((address) => (
                        <option key={address} value={address} />
                      ))}
                    </datalist>
                    <small>
                      {paper.repositories.length
                        ? "Found in the paper. Check that it is the paper's own code."
                        : "The paper names no repository. Paste the address of its code."}
                    </small>
                    {ready ? (
                      <small>
                        {aiConfig.provider === "cloud"
                          ? "The paper's text and parts of its code are sent to your AI provider."
                          : "A small local model may not manage this. A cloud model works best."}
                      </small>
                    ) : (
                      <p role="alert">
                        This needs the AI assistant.{" "}
                        <button type="button" onClick={onOpenAiSettings}>
                          Set Up AI
                        </button>
                      </p>
                    )}
                  </>
                ) : null}
                {stage.error ? <p role="alert">{stage.error}</p> : null}
              </>
            ) : (
              <Steps stage={stage} since={since} />
            )}
            {stage.name === "failed" ? <p role="alert">{stage.message}</p> : null}
            {stage.name === "done" ? <Results outcome={stage.outcome} /> : null}
            {stage.name !== "setup" && plan ? <PlanDetails plan={plan} /> : null}
            {stage.name !== "setup" && log ? (
              <Log text={shortenOutput(log, maxLogLength)} />
            ) : null}
          </div>
          <footer>
            {running ? (
              <button type="button" disabled={stopping} onClick={stop}>
                {stopping ? "Stopping…" : "Stop"}
              </button>
            ) : null}
            {stage.name === "setup" && paper ? (
              <button
                type="button"
                className="paper-experiment-primary"
                disabled={loading || !ready || !repository.trim()}
                onClick={() => void start()}
              >
                Start
              </button>
            ) : null}
            {stage.name === "failed" || stage.name === "done" ? (
              <>
                <button type="button" onClick={() => setStage({ name: "setup" })}>
                  {given ? "Change Code" : "Change Paper or Code"}
                </button>
                <button
                  type="button"
                  className="paper-experiment-primary"
                  onClick={() => void start()}
                >
                  Run Again
                </button>
              </>
            ) : null}
          </footer>
        </>
      )}
    </section>
  );
}
