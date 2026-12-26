import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  checkOutcomes,
  editionsToCheck,
  findAccepted,
  takeAccepted,
  venueTotals,
} from "./outcomes";
import {
  forgetReviewedPapers,
  getReviewedPapers,
  reviewedPapersKey,
  venueOnPage,
  type ReviewedPaper,
} from "./reviewedPapers";

const day = 86_400_000;
const paper = (id: string, title: string, part: Partial<ReviewedPaper> = {}) =>
  ({
    id,
    title,
    fileName: `${id}.pdf`,
    venue: "ICSE",
    year: 2026,
    addedAt: 1,
    openedAt: 1,
    outcome: "waiting",
    outcomeFrom: null,
    outcomeAt: null,
    ...part,
  }) as ReviewedPaper;
const keep = (...papers: ReviewedPaper[]) => {
  localStorage.setItem(reviewedPapersKey, JSON.stringify(papers));
  forgetReviewedPapers();
};

beforeEach(() => {
  localStorage.clear();
  forgetReviewedPapers();
});

describe("what became of reviewed papers", () => {
  it("finds a paper whose title changed, and not one that is only close", () => {
    const list = [
      "FuzzIt: Finding Deep Bugs in Compilers",
      "An Empirical Study of Flaky Tests in Python",
    ];
    expect(findAccepted("FuzzIt: Finding Bugs in Compilers", list)).toBe(list[0]);
    expect(findAccepted("Empirical Study of Flaky Tests in Python", list)).toBe(
      list[1],
    );
    expect(findAccepted("An Empirical Study of Slow Tests in Java", list)).toBeNull();
    expect(findAccepted("", list)).toBeNull();
  });

  it("reads the conference on the first page", () => {
    expect(venueOnPage("Submitted to ICSE '27, not FSE 2026", ["FSE", "ICSE"])).toEqual(
      {
        venue: "ICSE",
        year: 2027,
      },
    );
    expect(venueOnPage("We cite ICSE papers", ["ICSE"])).toBeNull();
  });

  it("counts the accepted ones, once, and respects what the person said", () => {
    keep(
      paper("a", "Reading Code Together"),
      paper("b", "Nobody Took This"),
      paper("c", "Set by Hand", { outcome: "accepted", outcomeFrom: "you" }),
    );
    const list = { titles: ["Reading Code Together", "Other"], url: "u" };
    expect(takeAccepted("ICSE", 2026, list, 5)).toMatchObject({
      reviewed: 3,
      accepted: 2,
      program: 2,
    });
    expect(getReviewedPapers().map(({ outcome }) => outcome)).toEqual([
      "accepted",
      "absent",
      "accepted",
    ]);
    expect(takeAccepted("ICSE", 2026, list, 6)).toBeNull();
    expect(venueTotals(getReviewedPapers(), {})[0]).toMatchObject({
      reviewed: 3,
      accepted: 2,
      absent: 1,
    });
  });

  it("asks once a day, and only while something is open", () => {
    const now = 100 * day;
    const ask = (part: Partial<ReviewedPaper>, checks = {}) =>
      editionsToCheck([paper("a", "A", part)], ["ICSE"], checks, now).length;
    expect(ask({})).toBe(1);
    expect(ask({}, { "ICSE 2026": { at: now - day / 2 } })).toBe(0);
    expect(ask({ venue: "Elsewhere" })).toBe(0);
    expect(ask({ year: null })).toBe(0);
    const absent = { outcome: "absent", outcomeFrom: "list" } as const;
    const check = (since: number) => ({ "ICSE 2026": { at: now - 2 * day, since } });
    expect(ask(absent, check(now - 3 * day))).toBe(1);
    expect(ask(absent, check(now - 30 * day))).toBe(0);
  });

  it("changes nothing when the list is not out or cannot be reached", async () => {
    keep(paper("a", "Reading Code Together"));
    const fetchAcceptedPapers = vi
      .fn()
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new Error("offline"));
    window.latexdo = {
      listVenues: () => Promise.resolve([{ id: "ICSE", name: "" }]),
      fetchAcceptedPapers,
    } as never;
    expect(await checkOutcomes({ force: true })).toEqual([]);
    expect(await checkOutcomes({ force: true })).toEqual([]);
    expect(getReviewedPapers()[0].outcome).toBe("waiting");
    // The title of a submission is never part of a question.
    expect(fetchAcceptedPapers.mock.calls).toEqual([
      ["ICSE", 2026],
      ["ICSE", 2026],
    ]);
  });
});
