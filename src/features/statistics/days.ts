/*
 * What each day was: the time at work and the words written. Counted from the
 * day LatexDo learned to, and kept on this computer only.
 */
import { dayOf } from "../wellbeing/dayTime";
import { saved } from "../wellbeing/saved";

export interface DayRecord {
  /** Time at work, in milliseconds. */
  work: number;
  /** Words added, less the words taken away. */
  words: number;
}

export type Days = Record<string, DayRecord>;

const keep = 400;
const amount = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? value : 0;

export function readDays(stored: unknown): Days {
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) return {};
  return Object.fromEntries(
    Object.entries(stored as Record<string, Partial<DayRecord> | null>)
      .filter(([day, record]) => /^\d{4}-\d\d-\d\d$/.test(day) && record)
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-keep)
      .map(([day, record]) => [
        day,
        { work: Math.max(0, amount(record!.work)), words: amount(record!.words) },
      ]),
  );
}

export const days = saved("latexdo.days.v1", readDays);

const change = (day: string, part: (record: DayRecord) => Partial<DayRecord>) =>
  days.set((all) => {
    const record = all[day] ?? { work: 0, words: 0 };
    return readDays({ ...all, [day]: { ...record, ...part(record) } });
  });

/** The clock counts the whole day itself. */
export function recordWork(day: string, today: number): void {
  if (today > (days.get()[day]?.work ?? 0)) change(day, () => ({ work: today }));
}

/** More at once than anybody types: another version of the file, or a paste. */
const mostAtOnce = 200;

export function recordWords(before: number, after: number, now = new Date()): void {
  const by = after - before;
  if (!by || Math.abs(by) > mostAtOnce) return;
  change(dayOf(now), ({ words }) => ({ words: words + by }));
}

export interface ChartDay extends DayRecord {
  day: string;
  date: Date;
}

/** The last `count` days, today at the end; a day without work is there too. */
export function lastDays(all: Days, count: number, now = new Date()): ChartDay[] {
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    date.setDate(date.getDate() - (count - 1 - index));
    const day = dayOf(date);
    const record = all[day];
    return {
      day,
      date,
      work: record?.work ?? 0,
      words: Math.max(0, record?.words ?? 0),
    };
  });
}

/** Days at work without a gap. Today counts once it has begun, never against. */
export function daysInARow(all: Days, now = new Date()): number {
  const enough = 60_000;
  const date = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let count = 0;
  if ((all[dayOf(date)]?.work ?? 0) >= enough) count += 1;
  for (;;) {
    date.setDate(date.getDate() - 1);
    if ((all[dayOf(date)]?.work ?? 0) < enough) return count;
    count += 1;
  }
}
