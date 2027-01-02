import { useEffect, useRef, useState, type PointerEvent } from "react";
import {
  ArrowRight,
  Check,
  CircleAlert,
  Compass,
  FlaskConical,
  Link2,
  LoaderCircle,
  MoonStar,
  Sunrise,
  Undo2,
  X,
  type LucideIcon,
} from "lucide-react";
import type { LinkedResult } from "../../../electron/linkedResults";
import { useEscape } from "../../useEscape";
import {
  AiNotice,
  PlaceButton,
  WebLink,
  type PaperAgentsHost,
} from "../paperAgents/panelParts";
import { errorText } from "../paperAgents/useAgentTask";
import {
  nightTasks,
  openCards,
  type Night,
  type NightCard,
  type NightTask,
} from "./night";
import type { NightShift } from "./useNightShift";
import "../paperAgents/PaperAgentsPanel.css";
import "./nightShift.css";

const tasks: Record<NightTask, { label: string; about: string; icon: LucideIcon }> = {
  citations: {
    label: "Check citations",
    about: "Does each one exist, and say what you write?",
    icon: Link2,
  },
  results: {
    label: "Rerun results",
    about: "Run your scripts, compare the numbers",
    icon: FlaskConical,
  },
  related: {
    label: "Find missing papers",
    about: "Real papers you do not cite yet",
    icon: Compass,
  },
};
const shownOrder: NightTask[] = ["citations", "results", "related"];

export function NightShiftPanel({
  shift,
  host,
  hidden,
}: {
  shift: NightShift;
  host: PaperAgentsHost;
  hidden?: boolean;
}) {
  const panel = useRef<HTMLElement>(null);
  const close = () => shift.setOpen(false);
  useEscape(!hidden && close);
  useEffect(() => panel.current?.focus(), []);
  const { night } = shift;
  return (
    <section
      ref={panel}
      className="paper-agents night-shift"
      aria-labelledby="night-shift-title"
      tabIndex={-1}
      hidden={hidden}
    >
      <button
        type="button"
        className="paper-agents-close"
        aria-label="Close"
        onClick={close}
      >
        <X size={16} />
      </button>
      <div className="paper-agents-body">
        {!night ? (
          <Evening shift={shift} host={host} />
        ) : night.status === "working" ? (
          <AtWork shift={shift} night={night} />
        ) : (
          <Morning shift={shift} night={night} host={host} />
        )}
      </div>
    </section>
  );
}

function Head({
  icon: Icon,
  title,
  children,
}: {
  icon: LucideIcon;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <header className="paper-agents-intro">
      <span aria-hidden="true">
        <Icon size={30} strokeWidth={1.6} />
      </span>
      <h3 id="night-shift-title">{title}</h3>
      <p>{children}</p>
    </header>
  );
}

function Evening({ shift, host }: { shift: NightShift; host: PaperAgentsHost }) {
  const [results, setResults] = useState<LinkedResult[] | null>(null);
  const [chosen, setChosen] = useState<ReadonlySet<NightTask>>(
    () => new Set(host.aiProblem ? ["citations"] : ["citations", "related"]),
  );
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const { runnable } = shift;
  useEffect(() => {
    let here = true;
    void runnable()
      .catch(() => [])
      .then((found) => {
        if (!here) return;
        setResults(found);
        if (found.length) setChosen((current) => new Set([...current, "results"]));
      });
    return () => {
      here = false;
    };
  }, [runnable]);

  const commands = [...new Set((results ?? []).map(({ command }) => command!))];
  const names = (results ?? [])
    .filter(({ command }) => !left.has(command!))
    .map(({ name }) => name);
  const unavailable = (task: NightTask) =>
    task === "results"
      ? results && !results.length
        ? "No linked results in this paper"
        : ""
      : task === "related" && host.aiProblem
        ? "Needs the AI assistant"
        : "";
  const work = nightTasks.filter(
    (task) =>
      chosen.has(task) &&
      !unavailable(task) &&
      (task !== "results" || names.length > 0),
  );

  return (
    <>
      <Head icon={MoonStar} title="Night Shift">
        LatexDo works while you sleep. Nothing in your paper changes until you say so.
      </Head>
      <div className="night-shift-tasks" role="group" aria-label="Work for tonight">
        {shownOrder.map((task) => {
          const { label, about, icon: Icon } = tasks[task];
          const why = unavailable(task);
          const on = chosen.has(task) && !why;
          return (
            <button
              key={task}
              type="button"
              aria-pressed={on}
              disabled={Boolean(why) || (task === "results" && !results)}
              onClick={() =>
                setChosen((current) => {
                  const next = new Set(current);
                  if (!next.delete(task)) next.add(task);
                  return next;
                })
              }
            >
              <Icon size={24} strokeWidth={1.6} aria-hidden="true" />
              <strong>{label}</strong>
              <small>{why || about}</small>
            </button>
          );
        })}
      </div>
      {work.includes("results") || (chosen.has("results") && commands.length > 1) ? (
        <fieldset className="night-shift-commands">
          <legend>Scripts</legend>
          {commands.map((command) => (
            <label key={command}>
              <input
                type="checkbox"
                checked={!left.has(command)}
                onChange={() =>
                  setLeft((current) => {
                    const next = new Set(current);
                    if (!next.delete(command)) next.add(command);
                    return next;
                  })
                }
              />
              <code>{command}</code>
            </label>
          ))}
        </fieldset>
      ) : null}
      <AiNotice host={host} />
      <div className="paper-agents-actions">
        <button
          type="button"
          className="paper-agents-primary"
          disabled={!work.length || !results}
          onClick={() => shift.start(work, work.includes("results") ? names : [])}
        >
          Start Night Shift
        </button>
      </div>
      <small className="paper-agents-note">
        Leave LatexDo running, the computer plugged in and its lid open.
      </small>
    </>
  );
}

function TaskList({ night }: { night: Night }) {
  return (
    <ul className="night-shift-progress">
      {shownOrder.map((task) => {
        const state = night.tasks[task];
        if (!state) return null;
        const Icon =
          state.state === "working"
            ? LoaderCircle
            : state.state === "done"
              ? Check
              : state.state === "waiting"
                ? MoonStar
                : CircleAlert;
        const text =
          state.note ||
          (state.state === "waiting"
            ? "Later"
            : state.state === "done" && task !== "related"
              ? `${state.right} ${state.right === 1 ? "check" : "checks"} found nothing wrong`
              : state.state === "done"
                ? "Done"
                : "Working");
        return (
          <li key={task} data-state={state.state}>
            <Icon size={17} aria-hidden="true" />
            <strong>{tasks[task].label}</strong>
            <small>{text}</small>
          </li>
        );
      })}
    </ul>
  );
}

function AtWork({ shift, night }: { shift: NightShift; night: Night }) {
  const count = night.cards.length;
  return (
    <>
      <Head icon={MoonStar} title="Good night">
        {count
          ? `${count} ${count === 1 ? "thing" : "things"} for you so far.`
          : "You can close this and go to bed."}
      </Head>
      <div role="status">
        <TaskList night={night} />
      </div>
      <div className="paper-agents-actions">
        <button type="button" onClick={shift.stop}>
          Stop
        </button>
      </div>
      <small className="paper-agents-note">
        Keep this paper open, the computer plugged in and its lid open.
      </small>
    </>
  );
}

function Morning({
  shift,
  night,
  host,
}: {
  shift: NightShift;
  night: Night;
  host: PaperAgentsHost;
}) {
  const waiting = openCards(night);
  const card = waiting[0];
  const decided = night.cards.length - waiting.length;
  const [last, setLast] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const previous = night.cards.find(({ id, decision }) => id === last && decision);
  // What was added to a file by another tool is not taken out again.
  const canUndo =
    previous &&
    (previous.decision === "declined" ||
      previous.kind === "edit" ||
      previous.kind === "look");
  const attempt = async (work: () => Promise<void> | void) => {
    if (busy) return;
    setBusy(true);
    setProblem("");
    try {
      await work();
    } catch (reason) {
      setProblem(errorText(reason));
    } finally {
      setBusy(false);
    }
  };
  const accepted = night.cards.some(
    ({ kind, decision }) => kind !== "look" && decision === "accepted",
  );
  return (
    <>
      {card ? (
        <>
          <div className="night-shift-count">
            <Sunrise size={17} aria-hidden="true" />
            <h3 id="night-shift-title">Good morning</h3>
            <span>
              {decided + 1} of {night.cards.length}
            </span>
          </div>
          <Card
            key={card.id}
            card={card}
            host={host}
            busy={busy}
            onAccept={(names) =>
              void attempt(async () => {
                await shift.accept(card, names);
                setLast(card.id);
              })
            }
            onDecline={() =>
              void attempt(() => {
                shift.decline(card);
                setLast(card.id);
              })
            }
          />
        </>
      ) : (
        <Head icon={Sunrise} title={night.cards.length ? "All done" : "Good morning"}>
          {night.cards.length
            ? "You went through everything."
            : night.status === "stopped"
              ? "The night was cut short. Nothing to go through."
              : "Nothing needs you."}
        </Head>
      )}
      {problem ? <p role="alert">{problem}</p> : null}
      {canUndo ? (
        <div className="paper-agents-actions">
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void attempt(async () => {
                await shift.undo(previous);
                setLast(null);
              })
            }
          >
            <Undo2 size={13} aria-hidden="true" /> Undo last
          </button>
        </div>
      ) : null}
      {!card ? (
        <div className="paper-agents-actions">
          {accepted ? (
            <button
              type="button"
              className="paper-agents-primary"
              disabled={busy}
              onClick={() => void attempt(shift.compile)}
            >
              Build PDF
            </button>
          ) : null}
          <button type="button" onClick={shift.clear}>
            New Night Shift
          </button>
        </div>
      ) : null}
      {shift.error ? <p role="alert">{shift.error}</p> : null}
      <TaskList night={night} />
      {night.gaps.length ? (
        <details className="night-shift-gaps">
          <summary>{night.gaps.length} not confirmed</summary>
          <ul>
            {night.gaps.map(({ what, why }, index) => (
              <li key={index}>
                {what}
                <small>{why}</small>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </>
  );
}

const swipeDistance = 110;

/** One finding. Swipe, use the arrow keys, or press a button. */
function Card({
  card,
  host,
  busy,
  onAccept,
  onDecline,
}: {
  card: NightCard;
  host: PaperAgentsHost;
  busy: boolean;
  onAccept: (names: string[]) => void;
  onDecline: () => void;
}) {
  const [values, setValues] = useState<ReadonlySet<string>>(
    () => new Set(card.kind === "results" ? card.values.map(({ name }) => name) : []),
  );
  const [moved, setMoved] = useState(0);
  const from = useRef<number | null>(null);
  const element = useRef<HTMLElement>(null);
  useEffect(() => element.current?.focus({ preventScroll: true }), []);
  const canAccept = !busy && (card.kind !== "results" || values.size > 0);
  const accept = () => canAccept && onAccept([...values]);
  const decline = () => !busy && onDecline();
  const release = (event: PointerEvent, counts: boolean) => {
    if (from.current === null) return;
    const distance = event.clientX - from.current;
    from.current = null;
    setMoved(0);
    if (!counts) return;
    if (distance > swipeDistance) accept();
    if (distance < -swipeDistance) decline();
  };
  return (
    <article
      ref={element}
      className="night-shift-card"
      tabIndex={-1}
      aria-labelledby={`night-card-${card.id}`}
      data-leaning={
        moved > swipeDistance ? "yes" : moved < -swipeDistance ? "no" : undefined
      }
      style={
        moved
          ? { transform: `translateX(${moved}px) rotate(${moved / 60}deg)` }
          : undefined
      }
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget || event.repeat) return;
        if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
        event.preventDefault();
        if (event.key === "ArrowRight") accept();
        else decline();
      }}
      onPointerDown={(event) => {
        // Text in a card can still be selected with the mouse.
        if (
          event.button ||
          (event.target as Element).closest(
            "button, input, label, blockquote, del, ins",
          )
        )
          return;
        from.current = event.clientX;
        event.currentTarget.setPointerCapture?.(event.pointerId);
      }}
      onPointerMove={(event) => {
        if (from.current !== null) setMoved(event.clientX - from.current);
      }}
      onPointerUp={(event) => release(event, true)}
      onPointerCancel={(event) => release(event, false)}
    >
      <h4 id={`night-card-${card.id}`}>{card.title}</h4>
      <p>{card.text}</p>
      {card.kind === "edit" ? (
        <div className="night-shift-change">
          <del>{card.before}</del>
          <ins>{card.after}</ins>
        </div>
      ) : null}
      {card.kind === "results" ? (
        <div className="night-shift-values">
          {card.values.map(({ name, before, after }) => (
            <label key={name}>
              <input
                type="checkbox"
                checked={values.has(name)}
                onChange={() =>
                  setValues((current) => {
                    const next = new Set(current);
                    if (!next.delete(name)) next.add(name);
                    return next;
                  })
                }
              />
              <code>{name}</code>
              <span>{before}</span>
              <ArrowRight size={13} aria-label="becomes" />
              <strong>{after}</strong>
            </label>
          ))}
        </div>
      ) : null}
      {card.kind === "reference" ? (
        <blockquote>
          {card.passage}
          <cite>From your paper</cite>
        </blockquote>
      ) : null}
      {card.quote ? (
        <blockquote>
          {card.quote}
          <cite>From {card.origin}</cite>
        </blockquote>
      ) : null}
      <div className="paper-agents-actions">
        <PlaceButton host={host} file={card.file} line={card.line} />
        {card.url ? <WebLink url={card.url}>Open the paper</WebLink> : null}
      </div>
      <footer>
        {card.kind === "look" ? (
          <button type="button" disabled={busy} onClick={accept}>
            <Check size={18} aria-hidden="true" /> Got It
          </button>
        ) : (
          <>
            <button type="button" disabled={busy} onClick={decline}>
              <X size={18} aria-hidden="true" /> Decline
            </button>
            <button
              type="button"
              className="night-shift-accept"
              disabled={!canAccept}
              onClick={accept}
            >
              <Check size={18} aria-hidden="true" />{" "}
              {card.kind === "reference" ? "Add to Bibliography" : "Accept"}
            </button>
          </>
        )}
      </footer>
    </article>
  );
}
