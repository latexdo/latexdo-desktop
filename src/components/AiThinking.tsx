import {
  BookOpen,
  Check,
  ChevronDown,
  Download,
  GitFork,
  PenLine,
  Search,
  Wrench,
  X,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import type { UiMessage } from "../features/ai/useAiAgent";
import {
  citedIn,
  sourcesOf,
  type AgentStep,
  type FoundSource,
  type ReadDepth,
  type StepKind,
} from "../features/ai/agentSteps";
import {
  isResearch,
  readingOf,
  researchFileName,
  researchText,
} from "../features/ai/researchFile";
import { downloadTextFile } from "../features/pdfResearch/reader/ResearchReviewExport";
import "./AiThinking.css";

type Doing = StepKind | "write";

const icons: Record<Exclude<Doing, "think">, LucideIcon> = {
  search: Search,
  read: BookOpen,
  follow: GitFork,
  tool: Wrench,
  write: PenLine,
};

/** One line icon that moves like the work it stands for. */
function DoingIcon({ doing, moving }: { doing: Doing; moving?: boolean }) {
  const Icon = doing === "think" ? null : icons[doing];
  return (
    <span className="ai-doing" data-doing={doing} data-moving={moving || undefined}>
      {Icon ? (
        <Icon size={16} strokeWidth={1.7} aria-hidden="true" />
      ) : (
        <span className="ai-doing-dots" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
      )}
    </span>
  );
}

const seconds = (ms: number) => {
  const all = Math.max(1, Math.round(ms / 1000));
  return all < 60 ? `${all} s` : `${Math.floor(all / 60)} min ${all % 60} s`;
};
const quoted = (value = "") => (value ? ` “${value}”` : "");
/** "replace_in_file" as someone would say it. */
const plainName = (name = "") => {
  const words = name.replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** What a step is called while it runs, and afterwards. */
function nameOf({ kind, name, subject }: AgentStep, running: boolean): string {
  switch (kind) {
    case "think":
      return running ? "Thinking" : "Thought";
    case "search":
      return `${running ? "Searching" : "Searched"}${quoted(subject)}`;
    case "read":
      return `${running ? "Reading" : "Read"}${quoted(subject)}`;
    case "follow":
      return `${running ? "Following" : "Followed"} the citations of${quoted(subject) || " a paper"}`;
    default:
      return `${plainName(name)}${subject ? ` · ${subject}` : ""}`;
  }
}

const times = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;

/** All of it in one line, once the answer is there. */
function summaryOf(steps: readonly AgentStep[]): string {
  const of = (kind: StepKind) => steps.filter((step) => step.kind === kind).length;
  const first = steps[0]!;
  const last = steps.at(-1)!;
  const time = seconds(last.startedAt + (last.ms ?? 0) - first.startedAt);
  const searches = of("search") + of("follow");
  const read = of("read");
  const did = [
    searches ? times(searches, "search", "searches") : "",
    searches ? times(sourcesOf(steps).length, "source") : "",
    read ? `${read} read` : "",
    of("tool") ? times(of("tool"), "action") : "",
  ].filter(Boolean);
  return did.length ? [...did, time].join(" · ") : `Thought for ${time}`;
}

function Found({
  found,
  total,
  onOpen,
}: {
  found: FoundSource[];
  total?: number;
  onOpen: (url: string) => void;
}) {
  const [all, setAll] = useState(false);
  const shown = all ? found : found.slice(0, 4);
  return (
    <ul className="ai-found">
      {shown.map((source) => (
        <li key={source.url}>
          <button type="button" title={source.url} onClick={() => onOpen(source.url)}>
            <strong>{source.title}</strong>
            <small>{source.about}</small>
          </button>
        </li>
      ))}
      {found.length > shown.length ? (
        <li>
          <button type="button" className="ai-found-more" onClick={() => setAll(true)}>
            {found.length - shown.length} more
            {total && total > found.length ? ` of ${total.toLocaleString()} found` : ""}
          </button>
        </li>
      ) : null}
    </ul>
  );
}

function Step({
  step,
  silent,
  onOpen,
}: {
  step: AgentStep;
  /** The model has said nothing of its thoughts: worth telling once. */
  silent: boolean;
  onOpen: (url: string) => void;
}) {
  const running = step.ms === undefined;
  return (
    <li
      data-running={running || undefined}
      data-failed={step.ok === false || undefined}
    >
      <DoingIcon doing={step.kind} moving={running} />
      <div className="ai-step">
        <p className="ai-step-name">
          <span>{nameOf(step, running)}</span>
          {step.ms !== undefined && step.ms >= 1000 ? (
            <time>{seconds(step.ms)}</time>
          ) : null}
        </p>
        {step.why ? <p className="ai-step-why">{step.why}</p> : null}
        {step.sources?.length ? (
          <ul className="ai-places" aria-label="Where it looked">
            {step.sources.map(({ name, state, count, ms }, index) => (
              <li
                key={`${name}-${index}`}
                data-state={state}
                title={ms === undefined ? undefined : `${(ms / 1000).toFixed(1)} s`}
              >
                {state === "asking" ? (
                  <i className="ai-place-asking" aria-hidden="true" />
                ) : state === "failed" ? (
                  <X size={11} aria-hidden="true" />
                ) : (
                  <Check size={11} aria-hidden="true" />
                )}
                {name}
                <b>
                  {state === "asking"
                    ? ""
                    : state === "failed"
                      ? "no answer"
                      : step.kind === "read"
                        ? count
                          ? ""
                          : "not there"
                        : (count ?? 0)}
                </b>
              </li>
            ))}
          </ul>
        ) : null}
        {step.text ? (
          <p className="ai-step-text">{step.text}</p>
        ) : step.kind === "think" && !running && silent ? (
          <p className="ai-step-text">This model does not tell its thoughts.</p>
        ) : null}
        {step.found?.length ? (
          <Found found={step.found} total={step.total} onOpen={onOpen} />
        ) : null}
      </div>
    </li>
  );
}

/** What the assistant does now, and everything it did, in order. */
export function AiThinking({
  message: { steps = [], text, pending },
  onOpenExternal,
}: {
  message: UiMessage;
  onOpenExternal?: (url: string) => void;
}) {
  // Open while it works; afterwards the answer comes first.
  const [chosen, setChosen] = useState<boolean | null>(null);
  const open = chosen ?? Boolean(pending);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!pending) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [pending]);
  if (!pending && !steps.length) return null;

  const told = steps.some(({ kind, text: thought }) => kind === "think" && thought);
  const running = steps.filter((step) => step.ms === undefined);
  const current = running.at(-1);
  const doing: Doing = current?.kind ?? (text ? "write" : "think");
  const title = !pending
    ? summaryOf(steps)
    : running.length > 1
      ? `${current!.kind === "read" ? "Reading" : "Searching"} ${running.length} things at once`
      : current
        ? nameOf(current, true)
        : text
          ? "Writing"
          : "Thinking";
  return (
    <section className="ai-thinking" data-pending={pending || undefined}>
      <button
        type="button"
        className="ai-thinking-head"
        aria-expanded={open && steps.length > 0}
        disabled={!steps.length}
        onClick={() => setChosen(!open)}
      >
        {pending ? <DoingIcon key={doing} doing={doing} moving /> : null}
        <span className="ai-thinking-title" role={pending ? "status" : undefined}>
          {title}
        </span>
        {pending && steps[0] ? <time>{seconds(now - steps[0].startedAt)}</time> : null}
        {steps.length ? <ChevronDown size={14} aria-hidden="true" /> : null}
      </button>
      {open && steps.length ? (
        <ol className="ai-steps" aria-label="What the assistant did">
          {steps.map((step, index) => (
            <Step
              key={step.id}
              step={step}
              silent={index === 0 && !told && !pending}
              onOpen={(url) => onOpenExternal?.(url)}
            />
          ))}
        </ol>
      ) : null}
    </section>
  );
}

/** What someone should know of a source before they rely on it. */
function trustOf({ paper }: FoundSource, read: ReadDepth | null): string {
  if (!paper) return "";
  return [
    read === "full" || read === "passages"
      ? "Read"
      : read === "abstract"
        ? "Abstract read"
        : "Not opened",
    paper.preprint ? "Preprint" : "",
    paper.cited ? `Cited ${paper.cited.toLocaleString()}×` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** The papers an answer rests on, numbered as in its text, and the way to keep it. */
export function AiSources({
  message: { steps = [], text },
  question = "",
  model,
  onOpenExternal,
}: {
  message: UiMessage;
  /** What was asked: it names the saved file. */
  question?: string;
  model?: string;
  onOpenExternal?: (url: string) => void;
}) {
  if (!isResearch(steps)) return null;
  const cited = citedIn(text, steps);
  const read = readingOf(steps);
  return (
    <>
      {cited.length ? (
        <ol className="ai-sources" aria-label="Sources">
          {cited.map((source) => (
            <li key={source.url}>
              <button
                type="button"
                title={source.url}
                onClick={() => onOpenExternal?.(source.url)}
              >
                <b>{source.number}</b>
                <span>
                  <strong>{source.title}</strong>
                  <small>{source.about}</small>
                  {source.paper ? (
                    <small>{trustOf(source, read(source.url))}</small>
                  ) : null}
                </span>
              </button>
            </li>
          ))}
        </ol>
      ) : null}
      <button
        type="button"
        className="ai-save-research"
        title="The answer, its sources and links, and how they were searched"
        onClick={() =>
          downloadTextFile(
            researchFileName(question),
            researchText({
              question: question || "Research",
              answer: text,
              steps,
              model,
            }),
          )
        }
      >
        <Download size={13} aria-hidden="true" />
        Save as text
      </button>
    </>
  );
}
