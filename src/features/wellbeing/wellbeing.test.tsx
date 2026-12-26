import { NotificationCenter } from "../../components/NotificationCenter";
import {
  clearNotifications,
  getNotifications,
  saveNotificationMode,
} from "../notifications/notifications";
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as outcomes from "../reviewing/outcomes";
import { dailyLook } from "./dailyLook";
import {
  clockText,
  dayPart,
  endOfEvening,
  isEvening,
  useEveningAppearance,
} from "./dayTime";
import { activeInterests, findInterests } from "./interests";
import { addNews, news } from "./news";
import { candidates, choosePapers, newPapersUrl, tellingWeight } from "./paperAlerts";
import { WellbeingHost } from "./WellbeingHost";
import { ownPapers } from "./ownPapers";
import { NewsSettingsPage } from "./NewsSettingsPage";
import { WellbeingSettingsPage } from "./WellbeingSettingsPage";
import { changeWellbeing, readWellbeing, wellbeingSettings } from "./wellbeingSettings";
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

describe("the clock for the evening", () => {
  beforeEach(() => {
    localStorage.clear();
    wellbeingSettings.forget();
  });

  it("is set by hand, by key and in figures, and never to nothing", () => {
    render(<WellbeingSettingsPage />);
    const dark = screen.getByRole("slider", { name: "Dark from" });
    fireEvent.keyDown(dark, { key: "ArrowRight" });
    expect(dark).toHaveAttribute("aria-valuetext", "19:15");
    fireEvent.change(screen.getByLabelText("Light from, time"), {
      target: { value: "06:40" },
    });
    expect(clockText(wellbeingSettings.get().morningFrom)).toBe("06:40");
    fireEvent.change(screen.getByLabelText("Light from, time"), {
      target: { value: "19:15" },
    });
    expect(clockText(wellbeingSettings.get().morningFrom)).toBe("06:40");
    const hours = wellbeingSettings.get();
    const time = (hour: number, minute: number) =>
      isEvening(new Date(2026, 11, 26, hour, minute), hours);
    expect([time(19, 14), time(19, 15), time(6, 39), time(6, 40)]).toEqual([
      false,
      true,
      true,
      false,
    ]);
    expect(new Date(endOfEvening(at(22), hours.morningFrom)).getMinutes()).toBe(40);
    fireEvent.click(screen.getByRole("checkbox", { name: "Dark in the evening" }));
    expect(screen.queryByRole("slider")).toBeNull();
  });
});

describe("every switch, off and on again", () => {
  const person = { orcid: "0000-0002-1825-0097", papers: [] };
  beforeEach(() => {
    localStorage.clear();
    for (const store of [news, wellbeingSettings, workClock, ownPapers]) store.forget();
    clearNotifications();
    saveNotificationMode("reviewing");
  });
  afterEach(() => vi.useRealTimers());
  const press = (name: string) =>
    fireEvent.click(screen.getByRole("checkbox", { name }));
  const titles = () => getNotifications().map(({ message }) => message);

  it("Say hello", () => {
    vi.useFakeTimers({ now: at(8) });
    const page = (
      <>
        <WellbeingSettingsPage />
        <WellbeingHost name="Ada" person={{ orcid: "", papers: [] }} ready />
      </>
    );
    changeWellbeing({ greeting: false });
    render(page);
    act(() => void vi.advanceTimersByTime(3_000));
    expect(titles()).toEqual([]);
    press("Say hello");
    act(() => void vi.advanceTimersByTime(1_000));
    expect(titles()).toEqual(["Good morning, Ada"]);
  });

  it("Remind me to take a break", () => {
    vi.useFakeTimers({ now: at(9) });
    changeWellbeing({ greeting: false, breaks: false });
    const now = Date.now();
    workClock.set({
      ...readClock(null),
      stretch: 130 * minute,
      at: now,
      activeAt: now,
      day: "2026-12-26",
    });
    render(
      <>
        <WellbeingSettingsPage />
        <WellbeingHost name="Ada" person={{ orcid: "", papers: [] }} ready />
      </>,
    );
    act(() => void vi.advanceTimersByTime(31_000));
    expect(titles()).toEqual([]);
    press("Remind me to take a break");
    act(() => void vi.advanceTimersByTime(31_000));
    expect(titles()).toEqual(["Time for a break"]);
  });

  it("Dark in the evening", () => {
    vi.useFakeTimers({ now: at(21) });
    const { result } = renderHook(() => useEveningAppearance("light"));
    expect(result.current).toBe("dark");
    render(<WellbeingSettingsPage />);
    press("Dark in the evening");
    expect(result.current).toBe("light");
    press("Dark in the evening");
    expect(result.current).toBe("dark");
  });

  it.each([
    ["New papers for me", "papers", /search=|title_and_abstract/],
    ["Citations of my papers", "citations", /author\.orcid/],
  ])("%s", async (name, setting, asked) => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", (url: string) => {
      urls.push(decodeURIComponent(String(url)));
      return Promise.resolve(new Response(JSON.stringify({ results: [] })));
    });
    window.latexdo = { runtime: "browser" } as never;
    changeWellbeing({
      papers: false,
      citations: false,
      reviews: false,
      interests: ["code review"],
    });
    render(<NewsSettingsPage person={person} />);
    // Months apart, so that it is time for each of them again.
    const later = (months: number) => ({ now: Date.now() + months * 31 * 86_400_000 });
    await act(() => dailyLook(person, later(1)));
    expect(urls.filter((url) => asked.test(url))).toEqual([]);
    press(name);
    expect(wellbeingSettings.get()).toMatchObject({ [setting]: true });
    await act(() => dailyLook(person, later(2)));
    expect(urls.some((url) => asked.test(url))).toBe(true);
    vi.unstubAllGlobals();
  });

  it("Results of papers I reviewed", async () => {
    window.latexdo = { runtime: "browser" } as never;
    changeWellbeing({ papers: false, citations: false, reviews: false });
    const look = vi
      .spyOn(outcomes, "checkOutcomes")
      .mockResolvedValue([
        { venue: "ICSE", year: 2026, reviewed: 3, accepted: 2, program: 1200 } as never,
      ]);
    render(<NewsSettingsPage person={person} />);
    const later = (months: number) => ({ now: Date.now() + months * 31 * 86_400_000 });
    await act(() => dailyLook(person, later(1)));
    expect(look).not.toHaveBeenCalled();
    press("Results of papers I reviewed");
    await act(() => dailyLook(person, later(2)));
    expect(news.get().map(({ title }) => title)).toEqual([
      "ICSE 2026: 2 of the 3 papers you reviewed were accepted",
    ]);
    press("Results of papers I reviewed");
    await act(() => dailyLook(person, later(3)));
    expect(look).toHaveBeenCalledTimes(1);
    look.mockRestore();
  });
});
