import {
  BookOpenCheck,
  CircleAlert,
  CircleCheck,
  Coffee,
  Newspaper,
  PenLine,
  ScanSearch,
  Telescope,
  X,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import { getEnvironment, setEnvironment } from "../environments/environment";
import { openNotificationCenter } from "../notifications/notifications";
import { useReviewedPapers } from "../reviewing/reviewedPapers";
import { requestReview } from "../reviewing/reviewRequest";
import { news } from "../wellbeing/news";
import {
  dropWaiting,
  openWaiting,
  shortTimeLeft,
  timeLeft,
  titleOf,
  type WaitingTask,
} from "./waiting";
import "./waiting.css";

function useNow(ticking: boolean): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!ticking) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [ticking]);
  return now;
}

/** What could be done meanwhile: only what really waits for them. */
function useMeanwhile(task: WaitingTask) {
  const unread = news.use().filter(({ read }) => !read).length;
  const toReview = useReviewedPapers().filter(
    ({ outcome }) => outcome === "waiting",
  ).length;
  const here = getEnvironment();
  const ways: { icon: LucideIcon; label: string; run: () => void }[] = [];
  if (unread)
    ways.push({
      icon: Newspaper,
      label: unread === 1 ? "1 news" : `${unread} news`,
      run: openNotificationCenter,
    });
  if (toReview && here !== "review" && task.kind !== "check")
    ways.push({
      icon: BookOpenCheck,
      label: `${toReview} to review`,
      run: () => {
        setEnvironment("review");
        requestReview({});
      },
    });
  if (here !== "write")
    ways.push({
      icon: PenLine,
      label: "Write",
      run: () => setEnvironment("write"),
    });
  return ways;
}

const coffeeAfterMs = 2 * 60_000;

/** One long piece of work: the time left, and what to do until then. */
export function WaitingCard({
  task,
  popup,
  onHide,
}: {
  task: WaitingTask;
  popup?: boolean;
  /** Hides the popup; the work goes on. */
  onHide?: () => void;
}) {
  const running = task.state === "running";
  const now = useNow(running);
  const ways = useMeanwhile(task);
  const left = task.startedAt + task.expectedMs - now;
  const Icon = !running
    ? task.state === "ready"
      ? CircleCheck
      : CircleAlert
    : left > coffeeAfterMs
      ? Coffee
      : task.kind === "research"
        ? Telescope
        : ScanSearch;
  return (
    <div
      className={`notification-card waiting-card ${popup ? "notification-toast" : ""} ${
        task.state === "failed" ? "warning" : ""
      }`}
      role="group"
      aria-label={titleOf(task)}
    >
      <span className="notification-icon">
        <Icon size={18} strokeWidth={1.9} aria-hidden="true" />
      </span>
      <div className="notification-words">
        <strong>{titleOf(task)}</strong>
        <small>
          {running
            ? `${timeLeft(task, now)}${left > coffeeAfterMs ? ". Time for a coffee." : ""}`
            : task.about}
        </small>
        {running ? (
          <>
            <progress
              max={1}
              // It never looks finished before it is.
              value={Math.min(0.95, (now - task.startedAt) / task.expectedMs)}
              aria-label="Progress"
            />
            {task.note ? <small>{task.note}</small> : null}
            {ways.length ? (
              <span className="waiting-ways" role="group" aria-label="Meanwhile">
                {ways.map(({ icon: Way, label, run }) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() => {
                      onHide?.();
                      run();
                    }}
                  >
                    <Way size={13} aria-hidden="true" />
                    {label}
                  </button>
                ))}
              </span>
            ) : null}
          </>
        ) : null}
      </div>
      {running ? null : (
        <button
          type="button"
          className="notification-action"
          onClick={() => openWaiting(task)}
        >
          See
        </button>
      )}
      {popup || !running ? (
        <button
          type="button"
          className="notification-delete"
          title={running ? "Hide" : "Delete"}
          aria-label={running ? "Hide" : `Delete: ${titleOf(task)}`}
          onClick={() => (running ? onHide?.() : dropWaiting(task.id))}
        >
          <X size={12} strokeWidth={2.4} aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}

/** The time left, always in sight beside the bell. */
export function WaitingTime({ task }: { task: WaitingTask }) {
  const running = task.state === "running";
  const now = useNow(running);
  const Icon = task.kind === "research" ? Telescope : ScanSearch;
  return (
    <button
      type="button"
      className="statusbar-item waiting-time"
      title={running ? `${titleOf(task)} · ${timeLeft(task, now)}` : titleOf(task)}
      aria-label={running ? `${titleOf(task)}, ${timeLeft(task, now)}` : titleOf(task)}
      onClick={() => (running ? openNotificationCenter() : openWaiting(task))}
    >
      <Icon size={12} aria-hidden="true" />
      {running
        ? shortTimeLeft(task, now)
        : task.state === "ready"
          ? "Ready"
          : "Stopped"}
    </button>
  );
}
