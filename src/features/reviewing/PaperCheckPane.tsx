import {
  CircleAlert,
  CircleCheck,
  CircleHelp,
  Code2,
  ExternalLink,
  FlaskConical,
  Globe,
  LoaderCircle,
  RefreshCw,
  Search,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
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
}: {
  paper: ReviewedPaper;
  data: Uint8Array;
  state: ReturnType<typeof usePaperCheck>;
  onOpenLink: (url: string) => void;
  onRunExperiment: (request: ExperimentRequest) => void;
}) {
  const { web, code, replication } = check;
  return (
    <div className="paper-check">
      {busy ? (
        <section aria-label="Looking it up">
          <h3>Looking it up</h3>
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
        </section>
      ) : null}
      <section aria-label="On the web">
        <header>
          <h3>On the web</h3>
          {web ? <small>{day(web.at)}</small> : null}
          <button
            type="button"
            className="paper-check-button"
            disabled={busy}
            onClick={update}
          >
            {busy ? (
              <LoaderCircle className="spin" size={14} aria-hidden="true" />
            ) : (
              <RefreshCw size={14} aria-hidden="true" />
            )}
            {busy ? "Searching" : web ? "Update" : "Search"}
          </button>
        </header>
        {problems.web ? <p role="alert">{problems.web}</p> : null}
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
                {webSources.filter((name) => !web.unanswered.includes(name)).join(", ")}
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
        {web?.unanswered.length ? (
          <small>No answer from {web.unanswered.join(" and ")}.</small>
        ) : null}
        <button
          type="button"
          className="paper-check-button"
          onClick={() =>
            onOpenLink(
              `https://scholar.google.com/scholar?q=${encodeURIComponent(`"${paper.title}"`)}`,
            )
          }
        >
          <Search size={14} aria-hidden="true" />
          Google Scholar
        </button>
      </section>

      {isDesktop() ? (
        <section aria-label="Replication">
          <header>
            <h3>Replication</h3>
            {replication ? <small>{day(replication.at)}</small> : null}
          </header>
          {problems.code ? <p role="alert">{problems.code}</p> : null}
          {code && !code.repositories.length ? <p>The paper names no code.</p> : null}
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
                        <strong>{url.replace(/^https?:\/\//, "")}</strong>
                        <small>{report?.summary ?? "Not checked"}</small>
                      </span>
                      <Code2 size={13} aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}
          {replication ? <ReplicationResult {...replication} /> : null}
          <button
            type="button"
            className="paper-check-button is-main"
            onClick={() =>
              onRunExperiment({
                fileName: paper.fileName,
                data,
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
              })
            }
          >
            <FlaskConical size={14} aria-hidden="true" />
            {replication ? "Run again" : "Run the code"}
          </button>
        </section>
      ) : null}
    </div>
  );
}

function ReplicationResult({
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
          {reduced ? " · smaller run" : ""}
        </small>
      </span>
    </div>
  );
}
