import { saved } from "../wellbeing/saved";
import type { Place } from "./sky";

export const minutesInDay = 1440;

/** The hour someone wants to see, in minutes; null goes with the clock. */
export const skyTime = saved<number | null>("latexdo.sky-time.v1", (stored) =>
  typeof stored === "number" && stored >= 0 && stored < minutesInDay
    ? Math.round(stored)
    : null,
);

/** How far the day is, there. */
export function minutesAt(time: number, { zone }: Place): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: zone,
  }).formatToParts(time);
  const value = (type: string) =>
    Number(parts.find((part) => part.type === type)?.value);
  return value("hour") * 60 + value("minute");
}

/** That hour of today, there; now when none was chosen. */
export const timeOf = (
  minutes: number | null,
  place: Place,
  now = Date.now(),
): number =>
  minutes === null ? now : now + (minutes - minutesAt(now, place)) * 60_000;
