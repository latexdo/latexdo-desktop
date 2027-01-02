/*
 * How long someone has been working without a pause. Only time in use counts:
 * LatexDo left open over lunch is not work, and is a break.
 */
import { dayOf } from "./dayTime";
import { saved } from "./saved";

export interface WorkClock {
  /** Work since the last break, in milliseconds. */
  stretch: number;
  day: string;
  today: number;
  /** When something was last typed, clicked or scrolled. */
  activeAt: number;
  /** When the clock last looked. */
  at: number;
  /** The stretch at which to remind again; 0 for the first time. */
  next: number;
}

const minute = 60_000;
/** Reading a page takes a while: silence is only a pause after this. */
export const stillWorking = 4 * minute;
export const breakLength = 8 * minute;
/** The computer slept in between when more than this went by. */
const longestStep = 2 * minute;

export function readClock(stored: unknown): WorkClock {
  const from = (stored && typeof stored === "object" ? stored : {}) as Partial<
    Record<keyof WorkClock, unknown>
  >;
  const time = (key: keyof WorkClock) =>
    typeof from[key] === "number" &&
    Number.isFinite(from[key]) &&
    Number(from[key]) >= 0
      ? Number(from[key])
      : 0;
  return {
    stretch: time("stretch"),
    day: typeof from.day === "string" ? from.day : "",
    today: time("today"),
    activeAt: time("activeAt"),
    at: time("at"),
    next: time("next"),
  };
}

export function tick(clock: WorkClock, now: number, activeAt: number): WorkClock {
  const day = dayOf(new Date(now));
  const quiet = now - activeAt;
  const step = now - clock.at;
  // A gap in the clock itself is a break as well: LatexDo was closed.
  const rested =
    quiet >= breakLength || activeAt - clock.activeAt >= breakLength || step < 0;
  const worked =
    clock.at && step > 0 && step <= longestStep && quiet < stillWorking ? step : 0;
  return {
    stretch: rested ? 0 : clock.stretch + worked,
    day,
    today: (clock.day === day ? clock.today : 0) + worked,
    activeAt,
    at: now,
    next: rested ? 0 : clock.next,
  };
}

/** Not in the middle of a sentence, unless there is never a pause. */
const pause = 15_000;
const patience = 5 * minute;

export function breakIsDue(clock: WorkClock, after: number, now: number): boolean {
  const due = clock.next || after * minute;
  if (clock.stretch < due) return false;
  return now - clock.activeAt >= pause || clock.stretch >= due + patience;
}

export const workClock = saved("latexdo.workClock.v1", readClock);

/** "2 h", "1 h 30", "45 min" */
export function howLong(milliseconds: number): string {
  const minutes = Math.max(1, Math.round(milliseconds / minute));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (!hours) return `${minutes} min`;
  return rest ? `${hours} h ${String(rest).padStart(2, "0")}` : `${hours} h`;
}
