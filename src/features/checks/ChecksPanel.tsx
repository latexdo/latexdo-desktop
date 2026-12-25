import { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronRight,
  CircleCheck,
  CircleX,
  Lightbulb,
  ListChecks,
  type LucideIcon,
  Play,
  Plus,
  RotateCw,
  Search,
  Sparkles,
  Square,
  Trash2,
  TriangleAlert,
  Wrench,
} from "lucide-react";
import type { PaperAgentsHost } from "../paperAgents/panelParts";
import { paperAgentTabs, type PaperAgentTab } from "../paperAgents/PaperAgentsPanel";
import { builtInChecks } from "./checkList";
import {
  addCustomCheck,
  changeChecks,
  removeCustomCheck,
  type CheckFinding,
  type CheckOutcome,
  type ProjectChecks,
} from "./checksStore";
import "./ChecksPanel.css";

export interface ChecksTools {
  host: PaperAgentsHost;
  checks: ProjectChecks;
  /** Mark of the paper as it is now; empty while it is not known yet. */
  paper: string;
  running: { id: string; done: number; total: number } | null;
  run(ids: string[]): Promise<void>;
  stop(): void;
  fix(items: { title: string; findings: CheckFinding[] }[]): Promise<void>;
}

interface Row {
  id: string;
  icon: LucideIcon;
  title: string;
  about: string;
  own: boolean;
}

const plural = (count: number, word: string) =>
  `${count} ${word}${count === 1 ? "" : "s"}`;

function resultText(outcome: CheckOutcome | undefined, stale: boolean): string {
  if (!outcome) return "Not checked yet";
  if (outcome.state === "broken") return "Could not run";
  const text =
    outcome.state === "passed"
      ? "All good"
      : `${plural(outcome.findings.length, "thing")} to look at`;
  return stale ? `${text} · paper changed since` : text;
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
  const { checks, host, paper, running } = tools;
  const outcome = checks.outcomes[row.id];
  const isRunning = running?.id === row.id;
  const wanted = !checks.off.includes(row.id);
  const stale = Boolean(outcome && paper && outcome.paper !== paper);
  const state = isRunning ? "running" : (outcome?.state ?? "new");
  return (
    <li className="check-row" data-state={state} data-stale={stale || undefined}>
      <div className="check-head">
        <input
          type="checkbox"
          checked={wanted}
          disabled={Boolean(running)}
          aria-label={`Include ${row.title}`}
          title={wanted ? "Included in Run Checks" : "Left out of Run Checks"}
          onChange={() =>
            changeChecks(host.projectId, (current) => ({
              ...current,
              off: wanted
                ? [...current.off, row.id]
                : current.off.filter((id) => id !== row.id),
            }))
          }
        />
        <button
          type="button"
          className="check-name"
          aria-expanded={open}
          onClick={onToggle}
        >
          <span className="check-icon" aria-hidden="true">
            {isRunning ? <Search size={16} /> : <row.icon size={16} />}
          </span>
          <span>
            <strong>{row.title}</strong>
            <small>
              {isRunning ? "This check is running…" : resultText(outcome, stale)}
            </small>
          </span>
          <span className="check-mark" aria-hidden="true">
            {isRunning || !outcome ? null : outcome.state === "passed" ? (
              <Check size={15} />
            ) : outcome.state === "problems" ? (
              <TriangleAlert size={15} />
            ) : (
              <CircleX size={15} />
            )}
          </span>
          <ChevronRight size={14} aria-hidden="true" />
        </button>
      </div>
      {open ? (
        <div className="check-body">
          <p>{row.about}</p>
          {outcome?.state === "broken" ? <p role="alert">{outcome.reason}</p> : null}
          {outcome?.findings.length ? (
            <ul className="check-findings">
              {outcome.findings.map((finding, index) => (
                <li key={index}>
                  <strong>{finding.message}</strong>
                  {finding.detail ? <p>{finding.detail}</p> : null}
                  {finding.suggestion ? (
                    <p className="check-hint">
                      <Lightbulb size={13} aria-hidden="true" /> {finding.suggestion}
                    </p>
                  ) : null}
                  {finding.file && finding.line ? (
                    <button
                      type="button"
                      className="check-link"
                      onClick={() => host.openPlace(finding.file!, finding.line!)}
                    >
                      {finding.file}, line {finding.line}
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
          <div className="check-actions">
            <button
              type="button"
              disabled={Boolean(running)}
              onClick={() => void tools.run([row.id])}
            >
              <RotateCw size={12} aria-hidden="true" />
              {outcome ? "Check again" : "Run this check"}
            </button>
            {outcome?.findings.length ? (
              <button
                type="button"
                disabled={Boolean(running)}
                onClick={() =>
                  void tools.fix([{ title: row.title, findings: outcome.findings }])
                }
              >
                <Wrench size={12} aria-hidden="true" />
                Fix with AI
              </button>
            ) : null}
            {row.own ? (
              <button
                type="button"
                aria-label={`Remove ${row.title}`}
                disabled={Boolean(running)}
                onClick={() => removeCustomCheck(host.projectId, row.id)}
              >
                <Trash2 size={12} aria-hidden="true" />
                Remove
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </li>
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
  const [wish, setWish] = useState("");
  const [note, setNote] = useState("");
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

  const { checks, host, paper, running } = tools;
  const rows: Row[] = [
    ...builtInChecks.map((check) => ({ ...check, own: false })),
    ...checks.custom.map((check) => ({
      id: check.id,
      icon: Sparkles,
      title: check.title,
      about: `Your own check, read by the AI: ${check.instruction}`,
      own: true,
    })),
  ];
  const wanted = rows.filter((row) => !checks.off.includes(row.id));
  const current = (row: Row) => {
    const outcome = checks.outcomes[row.id];
    return outcome && (!paper || outcome.paper === paper) ? outcome : null;
  };
  const passed = wanted.filter((row) => current(row)?.state === "passed").length;
  const problems = wanted.filter((row) => checks.outcomes[row.id]?.findings.length);
  const finished = wanted.length > 0 && passed === wanted.length;
  const progress = running ? running.done : passed;
  const total = running ? running.total : wanted.length;

  const add = () => {
    const added = addCustomCheck(host.projectId, wish);
    if (!added) {
      setNote(wish.trim() ? "This project has as many own checks as fit." : "");
      return;
    }
    setWish("");
    setNote("");
    setOpen(added.id);
  };

  return (
    <div className="checks-panel" ref={listRef}>
      <section className="checks-summary" data-done={finished || undefined}>
        <span className="checks-face" aria-hidden="true">
          {running ? (
            <Search size={28} strokeWidth={1.6} />
          ) : finished ? (
            <CircleCheck size={28} strokeWidth={1.6} />
          ) : (
            <ListChecks size={28} strokeWidth={1.6} />
          )}
        </span>
        <div role="status">
          <strong>
            {running
              ? "Checking your paper"
              : finished
                ? "Your paper is ready"
                : `${passed} of ${wanted.length} done`}
          </strong>
          <small>
            {running
              ? `${rows.find((row) => row.id === running.id)?.title ?? "Check"} · ${running.done + 1} of ${running.total}`
              : finished
                ? "Every check you chose is fine."
                : "This is what will be checked. Untick what you do not need."}
          </small>
        </div>
        <i
          role="progressbar"
          aria-label="Checks done"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={progress}
        >
          <b style={{ width: `${total ? (progress / total) * 100 : 0}%` }} />
        </i>
        <div className="checks-buttons">
          {running ? (
            <button type="button" onClick={tools.stop}>
              <Square size={12} aria-hidden="true" />
              Stop
            </button>
          ) : (
            <button
              type="button"
              className="checks-primary"
              disabled={!wanted.length}
              onClick={() => void tools.run(wanted.map((row) => row.id))}
            >
              <Play size={12} aria-hidden="true" />
              Run {plural(wanted.length, "check")}
            </button>
          )}
          {!running && problems.length ? (
            <button
              type="button"
              onClick={() =>
                void tools.fix(
                  problems.map((row) => ({
                    title: row.title,
                    findings: checks.outcomes[row.id]!.findings,
                  })),
                )
              }
            >
              <Wrench size={12} aria-hidden="true" />
              Fix all with AI
            </button>
          ) : null}
        </div>
      </section>

      <ul className="checks-list" aria-label="Checks">
        {rows.map((row) => (
          <CheckRow
            key={row.id}
            row={row}
            tools={tools}
            open={open === row.id}
            onToggle={() => setOpen(open === row.id ? null : row.id)}
          />
        ))}
      </ul>

      <form
        className="checks-add"
        onSubmit={(event) => {
          event.preventDefault();
          add();
        }}
      >
        <label htmlFor="checks-wish">
          <Sparkles size={13} aria-hidden="true" /> Add your own check
        </label>
        <div>
          <input
            id="checks-wish"
            value={wish}
            maxLength={600}
            placeholder="Every figure is explained in the text"
            onChange={(event) => setWish(event.target.value)}
          />
          <button type="submit" aria-label="Add this check" disabled={!wish.trim()}>
            <Plus size={14} aria-hidden="true" />
          </button>
        </div>
        <small>
          {note ||
            host.aiProblem ||
            "The AI reads your paper for it. You can also ask for one in the AI chat."}
        </small>
      </form>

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
