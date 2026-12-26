import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { ownPapers } from "../wellbeing/ownPapers";
import { days, daysInARow, lastDays, readDays, recordWords, recordWork } from "./days";
import { StatisticsPanel } from "./StatisticsPanel";
import { WordsRecorder } from "./WordsRecorder";

const hour = 3_600_000;
const today = new Date(2026, 11, 26, 15);

beforeEach(() => {
  localStorage.clear();
  days.forget();
  ownPapers.forget();
});

describe("the days", () => {
  it("counts work and typed words, not pasted files", () => {
    recordWork("2026-12-26", 2 * hour);
    recordWork("2026-12-26", hour);
    recordWords(100, 130, today);
    recordWords(130, 125, today);
    recordWords(125, 9000, today);
    expect(days.get()).toEqual({ "2026-12-26": { work: 2 * hour, words: 25 } });
  });

  it("fills days off, also over the end of a month", () => {
    const all = { "2026-02-27": { work: hour, words: -5 } };
    const week = lastDays(all, 7, new Date(2026, 2, 2, 9));
    expect(week.map(({ day }) => day.slice(5))).toEqual([
      "02-24",
      "02-25",
      "02-26",
      "02-27",
      "02-28",
      "03-01",
      "03-02",
    ]);
    expect(week[3]).toMatchObject({ work: hour, words: 0 });
  });

  it("keeps the row until the day is over", () => {
    const worked = { work: hour, words: 0 };
    const all = { "2026-12-23": worked, "2026-12-24": worked, "2026-12-25": worked };
    expect(daysInARow(all, today)).toBe(3);
    expect(daysInARow({ ...all, "2026-12-26": worked }, today)).toBe(4);
    expect(daysInARow({ "2026-12-23": worked }, today)).toBe(0);
  });

  it("survives damaged storage", () => {
    expect(readDays({ nonsense: 1, "2026-12-26": { work: "a", words: 3 } })).toEqual({
      "2026-12-26": { work: 0, words: 3 },
    });
    expect(readDays([1])).toEqual({});
  });

  it("does not take another file for words written", () => {
    const { rerender } = render(<WordsRecorder file="a" words={10} />);
    rerender(<WordsRecorder file="b" words={60} />);
    expect(days.get()).toEqual({});
    rerender(<WordsRecorder file="b" words={63} />);
    expect(Object.values(days.get())).toEqual([{ work: 0, words: 3 }]);
  });
});

it("shows time or words, for a week or a month", () => {
  recordWords(0, 12);
  render(<StatisticsPanel onOpenAccount={() => undefined} />);
  const table = () => screen.getByRole("table");
  expect(within(table()).getAllByRole("row")).toHaveLength(7);
  fireEvent.click(screen.getByRole("button", { name: "Month" }));
  fireEvent.click(screen.getByRole("button", { name: "Words" }));
  expect(within(table()).getAllByRole("row")).toHaveLength(30);
  expect(within(table()).getByText("12 words")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Add your ORCID iD" })).toBeVisible();
});
