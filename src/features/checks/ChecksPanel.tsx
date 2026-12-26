import { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronRight,
  CircleCheck,
  CircleMinus,
  CircleX,
  Lightbulb,
  ListChecks,
  LoaderCircle,
  type LucideIcon,
  Plus,
  Sparkles,
  TextSearch,
  TriangleAlert,
} from "lucide-react";
import type { Diagnostic } from "../../types";
import type { PaperAgentsHost } from "../paperAgents/panelParts";
import { paperAgentTabs, type PaperAgentTab } from "../paperAgents/PaperAgentsPanel";
import { builtInChecks, writingCheck } from "./checkList";
import {
  alwaysOn,
  checkFor,
  findingKey,
  resultOf,
  type CheckResult,
} from "./checkProblems";
import {
  addCustomCheck,
  changeChecks,
  dismissFinding,
  removeCustomCheck,
  restoreFinding,
  updateCustomCheck,
  type CheckDraft,
  type CheckFinding,
  type CustomCheck,
  type ProjectChecks,
} from "./checksStore";
import { OwnCheckForm } from "./OwnCheckForm";
import "./ChecksPanel.css";

export interface ChecksTools {
  host: PaperAgentsHost;
  checks: ProjectChecks;
  /** Mark of the paper as it is now; empty while it is not known yet. */
  paper: string;
  /** What Problems shows now. */
  live: Diagnostic[];
  /** Whether grammar checking is on. */
  writing: boolean;
  running: { id: string; done: number; total: number } | null;
  run(ids: string[]): Promise<void>;
  /** What an own check would find; null when it was stopped. */
  tryOut(check: CheckDraft): Promise<CheckFinding[] | null>;
  stop(): void;
  fix(items: { title: string; findings: CheckFinding[] }[]): Promise<void>;
}

interface Row {
  id: string;
  icon: LucideIcon;
  title: string;
  about: string;
  doing: string;
  own?: CustomCheck;
  pdf?: true;
  result: CheckResult;
}

const plural = (count: number, word: string) =>
  `${count} ${word}${count === 1 ? "" : "s"}`;

/** "1 problem, 2 warnings" */
function countText(findings: CheckFinding[]): string {
  const errors = findings.filter(({ severity }) => severity === "error").length;
  const warnings = findings.length - errors;
  return [
    errors ? plural(errors, "problem") : "",
    warnings ? plural(warnings, "warning") : "",
  ]
    .filter(Boolean)
    .join(", ");
}

function resultText({ state, findings, dismissed, stale }: CheckResult): string {
  if (state === "new") return "Not checked yet";
  if (state === "broken") return "Could not run";
  return [
    state === "passed" ? "All good" : countText(findings),
    dismissed.length ? `${dismissed.length} dismissed` : "",
    stale ? "paper changed since" : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

function Mark({ result }: { result: CheckResult }) {
  if (result.state === "new") return null;
  if (result.state === "passed") return <CircleCheck size={16} />;
  if (result.state === "broken") return <CircleMinus size={16} />;
  return result.findings.some(({ severity }) => severity === "error") ? (
    <CircleX size={16} />
  ) : (
    <TriangleAlert size={16} />
  );
}

/** Said once above the list when nothing in it could run, for one reason. */
const sameReason = (rows: Row[]) =>
  rows.length > 1 &&
  rows.every(
    ({ result }) =>
      result.state === "broken" && result.reason === rows[0]!.result.reason,
  )
    ? rows[0]!.result.reason
    : undefined;

const setSkipped = (projectId: string, id: string, skipped: boolean) =>
  changeChecks(projectId, (current) => ({
    ...current,
    off: [...current.off.filter((item) => item !== id), ...(skipped ? [id] : [])],
  }));

function Finding({
  finding,
  host,
  onDismiss,
}: {
  finding: CheckFinding;
  host: PaperAgentsHost;
  onDismiss?: () => void;
}) {
  return (
    <li data-severity={finding.severity ?? "warning"}>
      <strong>{finding.message}</strong>
      {finding.detail ? <p>{finding.detail}</p> : null}
      {finding.suggestion ? (
        <p className="check-hint">
          <Lightbulb size={13} aria-hidden="true" /> {finding.suggestion}
        </p>
      ) : null}
      <div>
        {finding.file && finding.line ? (
          <button
            type="button"
            className="check-link"
            onClick={() => host.openPlace(finding.file!, finding.line!)}
          >
            {finding.file}, line {finding.line}
          </button>
        ) : null}
        {finding.page ? <small>Page {finding.page} of the PDF</small> : null}
        {onDismiss ? (
          <button type="button" className="check-dismiss" onClick={onDismiss}>
            Dismiss
          </button>
        ) : null}
      </div>
    </li>
  );
}

function CheckRow({
  row,
  tools,
  open,
  onToggle,
}: {
  row: Row;
  tools: ChecksTools;
  open: boolean;
  onToggle: () => void;
}) {
  const { host, running } = tools;
  const [editing, setEditing] = useState(false);
  const { result } = row;
  const { findings, dismissed } = result;
  const isRunning = running?.id === row.id;
  const state = isRunning
    ? "running"
    : result.state === "problems" &&
        findings.some(({ severity }) => severity === "error")
      ? "errors"
      : result.state;
  return (
    <li className="check-row" data-state={state} data-stale={result.stale || undefined}>
      <button
        type="button"
        className="check-name"
        aria-expanded={open}
        onClick={onToggle}
      >
        <span className="check-icon" aria-hidden="true">
          <row.icon size={16} />
        </span>
        <span>
          <strong>{row.title}</strong>
          <small>{isRunning ? `${row.doing}…` : resultText(result)}</small>
        </span>
        <span className="check-mark" aria-hidden="true">
          {isRunning ? (
            <LoaderCircle size={16} className="spin" />
          ) : (
            <Mark result={result} />
          )}
        </span>
        <ChevronRight size={14} aria-hidden="true" />
      </button>
      {open && editing && row.own ? (
        <OwnCheckForm
          tools={tools}
          check={row.own}
          onCancel={() => setEditing(false)}
          onSave={(draft) => {
            updateCustomCheck(host.projectId, row.id, draft);
            setEditing(false);
            return undefined;
          }}
        />
      ) : open ? (
        <div className="check-body">
          <p>{row.about}</p>
          {result.reason ? <p role="alert">{result.reason}</p> : null}
          {findings.length ? (
            <ul className="check-findings">
              {findings.map((finding, index) => (
                <Finding
                  key={index}
                  finding={finding}
                  host={host}
                  onDismiss={
                    alwaysOn(row.id)
                      ? undefined
                      : () =>
                          dismissFinding(host.projectId, {
                            check: row.id,
                            key: findingKey(finding),
                            finding,
                          })
                  }
                />
              ))}
            </ul>
          ) : null}
          {dismissed.length ? (
            <details className="check-dismissed">
              <summary>{dismissed.length} dismissed</summary>
              <ul>
                {dismissed.map((item) => (
                  <li key={item.key}>
                    <span>{item.finding.message}</span>
                    <button
                      type="button"
                      className="check-link"
                      onClick={() => restoreFinding(host.projectId, item)}
                    >
                      Bring Back
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
          <div className="check-actions">
            <button
              type="button"
              disabled={Boolean(running)}
              onClick={() => void tools.run([row.id])}
            >
              {result.state === "new" ? "Run This Check" : "Check Again"}
            </button>
            {findings.length ? (
              <button
                type="button"
                disabled={Boolean(running)}
                onClick={() => void tools.fix([{ title: row.title, findings }])}
              >
                Fix with AI
              </button>
            ) : null}
            {row.own ? (
              <>
                <button
                  type="button"
                  aria-label={`Edit ${row.title}`}
                  disabled={Boolean(running)}
                  onClick={() => setEditing(true)}
                >
                  Edit
                </button>
                <button
                  type="button"
                  aria-label={`Remove ${row.title}`}
                  title={
                    row.own.everywhere ? "Removes it from all your papers" : undefined
                  }
                  disabled={Boolean(running)}
                  onClick={() => removeCustomCheck(host.projectId, row.id)}
                >
                  Remove
                </button>
              </>
            ) : alwaysOn(row.id) ? null : (
              <button
                type="button"
                title="Leaves this check out, and its warnings with it"
                disabled={Boolean(running)}
                onClick={() => setSkipped(host.projectId, row.id, true)}
              >
                Skip
              </button>
            )}
          </div>
        </div>
      ) : null}
    </li>
  );
}

/** How far the checks are, around what matters most right now. */
function Ring({ done, total, busy }: { done: number; total: number; busy: boolean }) {
  // One check has no steps to count: it turns until it is done.
  const turning = busy && total === 1;
  const share = turning ? 25 : total ? (done / total) * 100 : 0;
  return (
    <span
      className="checks-ring"
      data-turning={turning || undefined}
      role="progressbar"
      aria-label="Checks done"
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={turning ? undefined : done}
    >
      <svg viewBox="0 0 48 48" aria-hidden="true">
        <circle cx="24" cy="24" r="21" pathLength="100" />
        <circle
          cx="24"
          cy="24"
          r="21"
          pathLength="100"
          strokeDasharray={`${share} 100`}
          opacity={share ? 1 : 0}
        />
      </svg>
      <span aria-hidden="true">
        {turning ? null : total > 0 && done === total ? (
          <Check size={22} strokeWidth={2.4} />
        ) : (
          `${done}/${total}`
        )}
      </span>
    </span>
  );
}

/** Every check in view before anything runs, then what each one found. */
export function ChecksPanel({
  tools,
  onOpenTool,
}: {
  tools: ChecksTools | null;
  onOpenTool: (tool: PaperAgentTab) => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const runningId = tools?.running?.id;
  useEffect(() => {
    if (runningId)
      listRef.current
        ?.querySelector('[data-state="running"]')
        ?.scrollIntoView?.({ block: "nearest" });
  }, [runningId]);

  if (!tools)
    return (
      <div className="checks-panel">
        <p className="checks-empty">
          <ListChecks size={34} strokeWidth={1.4} aria-hidden="true" />
          Open a paper to check it.
        </p>
      </div>
    );

  const { checks, host, live, paper, running } = tools;
  const all: Row[] = [
    ...builtInChecks,
    ...(tools.writing || live.some((item) => checkFor(item) === writingCheck.id)
      ? [writingCheck]
      : []),
    ...checks.custom.map((check) => ({
      id: check.id,
      icon: check.words ? TextSearch : Sparkles,
      title: check.title,
      about: [
        `Your own check${check.words ? "" : ", read by the AI"}: ${check.instruction}.`,
        check.where ? `Only in “${check.where}”.` : "",
        check.everywhere ? "Used in all your papers." : "",
      ]
        .filter(Boolean)
        .join(" ")
        .replace(/([.?!])\.(?= |$)/, "$1"),
      doing: check.words ? "Looking for these words" : "The AI is reading your paper",
    })),
  ].map((check) => ({
    ...check,
    own: checks.custom.find(({ id }) => id === check.id),
    result: resultOf(checks, check.id, live, paper),
  }));
  const isSkipped = ({ id }: Row) => !alwaysOn(id) && checks.off.includes(id);
  const rows = all.filter((row) => !isSkipped(row));
  const skipped = all.filter(isSkipped);
  const passed = rows.filter(
    ({ result }) => result.state === "passed" && !result.stale,
  ).length;
  const problems = rows.filter(({ result }) => result.findings.length);
  const finished = passed === rows.length;
  const started = rows.some(({ result }) => result.state !== "new");
  const parts = [
    {
      title: "Your LaTeX",
      about: "what you wrote",
      rows: rows.filter(({ pdf }) => !pdf),
    },
    {
      title: "Your PDF",
      about: "what readers see",
      rows: rows.filter(({ pdf }) => pdf),
    },
  ];
  const current = rows.find(({ id }) => id === runningId);

  const add = (draft: CheckDraft) => {
    const added = addCustomCheck(host.projectId, draft);
    if (!added) return "This project has as many own checks as fit.";
    setAdding(false);
    setOpen(added.id);
    return undefined;
  };

  return (
    <div className="checks-panel" ref={listRef}>
      <section className="checks-summary" data-done={finished || undefined}>
        <Ring
          done={running ? running.done : passed}
          total={running ? running.total : rows.length}
          busy={Boolean(running)}
        />
        <div role="status">
          <strong>
            {running
              ? running.total === 1 && current
                ? current.title
                : running.id === "try"
                  ? "Trying your check"
                  : "Checking your paper"
              : finished
                ? skipped.length
                  ? "Nothing to fix"
                  : "Your paper is ready"
                : problems.length
                  ? countText(problems.flatMap(({ result }) => result.findings))
                  : started
                    ? `${passed} of ${rows.length} checks passed`
                    : "Check your paper"}
          </strong>
          <small>
            {running
              ? `${current?.doing ?? "Checking"}…`
              : finished
                ? skipped.length
                  ? `${skipped.length} ${skipped.length === 1 ? "check" : "checks"} skipped.`
                  : "Every check is green."
                : problems.length
                  ? "Fix each one, or dismiss what does not matter."
                  : "A close look at your LaTeX and at every page of the PDF."}
          </small>
        </div>
        {running ? (
          <button type="button" className="checks-stop" onClick={tools.stop}>
            Stop
          </button>
        ) : (
          <div className="checks-buttons">
            <button
              type="button"
              className="checks-primary"
              onClick={() => void tools.run(rows.map((row) => row.id))}
            >
              {started ? "Check Again" : `Run ${plural(rows.length, "Check")}`}
            </button>
            {problems.length ? (
              <button
                type="button"
                onClick={() =>
                  void tools.fix(
                    problems.map(({ title, result }) => ({
                      title,
                      findings: result.findings,
                    })),
                  )
                }
              >
                Fix All with AI
              </button>
            ) : null}
          </div>
        )}
      </section>

      {parts.map((part) =>
        part.rows.length ? (
          <section key={part.title} className="checks-part" aria-label={part.title}>
            <h3>
              {part.title} <small>{part.about}</small>
            </h3>
            {sameReason(part.rows) ? (
              <p className="checks-note" role="note">
                {sameReason(part.rows)}
              </p>
            ) : null}
            <ul className="checks-list">
              {part.rows.map((row) => (
                <CheckRow
                  key={row.id}
                  row={row}
                  tools={tools}
                  open={open === row.id}
                  onToggle={() => setOpen(open === row.id ? null : row.id)}
                />
              ))}
            </ul>
          </section>
        ) : null,
      )}

      {skipped.length ? (
        <section className="checks-skipped" aria-labelledby="checks-skipped-title">
          <h3 id="checks-skipped-title">Skipped</h3>
          <ul className="checks-list">
            {skipped.map((row) => (
              <li key={row.id} className="check-row">
                <span className="check-icon" aria-hidden="true">
                  <row.icon size={16} />
                </span>
                <span>{row.title}</span>
                <button
                  type="button"
                  className="check-link"
                  aria-label={`Use ${row.title} again`}
                  disabled={Boolean(running)}
                  onClick={() => setSkipped(host.projectId, row.id, false)}
                >
                  Use Again
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {adding ? (
        <section className="checks-part" aria-labelledby="checks-add-title">
          <h3 id="checks-add-title">New check</h3>
          <OwnCheckForm tools={tools} onSave={add} onCancel={() => setAdding(false)} />
        </section>
      ) : (
        <button type="button" className="checks-add" onClick={() => setAdding(true)}>
          <Plus size={14} aria-hidden="true" /> Add Your Own Check
        </button>
      )}

      <section className="checks-more" aria-labelledby="checks-more-title">
        <h3 id="checks-more-title">Before you submit</h3>
        {paperAgentTabs.map((tool) => (
          <button key={tool.id} type="button" onClick={() => onOpenTool(tool.id)}>
            <span className="check-icon" aria-hidden="true">
              <tool.icon size={16} />
            </span>
            <span>
              <strong>{tool.label}</strong>
              <small>{tool.about}</small>
            </span>
            <ChevronRight size={14} aria-hidden="true" />
          </button>
        ))}
      </section>
    </div>
  );
}
