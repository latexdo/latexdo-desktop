import { Coffee, Moon, Newspaper, Quote, Sun, Sunrise } from "lucide-react";
import { useEffect, useRef } from "react";
import {
  loadNotificationMode,
  notify,
  openNotificationCenter,
} from "../notifications/notifications";
import { recordWork } from "../statistics/days";
import { dailyLook, type Person } from "./dailyLook";
import { dayOf, dayPart, firstName } from "./dayTime";
import { learnKind, news, type NewsItem } from "./news";
import { saved } from "./saved";
import { wellbeingSettings } from "./wellbeingSettings";
import { breakIsDue, howLong, tick, workClock } from "./workClock";

const partIcons = { morning: Sunrise, afternoon: Sun, evening: Moon };
const newsIcons = { papers: Newspaper, citations: Quote };
const lastGreeting = saved("latexdo.lastGreeting", (stored) =>
  typeof stored === "string" ? stored : "",
);

const firstLookAfter = 4_000;
const lookEvery = 30 * 60_000;
const clockEvery = 15_000;
const again = 15;

const mayPopUp = () => loadNotificationMode() !== "do-not-disturb";
const see = { label: "See", run: openNotificationCenter };

/** The center shows the news itself, with its papers. */
const tellNews = (item: NewsItem) =>
  notify(item.title, {
    severity: "info",
    source: "News",
    popup: mayPopUp(),
    unlisted: true,
    icon: newsIcons[item.kind],
    action: {
      ...see,
      run: () => {
        learnKind(item.kind, true);
        see.run();
      },
    },
    onDismiss: () => learnKind(item.kind, false),
  });

/**
 * The part of LatexDo that looks after the person: a hello, the news, a word
 * when it is time for a break. All of it comes as notifications.
 */
export function WellbeingHost({
  name,
  person,
  ready,
}: {
  name: string;
  person: Person;
  /** False while the setup or a tour has the person's attention. */
  ready: boolean;
}) {
  const settings = wellbeingSettings.use();
  const items = news.use();
  const activeAt = useRef(Date.now());
  const latest = useRef({ name, person, settings });
  latest.current = { name, person, settings };
  /** News that was there already waits under the bell. */
  const told = useRef<Set<string> | null>(null);
  told.current ??= new Set(items.map(({ id }) => id));

  // Hello: once in the morning, the afternoon and the evening of a day.
  useEffect(() => {
    if (!ready || !settings.greeting) return;
    const greet = () => {
      const now = new Date();
      const part = dayPart(now);
      const mark = `${dayOf(now)} ${part}`;
      if (document.visibilityState === "hidden" || lastGreeting.get() === mark) return;
      lastGreeting.set(mark);
      const who = firstName(latest.current.name);
      const waiting = news.get().filter(({ read }) => !read);
      for (const { id } of waiting) told.current!.add(id);
      notify(`Good ${part}${who ? `, ${who}` : ""}`, {
        severity: "info",
        popup: mayPopUp(),
        icon: partIcons[part],
        detail:
          waiting
            .map(({ title }) => title)
            .slice(0, 2)
            .join(" · ") || "Hope you are doing well.",
        ...(waiting.length ? { action: see } : {}),
      });
    };
    const timer = window.setTimeout(greet, 600);
    document.addEventListener("visibilitychange", greet);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", greet);
    };
  }, [ready, settings.greeting]);

  useEffect(() => {
    if (!ready) return;
    // After the hello, which may say it already.
    const timer = window.setTimeout(() => {
      for (const item of news.get()) {
        if (item.read || told.current!.has(item.id)) continue;
        told.current!.add(item.id);
        tellNews(item);
      }
    }, 800);
    return () => window.clearTimeout(timer);
  }, [ready, items]);

  // News, soon after the start and then now and again.
  useEffect(() => {
    if (!ready) return;
    const look = () => void dailyLook(latest.current.person).catch(() => undefined);
    const first = window.setTimeout(look, firstLookAfter);
    const timer = window.setInterval(look, lookEvery);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [ready, person.orcid]);

  // The clock runs on what the person does, not on LatexDo being open.
  useEffect(() => {
    const active = () => {
      activeAt.current = Date.now();
    };
    const events = ["keydown", "pointerdown", "pointermove", "wheel"] as const;
    for (const event of events)
      window.addEventListener(event, active, { capture: true, passive: true });
    const timer = window.setInterval(() => {
      const now = Date.now();
      const clock = tick(workClock.get(), now, activeAt.current);
      workClock.set(clock);
      recordWork(clock.day, clock.today);
      const { breaks, breakAfter } = latest.current.settings;
      if (!breaks || !mayPopUp() || !breakIsDue(clock, breakAfter, now)) return;
      // Asked once; who works on is asked again after as long.
      workClock.set({ ...clock, next: clock.stretch + breakAfter * 60_000 });
      const today =
        clock.today > clock.stretch * 1.3 ? ` ${howLong(clock.today)} today.` : "";
      notify("Time for a break", {
        severity: "info",
        popup: true,
        icon: Coffee,
        detail: `You have been working for ${howLong(clock.stretch)}.${today}`,
        action: {
          label: `In ${again} min`,
          run: () =>
            workClock.set((now) => ({ ...now, next: now.stretch + again * 60_000 })),
        },
      });
    }, clockEvery);
    return () => {
      for (const event of events) window.removeEventListener(event, active, true);
      window.clearInterval(timer);
    };
  }, []);
  return null;
}
