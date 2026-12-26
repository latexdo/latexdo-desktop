/* What time it is for a person: the part of the day, and the evening. */
import { useEffect, useState } from "react";
import type { AppearanceMode } from "../settings/settings";
import { notify } from "../notifications/notifications";
import { saved } from "./saved";
import { wellbeingSettings, type WellbeingSettings } from "./wellbeingSettings";

export type DayPart = "morning" | "afternoon" | "evening";

export function dayPart(now: Date): DayPart {
  const hour = now.getHours();
  return hour >= 5 && hour < 12
    ? "morning"
    : hour >= 12 && hour < 18
      ? "afternoon"
      : "evening";
}

/** "2026-12-26", on this person's calendar. */
export function dayOf(now: Date): string {
  const two = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

/** The name to say hello with: "Dr. Ada Lovelace" is Ada. */
export function firstName(displayName: string): string {
  const parts = displayName.trim().split(/\s+/);
  while (parts.length > 1 && /^(?:dr|prof|mr|mrs|ms|mx|professor)\.?$/i.test(parts[0]))
    parts.shift();
  return parts[0] ?? "";
}

export function isEvening(
  now: Date,
  { eveningFrom, morningFrom }: Pick<WellbeingSettings, "eveningFrom" | "morningFrom">,
): boolean {
  // In whole minutes: 6:40 is no exact number of hours.
  const minute = now.getHours() * 60 + now.getMinutes();
  const [from, to] = [Math.round(eveningFrom * 60), Math.round(morningFrom * 60)];
  return from > to ? minute >= from || minute < to : minute >= from && minute < to;
}

/** 19.5 is "19:30". */
export function clockText(hour: number): string {
  const minutes = Math.round(hour * 60) % (24 * 60);
  const two = (value: number) => String(value).padStart(2, "0");
  return `${two(Math.floor(minutes / 60))}:${two(minutes % 60)}`;
}

/** The moment the evening that is on now ends. */
export function endOfEvening(now: Date, morningFrom: number): number {
  const end = new Date(now);
  const minutes = Math.round(morningFrom * 60);
  end.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
  if (end <= now) end.setDate(end.getDate() + 1);
  return end.getTime();
}

/** Until when the person's own choice of light or dark goes first. */
const ownChoice = saved("latexdo.eveningChoice", (stored) =>
  typeof stored === "number" ? stored : 0,
);
const toldAboutEvening = saved("latexdo.eveningTold", (stored) => stored === true);

/** Choosing light or dark by hand holds until the morning. */
export function keepChosenAppearance(now = new Date()): void {
  const settings = wellbeingSettings.get();
  if (settings.eveningDark && isEvening(now, settings))
    ownChoice.set(endOfEvening(now, settings.morningFrom));
}

/** The appearance to show: dark in the evening, the chosen one by day. */
export function useEveningAppearance(chosen: AppearanceMode): AppearanceMode {
  const settings = wellbeingSettings.use();
  const until = ownChoice.use();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const look = () => setNow(new Date());
    const timer = window.setInterval(look, 60_000);
    // After a night with the lid closed, the minute is long over.
    document.addEventListener("visibilitychange", look);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", look);
    };
  }, []);
  const dark =
    settings.eveningDark && isEvening(now, settings) && now.getTime() >= until;
  const changes = dark && chosen === "light";
  useEffect(() => {
    if (!changes || toldAboutEvening.get()) return;
    // Told once, and not over the setup or a tour.
    const timer = window.setInterval(() => {
      if (document.querySelector('[aria-modal="true"], .hello, .tour-coachmark'))
        return;
      window.clearInterval(timer);
      toldAboutEvening.set(true);
      notify("Dark for the evening, light again in the morning.", {
        severity: "info",
        popup: true,
        source: "Well-being",
        action: { label: "Keep Light", run: () => keepChosenAppearance() },
      });
    }, 1_000);
    return () => window.clearInterval(timer);
  }, [changes]);
  return dark ? "dark" : chosen;
}
