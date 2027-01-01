/*
 * Work that takes minutes: what it is, how long it usually takes here, and
 * whether it is ready. The person can do something else, or get a coffee.
 */
import { useSyncExternalStore } from "react";
import { loadNotificationMode } from "../notifications/notifications";
import { saved } from "../wellbeing/saved";

export type WaitingKind = "research" | "check";

export interface WaitingTask {
  id: number;
  kind: WaitingKind;
  state: "running" | "ready" | "failed";
  /** What it is about: the question, or the paper. */
  about: string;
  startedAt: number;
  expectedMs: number;
  /** What was done so far, in a few words. */
  note?: string;
  /** Goes to the result. */
  show: () => void;
}

/** Until it has run here once, on an AI service or on this computer. */
const firstGuess: Record<WaitingKind, { away: number; here: number }> = {
  research: { away: 5 * 60_000, here: 12 * 60_000 },
  check: { away: 3 * 60_000, here: 7 * 60_000 },
};
const keptTimes = 5;

/** How long the last ones took, by kind and model. */
export const taskTimes = saved<Record<string, number[]>>(
  "latexdo.task-times.v1",
  (stored) =>
    typeof stored === "object" && stored !== null && !Array.isArray(stored)
      ? Object.fromEntries(
          Object.entries(stored).map(([key, times]) => [
            key,
            (Array.isArray(times) ? times : [])
              .filter((time): time is number => Number.isFinite(time) && time > 0)
              .slice(-keptTimes),
          ]),
        )
      : {},
);

/** The middle one: one slow evening does not change what is usual. */
export function usualTime(kind: WaitingKind, model: string, onThisComputer: boolean) {
  const times = [...(taskTimes.get()[`${kind} ${model}`] ?? [])].sort((a, b) => a - b);
  return (
    times[Math.floor(times.length / 2)] ??
    firstGuess[kind][onThisComputer ? "here" : "away"]
  );
}

export function timeLeft({ startedAt, expectedMs }: WaitingTask, now: number): string {
  const left = startedAt + expectedMs - now;
  if (left <= 0) return "Longer than usual, still working";
  const minutes = Math.ceil(left / 60_000);
  return minutes > 1 ? `About ${minutes} min left` : "Less than a minute left";
}

/** For the narrow status bar. */
export function shortTimeLeft(
  { startedAt, expectedMs }: WaitingTask,
  now: number,
): string {
  const left = startedAt + expectedMs - now;
  return left > 60_000 ? `${Math.ceil(left / 60_000)} min` : left > 0 ? "< 1 min" : "…";
}

let tasks: readonly WaitingTask[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const change = (next: readonly WaitingTask[]) => {
  tasks = next;
  for (const listener of listeners) listener();
};
const patch = (id: number, part: Partial<WaitingTask>) => {
  if (tasks.some((task) => task.id === id))
    change(tasks.map((task) => (task.id === id ? { ...task, ...part } : task)));
};

export const getWaiting = () => tasks;
export const useWaiting = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getWaiting,
    getWaiting,
  );

export const dropWaiting = (id: number) =>
  change(tasks.filter((task) => task.id !== id));

const readyTitles: Record<WaitingKind, string> = {
  research: "Your research is ready",
  check: "The check is ready",
};
export const titleOf = ({ kind, state }: WaitingTask) =>
  state === "ready"
    ? readyTitles[kind]
    : state === "failed"
      ? kind === "research"
        ? "The research stopped"
        : "The check stopped"
      : kind === "research"
        ? "Deep research"
        : "Checking the paper";

/** The system says it when LatexDo is not in front: they may be elsewhere. */
function tellSystem(task: WaitingTask): void {
  const mode = loadNotificationMode();
  if (mode === "do-not-disturb" || mode === "reading") return;
  if (
    typeof Notification === "undefined" ||
    Notification.permission !== "granted" ||
    (document.visibilityState !== "hidden" && document.hasFocus())
  )
    return;
  try {
    const notification = new Notification(titleOf(task), {
      // Never the title of a paper under review, on a screen others may see.
      body: task.kind === "research" ? task.about : "Open LatexDo to see it.",
      tag: `latexdo-waiting-${task.id}`,
    });
    notification.onclick = () => {
      window.focus();
      openWaiting(task);
      notification.close();
    };
  } catch {
    // It still waits in the window.
  }
}

/** Goes there; what was seen no longer waits. */
export function openWaiting(task: WaitingTask): void {
  if (task.state !== "running") dropWaiting(task.id);
  task.show();
}

export interface Waiting {
  note(text: string): void;
  end(result: "ready" | "failed" | "stopped"): void;
}

export function startWaiting({
  kind,
  model,
  onThisComputer,
  about,
  show,
}: Pick<WaitingTask, "kind" | "about" | "show"> & {
  model: string;
  onThisComputer: boolean;
}): Waiting {
  const id = nextId++;
  const startedAt = Date.now();
  change([
    {
      id,
      kind,
      state: "running",
      about,
      startedAt,
      expectedMs: usualTime(kind, model, onThisComputer),
      show,
    },
    ...tasks,
  ]);
  if (typeof Notification !== "undefined" && Notification.permission === "default")
    void Notification.requestPermission().catch(() => undefined);
  let ended = false;
  return {
    note: (note) => {
      if (!ended) patch(id, { note });
    },
    end: (result) => {
      if (ended) return;
      ended = true;
      // Stopped by the person: nothing to tell them.
      if (result === "stopped") return dropWaiting(id);
      if (result === "ready")
        taskTimes.set((all) => ({
          ...all,
          [`${kind} ${model}`]: [
            ...(all[`${kind} ${model}`] ?? []),
            Date.now() - startedAt,
          ].slice(-keptTimes),
        }));
      patch(id, { state: result });
      const task = tasks.find((other) => other.id === id);
      if (task) tellSystem(task);
    },
  };
}

/** For tests. */
export function forgetWaiting(): void {
  tasks = [];
  taskTimes.forget();
}
