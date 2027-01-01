/* What a night shift is asked, where it stands and what it found. Kept per
   paper folder, so the morning can come after LatexDo was closed. */

import type { ScholarlyPaper } from "../scholarly/scholarlyTypes";

export type NightTask = "results" | "citations" | "related";
export const nightTasks: readonly NightTask[] = ["results", "citations", "related"];

export interface NightValue {
  name: string;
  before: string;
  after: string;
}

interface CardBase {
  id: string;
  title: string;
  /** What was found, in a sentence or two. */
  text: string;
  /** A passage that is really in the source it names. */
  quote?: string;
  origin?: string;
  url?: string;
  file?: string;
  line?: number;
  decision?: "accepted" | "declined";
}
export type NightCard = CardBase &
  (
    | { kind: "edit"; file: string; before: string; after: string }
    | { kind: "reference"; paper: ScholarlyPaper; passage: string }
    | { kind: "results"; runId: string; values: NightValue[]; same: string[] }
    /** Something only the author can settle. */
    | { kind: "look" }
  );

export interface NightTaskState {
  state: "waiting" | "working" | "done" | "failed" | "skipped";
  note: string;
  /** Looked at and right. */
  right: number;
}

/** What nobody should take for checked. */
export interface NightGap {
  what: string;
  why: string;
}

export interface Night {
  status: "working" | "done" | "stopped";
  startedAt: number;
  endedAt: number;
  tasks: Partial<Record<NightTask, NightTaskState>>;
  cards: NightCard[];
  gaps: NightGap[];
}

const key = (folder: string) => `latexdo.nightShift.v1.${folder}`;

export function loadNight(folder: string): Night | null {
  try {
    const night = JSON.parse(
      localStorage.getItem(key(folder)) ?? "null",
    ) as Night | null;
    if (!night || !Array.isArray(night.cards) || !Array.isArray(night.gaps))
      return null;
    if (typeof night.tasks !== "object" || !night.tasks) return null;
    // Nothing works on it any more: LatexDo was closed.
    return night.status === "working" ? endNight(night, "stopped") : night;
  } catch {
    return null;
  }
}

/** False when it only lives as long as the window. */
export function saveNight(folder: string, night: Night | null): boolean {
  try {
    if (night) localStorage.setItem(key(folder), JSON.stringify(night));
    else localStorage.removeItem(key(folder));
    return true;
  } catch {
    return false;
  }
}

export function startNight(tasks: readonly NightTask[], now = Date.now()): Night {
  return {
    status: "working",
    startedAt: now,
    endedAt: 0,
    tasks: Object.fromEntries(
      nightTasks
        .filter((task) => tasks.includes(task))
        .map((task) => [task, { state: "waiting", note: "", right: 0 }]),
    ),
    cards: [],
    gaps: [],
  };
}

export function endNight(
  night: Night,
  status: "done" | "stopped",
  now = Date.now(),
): Night {
  const tasks = { ...night.tasks };
  for (const task of nightTasks) {
    const own = tasks[task];
    if (own?.state === "waiting" || own?.state === "working")
      tasks[task] = {
        ...own,
        state: "failed",
        note: "Stopped before it was finished.",
      };
  }
  return { ...night, status, endedAt: now, tasks };
}

export const openCards = (night: Night | null) =>
  night?.cards.filter(({ decision }) => !decision) ?? [];
