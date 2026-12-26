import { Coffee, Moon, Settings2, Sun, Sunrise, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { loadNotificationMode } from "../notifications/notifications";
import { dailyLook, type Person } from "./dailyLook";
import { dayOf, dayPart, firstName, type DayPart } from "./dayTime";
import { news, readAllNews } from "./news";
import { NewsList } from "./NewsList";
import { saved } from "./saved";
import { wellbeingSettings } from "./wellbeingSettings";
import { breakIsDue, howLong, tick, workClock } from "./workClock";
import "./wellbeing.css";

const partIcons = { morning: Sunrise, afternoon: Sun, evening: Moon };
const lastGreeting = saved("latexdo.lastGreeting", (stored) =>
  typeof stored === "string" ? stored : "",
);

/** A greeting without news says hello, and goes. */
const helloLasts = 9_000;
const firstLookAfter = 4_000;
const lookEvery = 30 * 60_000;
const clockEvery = 15_000;
const again = 15;

/**
 * The part of LatexDo that looks after the person: a hello with the news, a
 * word when it is time for a break. One card at a time, in the same corner.
 */
export function WellbeingHost({
  name,
  person,
  ready,
  onOpenSettings,
}: {
  name: string;
  person: Person;
  /** False while the setup or a tour has the person's attention. */
  ready: boolean;
  onOpenSettings: () => void;
}) {
  const settings = wellbeingSettings.use();
  const items = news.use();
  const [greeting, setGreeting] = useState<DayPart | null>(null);
  const [breakDue, setBreakDue] = useState(false);
  const activeAt = useRef(Date.now());
  const held = useRef(false);
  const latest = useRef({ person, settings });
  latest.current = { person, settings };

  // Hello: once in the morning, the afternoon and the evening of a day.
  useEffect(() => {
    if (!ready || !settings.greeting) return;
    const greet = () => {
      const now = new Date();
      const part = dayPart(now);
      const mark = `${dayOf(now)} ${part}`;
      if (document.visibilityState === "hidden" || lastGreeting.get() === mark) return;
      lastGreeting.set(mark);
      setGreeting(part);
    };
    const timer = window.setTimeout(greet, 600);
    document.addEventListener("visibilitychange", greet);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", greet);
    };
  }, [ready, settings.greeting]);

  const unread = items.filter((item) => !item.read);
  // Results of reviews are rare and waited for: they do not wait for a hello.
  const result = unread.find((item) => item.kind === "reviews")?.id;
  useEffect(() => {
    if (ready && result && loadNotificationMode() !== "do-not-disturb")
      setGreeting((shown) => shown ?? dayPart(new Date()));
  }, [ready, result]);
  const showsNews = greeting !== null && unread.length > 0;
  const closeGreeting = () => {
    if (unread.length) readAllNews();
    setGreeting(null);
  };
  useEffect(() => {
    if (!greeting || showsNews) return;
    const timer = window.setInterval(() => {
      if (!held.current) setGreeting(null);
    }, helloLasts);
    return () => window.clearInterval(timer);
  }, [greeting, showsNews]);
  // Writing goes first. What was not read stays under the bell.
  useEffect(() => {
    if (!greeting) return;
    const since = Date.now();
    const onKey = (event: KeyboardEvent) => {
      const typing = (event.target as Element | null)?.closest?.(
        "textarea, input, [contenteditable='true'], .monaco-editor",
      );
      if (typing && Date.now() - since > 6_000) setGreeting(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [greeting]);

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
      const { breaks, breakAfter } = latest.current.settings;
      if (!breaks || loadNotificationMode() === "do-not-disturb") setBreakDue(false);
      // Someone who left took the break already.
      else if (!clock.stretch) setBreakDue(false);
      else if (breakIsDue(clock, breakAfter, now)) setBreakDue(true);
    }, clockEvery);
    return () => {
      for (const event of events) window.removeEventListener(event, active, true);
      window.clearInterval(timer);
    };
  }, []);
  const breakOver = (minutes: number) => {
    workClock.set((clock) =>
      minutes
        ? { ...clock, next: clock.stretch + minutes * 60_000 }
        : { ...clock, stretch: 0, next: 0 },
    );
    setBreakDue(false);
  };

  if (!ready) return null;
  const clock = workClock.get();
  if (breakDue)
    return (
      <section
        className="wellbeing-card is-break"
        role="alertdialog"
        aria-label="Time for a break"
      >
        <Coffee size={30} strokeWidth={1.5} aria-hidden="true" />
        <h2>Time for a break</h2>
        <p>
          You have been working for {howLong(clock.stretch)}.
          {clock.today > clock.stretch * 1.3 ? ` ${howLong(clock.today)} today.` : ""}
        </p>
        <div className="wellbeing-actions">
          <button type="button" onClick={() => breakOver(again)}>
            In {again} Minutes
          </button>
          <button type="button" className="is-main" onClick={() => breakOver(0)}>
            Take a Break
          </button>
        </div>
      </section>
    );
  if (!greeting) return null;
  const Icon = partIcons[greeting];
  const who = firstName(name);
  return (
    <section
      className="wellbeing-card"
      aria-label="Welcome back"
      onPointerEnter={() => (held.current = true)}
      onPointerLeave={() => (held.current = false)}
    >
      <header>
        <Icon size={30} strokeWidth={1.5} aria-hidden="true" />
        <div role="status">
          <h2>
            Good {greeting}
            {who ? `, ${who}` : ""}
          </h2>
          <p>Hope you are doing well.</p>
        </div>
        <button
          type="button"
          className="wellbeing-close"
          aria-label="Close"
          title="Close"
          onClick={closeGreeting}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </header>
      {unread.length ? (
        <>
          <NewsList items={unread} onDone={closeGreeting} />
          <button
            type="button"
            className="wellbeing-tune"
            onClick={() => {
              closeGreeting();
              onOpenSettings();
            }}
          >
            <Settings2 size={13} aria-hidden="true" /> Choose what you get
          </button>
        </>
      ) : null}
    </section>
  );
}
