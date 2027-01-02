import {
  ChevronRight,
  CircleAlert,
  CircleCheck,
  CircleHelp,
  Code2,
  ExternalLink,
  FileCode2,
  FileText,
  FlaskConical,
  Globe,
  LoaderCircle,
  RefreshCw,
  ScanSearch,
  Search,
  Square,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AiConfig } from "../ai/aiConfig";
import { notify } from "../notifications/notifications";
import type { ExperimentRequest } from "../paperExperiment/PaperExperimentPanel";
import {
  changePaperCheck,
  checkCode,
  hasOwnTitle,
  paperChecks,
  searchWeb,
  titlesOf,
  webSources,
  type CheckStep,
  type PaperCheck,
} from "./paperCheck";
import { summaryOf, type CodeCheck, type CodeVerdict } from "./codeCheck";
import { useChecker } from "./useChecker";
import { getReviewedPapers, type ReviewedPaper } from "./reviewedPapers";
import "./PaperCheckPane.css";

const errorText = (error: unknown) =>
  error instanceof Error
    ? error.message.replace(
        /^Error invoking remote method '[^']*': (?:\w*Error: )?/,
        "",
      )
    : "That did not work.";

const isDesktop = () => window.latexdo?.runtime !== "browser";

/** Looks the paper up the first time it is opened, and again when asked. */
export function usePaperCheck(
  paper: ReviewedPaper,
  data: Uint8Array<ArrayBuffer> | null,
) {
  const check = paperChecks.use()[paper.id] ?? {};
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState<{ web?: string; code?: string }>({});
  const [steps, setSteps] = useState<CheckStep[]>([]);
  const running = useRef(false);

  const update = useCallback(
    async (asked: boolean) => {
      if (!data || running.current) return;
      running.current = true;
      setBusy(true);
      setProblems({});
      setSteps([]);
      const onStep = (step: CheckStep) =>
        setSteps((all) =>
          all.some(({ name }) => name === step.name)
            ? all.map((other) => (other.name === step.name ? step : other))
            : [...all, step],
        );
      const { id } = paper;
      /** A paper that was deleted meanwhile leaves nothing behind. */
      const keep = (part: PaperCheck) => {
        if (getReviewedPapers().some((other) => other.id === id))
          changePaperCheck(id, part);
      };
      // The name of a file is not sent, unless someone asks for the search.
      const web =
        !asked && !hasOwnTitle(paper)
          ? null
          : titlesOf(paper, data)
              .then((titles) => searchWeb(titles, onStep))
              .then(
                (found) => {
                  keep({ web: found });
                  const same = found.found.find((entry) => entry.same);
                  if (same && !asked)
                    notify(
                      `This paper is already on the web: ${[same.place, same.year].filter(Boolean).join(", ") || same.url}.`,
                      { source: "Review", popup: true },
                    );
                },
                (error: unknown) =>
                  setProblems((all) => ({ ...all, web: errorText(error) })),
              );
      const code = isDesktop()
        ? checkCode(data, onStep).then(
            (found) => keep({ code: found }),
            (error: unknown) =>
              setProblems((all) => ({ ...all, code: errorText(error) })),
          )
        : null;
      await Promise.all([web, code]);
      running.current = false;
      setBusy(false);
    },
    [data, paper],
  );

  // Never looked at: it begins by itself, in sight.
  const [first] = useState(() => !check.web && !check.code);
  const begun = useRef(false);
  useEffect(() => {
    if (!data || !first || begun.current) return;
    begun.current = true;
    void update(false);
  }, [data, first, update]);

  return { check, busy, problems, steps, first, update: () => void update(true) };
}

const day = (at: number) =>
  new Date(at).toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

/** Whether the paper is on the web already, and whether its code runs. */
export function PaperCheckPane({
  paper,
  data,
  state: { check, busy, problems, steps, update },
  onOpenLink,
  onRunExperiment,
  config,
  onOpenSettings,
  onShow,
}: {
  paper: ReviewedPaper;
  data: Uint8Array;
  state: ReturnType<typeof usePaperCheck>;
  onOpenLink: (url: string) => void;
  onRunExperiment: (request: ExperimentRequest) => void;
  config: AiConfig;
  onOpenSettings: () => void;
  /** Brings this paper in front. */
  onShow: () => void;
}) {
  const { web, code, replication, comparison, related } = check;
  const checker = useChecker(paper, data, config, onShow);
  const [typed, setTyped] = useState<string | null>(null);
  const link = typed ?? check.codeLink ?? code?.repositories[0] ?? "";
  const [runToo, setRunToo] = useState(true);
  const runCode = (start: boolean) =>
    onRunExperiment({
      fileName: paper.fileName,
      data,
      ...(link.trim() ? { repository: link.trim() } : {}),
      ...(start ? { start } : {}),
      onOutcome: ({ plan, values }) => {
        if (!getReviewedPapers().some(({ id }) => id === paper.id)) return;
        changePaperCheck(paper.id, {
          replication: {
            at: Date.now(),
            matching: values.filter(
              ({ verdict }) => verdict === "same" || verdict === "close",
            ).length,
            compared: values.length,
            reduced: plan.scope === "reduced",
          },
        });
      },
    });
  return (
    <div className="paper-check">
      {isDesktop() ? (
        <section aria-label="Check the paper">
          <form
            className="paper-check-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (!checker.ready) onOpenSettings();
              else
                checker.start(link.trim(), () => {
                  if (runToo) runCode(true);
                });
            }}
          >
            <div className="paper-check-group">
              <label className="paper-check-link">
                <Code2 size={14} aria-hidden="true" />
                <input
                  type="text"
                  inputMode="url"
                  spellCheck={false}
                  aria-label="Link to the code"
                  placeholder="Link to the code"
                  value={link}
                  disabled={checker.running}
                  onChange={(event) => setTyped(event.target.value)}
                />
              </label>
              <label className="paper-check-option">
                <FlaskConical size={15} aria-hidden="true" />
                Run it too, in Docker
                <input
                  type="checkbox"
                  role="switch"
                  checked={runToo && Boolean(link.trim())}
                  disabled={checker.running || !link.trim()}
                  onChange={(event) => setRunToo(event.target.checked)}
                />
              </label>
            </div>
            {checker.running ? (
              <button
                type="button"
                className="paper-check-button"
                onClick={checker.stop}
              >
                <Square size={12} aria-hidden="true" />
                Stop
              </button>
            ) : (
              <button type="submit" className="paper-check-button is-main">
                <ScanSearch size={14} aria-hidden="true" />
                {checker.ready ? "Check the paper" : "Set up AI"}
              </button>
            )}
          </form>
          {checker.running || checker.problems.length ? (
            checker.steps.length ? (
              <Steps steps={checker.steps} />
            ) : null
          ) : (
            <small>
              {checker.away
                ? "Sends the text of the paper to your AI service. Some journals do not allow that."
                : "The AI works on this computer. The title is searched on the web."}
            </small>
          )}
          {checker.problems.map((problem) => (
            <p key={problem} role="alert">
              {problem}
            </p>
          ))}
        </section>
      ) : null}
      {comparison ? <Comparison {...comparison} /> : null}
      {related ? (
        <section aria-label="Close work">
          <header>
            <h3>Close work</h3>
            <small>{day(related.at)}</small>
          </header>
          {related.found.length ? (
            <ul className="paper-check-group">
              {related.found.map(({ title, url, about, cited }) => (
                <li key={url}>
                  <button
                    type="button"
                    className="paper-check-row"
                    title={url}
                    onClick={() => onOpenLink(url)}
                  >
                    <FileText size={16} aria-hidden="true" />
                    <span>
                      <strong>{title}</strong>
                      <small>
                        {[cited ? "Cited" : "Title not in the paper", about]
                          .filter(Boolean)
                          .join(" · ")}
                      </small>
                    </span>
                    <ExternalLink size={13} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p>Nothing close was found.</p>
          )}
        </section>
      ) : null}
      {busy ? (
        <section aria-label="Looking it up">
          <h3>Looking it up</h3>
          <Steps steps={steps} />
        </section>
      ) : null}
      <section aria-label="On the web">
        <header>
          <h3>On the web</h3>
          <button
            type="button"
            className="paper-check-again"
            aria-label={web ? "Update" : "Search"}
            title={web ? `Update · ${day(web.at)}` : "Search"}
            disabled={busy}
            onClick={update}
          >
            <RefreshCw className={busy ? "spin" : ""} size={14} aria-hidden="true" />
          </button>
        </header>
        {problems.web ? <p role="alert">{problems.web}</p> : null}
        <div className="paper-check-group">
          {web && !web.found.length ? (
            <div
              className="paper-check-row"
              data-state={web.unanswered.length ? undefined : "good"}
            >
              {web.unanswered.length ? (
                <CircleHelp size={16} aria-hidden="true" />
              ) : (
                <CircleCheck size={16} aria-hidden="true" />
              )}
              <span>
                <strong>Not found</strong>
                <small>
                  In{" "}
                  {webSources
                    .filter((name) => !web.unanswered.includes(name))
                    .join(", ")}
                </small>
              </span>
            </div>
          ) : null}
          {web?.found.length ? (
            <ul>
              {web.found.map((entry) => (
                <li key={entry.url}>
                  <button
                    type="button"
                    className="paper-check-row"
                    data-state={entry.same ? "warn" : undefined}
                    title={entry.url}
                    onClick={() => onOpenLink(entry.url)}
                  >
                    <Globe size={16} aria-hidden="true" />
                    <span>
                      <strong>{entry.title}</strong>
                      <small>
                        {[
                          entry.retracted ? "Retracted" : "",
                          entry.same ? "Same title" : "Similar title",
                          entry.preprint ? "Preprint" : "Published",
                          entry.place,
                          entry.year,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </small>
                    </span>
                    <ExternalLink size={13} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <button
            type="button"
            className="paper-check-row"
            onClick={() =>
              onOpenLink(
                `https://scholar.google.com/scholar?q=${encodeURIComponent(`"${paper.title}"`)}`,
              )
            }
          >
            <Search size={16} aria-hidden="true" />
            <span>Look in Google Scholar</span>
            <ExternalLink size={13} aria-hidden="true" />
          </button>
        </div>
        {web?.unanswered.length ? (
          <small>No answer from {web.unanswered.join(" and ")}.</small>
        ) : null}
      </section>

      {isDesktop() ? (
        <section aria-label="Its code">
          <header>
            <h3>Its code</h3>
            {code?.repositories.length ? (
              <small>
                {code.reports.filter(({ state }) => state === "ok").length} of{" "}
                {code.repositories.length} open
              </small>
            ) : null}
          </header>
          {problems.code ? <p role="alert">{problems.code}</p> : null}
          {code && !code.repositories.length ? <p>The paper names no code.</p> : null}
          <div className="paper-check-group">
            {code?.repositories.length ? (
              <ul>
                {code.repositories.map((url) => {
                  const report = code.reports.find((entry) => entry.url === url);
                  const State =
                    report?.state === "ok"
                      ? CircleCheck
                      : report && report.state !== "unknown"
                        ? CircleAlert
                        : CircleHelp;
                  return (
                    <li key={url}>
                      <button
                        type="button"
                        className="paper-check-row"
                        data-state={
                          State === CircleCheck
                            ? "good"
                            : State === CircleAlert
                              ? "warn"
                              : undefined
                        }
                        title={url}
                        onClick={() => onOpenLink(url)}
                      >
                        <State size={16} aria-hidden="true" />
                        <span>
                          <strong>{url.split("/").at(-1)}</strong>
                          <small title={report?.summary}>
                            {url.split("/").at(-2)} ·{" "}
                            {report?.summary.split(/\.\s|\.$/)[0] ?? "Not checked"}
                          </small>
                        </span>
                        <ExternalLink size={13} aria-hidden="true" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : null}
            {replication ? <ReplicationResult {...replication} /> : null}
            <button
              type="button"
              className="paper-check-row"
              onClick={() => runCode(false)}
            >
              <FlaskConical size={16} aria-hidden="true" />
              <span>{replication ? "Run again" : "Run the code"}</span>
              <ChevronRight size={14} aria-hidden="true" />
            </button>
          </div>
        </section>
      ) : null}
    </div>
  );
}

function Steps({ steps }: { steps: readonly CheckStep[] }) {
  return (
    <ol className="paper-check-steps" role="status">
      {steps.map(({ name, state, note }) => (
        <li key={name} data-state={state}>
          {state === "asking" ? (
            <LoaderCircle className="spin" size={14} aria-hidden="true" />
          ) : state === "failed" ? (
            <CircleAlert size={14} aria-hidden="true" />
          ) : (
            <CircleCheck size={14} aria-hidden="true" />
          )}
          {name}
          <small>{note}</small>
        </li>
      ))}
    </ol>
  );
}

const verdicts: Record<
  CodeVerdict,
  { icon: typeof CircleCheck; label: string; state?: string }
> = {
  differs: { icon: CircleAlert, label: "Different", state: "warn" },
  matches: { icon: CircleCheck, label: "The same", state: "good" },
  unclear: { icon: CircleHelp, label: "Not shown" },
};

/** What the paper says beside what its code does, with both quotes. */
function Comparison({ at, repository, commit, read, findings }: CodeCheck) {
  return (
    <section aria-label="Paper and code">
      <header>
        <h3>Paper and code</h3>
        <small>{day(at)}</small>
      </header>
      <small>{summaryOf(findings)}</small>
      <ul className="paper-check-group">
        {findings.map(({ claim, quote, verdict, note, file, code }, index) => {
          const { icon: Icon, label, state } = verdicts[verdict] ?? verdicts.unclear;
          return (
            <li key={index}>
              <details className="paper-check-finding">
                <summary className="paper-check-row" data-state={state}>
                  <Icon size={16} aria-hidden="true" />
                  <span>
                    <strong>{claim}</strong>
                    <small>{[label, note].filter(Boolean).join(" · ")}</small>
                  </span>
                </summary>
                <blockquote>{quote}</blockquote>
                {code ? (
                  <figure>
                    <figcaption>
                      <FileCode2 size={12} aria-hidden="true" />
                      {file}
                    </figcaption>
                    <pre>{code}</pre>
                  </figure>
                ) : null}
              </details>
            </li>
          );
        })}
      </ul>
      <small title={read.join("\n")}>
        The AI read {read.length} {read.length === 1 ? "file" : "files"} of{" "}
        {repository.replace(/^https?:\/\//, "")} at {commit.slice(0, 7)}. Check what it
        says before you use it.
      </small>
    </section>
  );
}

function ReplicationResult({
  at,
  matching,
  compared,
  reduced,
}: NonNullable<PaperCheck["replication"]>) {
  const works = compared > 0 && matching === compared;
  const Icon = works ? CircleCheck : compared ? CircleAlert : CircleHelp;
  return (
    <div
      className="paper-check-row"
      data-state={works ? "good" : compared ? "warn" : undefined}
      role="status"
    >
      <Icon size={16} aria-hidden="true" />
      <span>
        <strong>{works ? "It works" : compared ? "Not the same" : "It ran"}</strong>
        <small>
          {compared
            ? `${matching} of ${compared} ${compared === 1 ? "result" : "results"} as in the paper`
            : "No result to compare"}
          {reduced ? " · smaller run" : ""} · {day(at)}
        </small>
      </span>
    </div>
  );
}
