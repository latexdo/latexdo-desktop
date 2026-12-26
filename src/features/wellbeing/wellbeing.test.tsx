import { NotificationCenter } from "../../components/NotificationCenter";
import {
  clearNotifications,
  getNotifications,
  saveNotificationMode,
} from "../notifications/notifications";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dayPart, endOfEvening, isEvening } from "./dayTime";
import { activeInterests, findInterests } from "./interests";
import { addNews, news } from "./news";
import { candidates, choosePapers, newPapersUrl, tellingWeight } from "./paperAlerts";
import { WellbeingHost } from "./WellbeingHost";
import { readWellbeing, wellbeingSettings } from "./wellbeingSettings";
import { breakIsDue, howLong, readClock, tick, workClock } from "./workClock";

const minute = 60_000;
const at = (hour: number) => new Date(2026, 11, 26, hour, 30);

describe("the clock of someone at work", () => {
  const work = (minutes: number, start = readClock(null), from = at(9).getTime()) => {
    let clock = tick(start, from, from);
    for (let passed = 1; passed <= minutes; passed += 1)
      clock = tick(clock, from + passed * minute, from + passed * minute);
    return clock;
  };

  it("counts work, and starts again after a pause or a night", () => {
    const clock = work(125);
    expect(howLong(clock.stretch)).toBe("2 h 05");
    const later = clock.at + 10 * minute;
    expect(tick(clock, later, clock.activeAt)).toMatchObject({ stretch: 0 });
    expect(tick(clock, later, clock.activeAt).today).toBe(clock.today);
    const morning = clock.at + 20 * 60 * minute;
    expect(tick(clock, morning, morning)).toMatchObject({ stretch: 0, today: 0 });
  });

  it("waits for a moment without typing, but not for ever", () => {
    const clock = work(121);
    expect(breakIsDue(clock, 120, clock.at)).toBe(false);
    expect(breakIsDue(clock, 120, clock.at + 20_000)).toBe(true);
    expect(breakIsDue(work(126), 120, clock.at + 5 * minute)).toBe(true);
    expect(breakIsDue(clock, 180, clock.at + 20_000)).toBe(false);
  });
});

describe("the day", () => {
  it("knows its parts and an evening that passes midnight", () => {
    expect([8, 14, 21, 2].map((hour) => dayPart(at(hour)))).toEqual([
      "morning",
      "afternoon",
      "evening",
      "evening",
    ]);
    const hours = { eveningFrom: 19, morningFrom: 7 };
    expect([18, 19, 23, 3, 7].map((hour) => isEvening(at(hour), hours))).toEqual([
      false,
      true,
      true,
      true,
      false,
    ]);
    expect(new Date(endOfEvening(at(22), 7)).getDate()).toBe(27);
    expect(new Date(endOfEvening(at(3), 7)).getDate()).toBe(26);
  });

  it("falls back where saved settings make no sense", () => {
    expect(readWellbeing({ breakAfter: 1, papersCount: 30, eveningFrom: 99 })).toEqual(
      readWellbeing(null),
    );
  });
});

describe("papers worth reading", () => {
  const titles = [
    "Large Language Models for Code Review",
    "Code Review at Scale with Large Language Models",
    "Program Comprehension in Practice",
    "Tools for Program Comprehension",
  ];
  const work = (title: string, part: object = {}) => ({
    id: `https://openalex.org/${title}`,
    title,
    publication_date: "2026-12-20",
    authorships: [{ author: { display_name: "A" } }, { author: { display_name: "B" } }],
    primary_location: { source: { display_name: "arXiv", type: "repository" } },
    abstract_inverted_index: { code: [0, 5], review: [1, 6] },
    ...part,
  });
  const now = at(12).getTime();
  const taste = { interests: ["code review"], titles, known: new Set<string>() };

  it("finds what someone works on, without empty phrases", () => {
    const found = findInterests(titles.map((title) => ({ title, own: true })));
    expect(found).toEqual(
      expect.arrayContaining([
        "large language models",
        "code review",
        "program comprehension",
      ]),
    );
    expect(found).toHaveLength(3);
    expect(
      activeInterests(
        { interests: ["Pharo"], notInterested: ["Code Review"] },
        found,
      )[0],
    ).toBe("Pharo");
  });

  it("asks only for the interest", () => {
    const filter = new URL(newPapersUrl('code "review", a|b', now)).searchParams.get(
      "filter",
    );
    expect(filter).toContain('title_and_abstract.search:"code review a b"');
  });

  it("keeps few, and none from places that take anything", () => {
    const found = candidates(
      {
        results: [
          ...[1, 2, 3, 4, 5].map((n) => work(`Better Code Review for Teams ${n}`)),
          work("Code Review Uploaded by Anyone", {
            primary_location: {
              source: { display_name: "Zenodo", type: "repository" },
            },
          }),
          work("Cooking Soup for Large Families", { abstract_inverted_index: {} }),
          work("Code Review from the Future", { publication_date: "2027-05-01" }),
        ],
      },
      now,
    );
    const chosen = choosePapers(found, taste, 3);
    expect(chosen).toHaveLength(3);
    expect(chosen.every(({ title }) => title.startsWith("Better"))).toBe(true);
    const known = new Set(["bettercodereviewforteams1"]);
    expect(
      choosePapers(found, { ...taste, known }, 5).map(({ title }) => title),
    ).not.toContain("Better Code Review for Teams 1");
    expect(tellingWeight(10)).toBeGreaterThan(tellingWeight(5000));
  });
});

describe("its notifications", () => {
  beforeEach(() => {
    localStorage.clear();
    for (const store of [news, wellbeingSettings, workClock]) store.forget();
    clearNotifications();
    saveNotificationMode("reviewing");
    vi.useFakeTimers({ now: at(20) });
    window.latexdo = {
      runtime: "browser",
      listVenues: () => Promise.resolve([]),
    } as never;
  });
  afterEach(() => vi.useRealTimers());
  const host = (ready = true) => (
    <>
      <WellbeingHost
        name="Ada Lovelace"
        person={{ orcid: "", papers: [] }}
        ready={ready}
      />
      <NotificationCenter />
    </>
  );

  it("says hello by name, not over the setup, and goes by itself", () => {
    const { rerender } = render(host(false));
    act(() => void vi.advanceTimersByTime(2_000));
    expect(screen.queryByText(/Good evening/)).toBeNull();
    rerender(host());
    act(() => void vi.advanceTimersByTime(1_000));
    expect(screen.getByText("Good evening, Ada")).toBeInTheDocument();
    expect(screen.getByText("Hope you are doing well.")).toBeInTheDocument();
    act(() => void vi.advanceTimersByTime(10_000));
    expect(screen.queryByText(/Good evening/)).toBeNull();
    // It is a notification: it stays under the bell.
    fireEvent.click(screen.getByRole("button", { name: "Notifications" }));
    expect(screen.getByText("Good evening, Ada")).toBeInTheDocument();
  });

  it("does not pop up when it should not disturb", () => {
    saveNotificationMode("do-not-disturb");
    render(host());
    act(() => void vi.advanceTimersByTime(1_000));
    expect(screen.queryByText(/Good evening/)).toBeNull();
  });

  it("says once that there is news, and opens it", () => {
    render(host());
    act(() => void vi.advanceTimersByTime(12_000));
    act(() => addNews({ kind: "reviews", title: "ICSE 2026: 2 of 3", at: 1 }));
    act(() => void vi.advanceTimersByTime(1_000));
    expect(screen.getAllByText("ICSE 2026: 2 of 3")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "See" }));
    expect(screen.getByRole("dialog", { name: "Notifications" })).toBeInTheDocument();
    expect(screen.getAllByText("ICSE 2026: 2 of 3")).toHaveLength(1);
    expect(news.get()).toMatchObject([{ read: true }]);
  });

  it("puts waiting news into the hello, not beside it", () => {
    vi.setSystemTime(at(14));
    addNews({ kind: "papers", title: "3 new papers for you", at: 1 });
    render(host());
    act(() => void vi.advanceTimersByTime(2_000));
    expect(screen.getByText("Good afternoon, Ada")).toBeInTheDocument();
    expect(screen.getAllByText("3 new papers for you")).toHaveLength(1);
  });

  it("reminds of a break once, and again later when asked", () => {
    const now = Date.now();
    workClock.set({
      ...readClock(null),
      stretch: 130 * minute,
      at: now,
      activeAt: now,
      day: "2026-12-26",
    });
    render(host());
    act(() => void vi.advanceTimersByTime(16_000));
    expect(screen.getByText("Time for a break")).toBeInTheDocument();
    act(() => void vi.advanceTimersByTime(15_000));
    expect(
      getNotifications().filter(({ message }) => message === "Time for a break"),
    ).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "In 15 min" }));
    const { next, stretch } = workClock.get();
    expect(next - stretch).toBe(15 * minute);
  });
});
