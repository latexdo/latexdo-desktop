import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NotificationCenter } from "../../components/NotificationCenter";
import { defaultAiConfig } from "../ai/aiConfig";
import { conversationOf } from "../ai/useAiAgent";
import {
  availableAgentToolSchemas,
  executeTool,
  type AgentContext,
} from "../ai/aiTools";
import {
  clearNotifications,
  getNotifications,
  notify,
  saveNotificationMode,
} from "../notifications/notifications";
import { foundInterests } from "../wellbeing/interests";
import { addNews, byNeed, markPaper, news, passedOver } from "../wellbeing/news";
import { choosePapers, type NewPaper } from "../wellbeing/paperAlerts";
import { wellbeingSettings } from "../wellbeing/wellbeingSettings";
import { paperClues } from "./clues";
import { LearnedRow } from "./LearnedRow";
import { guesses, howRight, learned, learnFrom, leaning } from "./learner";
import { lastPopups } from "./quiet";
import { changeNeeds, describeNeeds } from "./needs";

const paper = (id: string, title: string, because = "code review"): NewPaper => ({
  id,
  title,
  authors: ["A", "B"],
  venue: "arXiv",
  date: "2026-12-20",
  url: `https://doi.org/${id}`,
  doi: id,
  because,
});

beforeEach(() => {
  localStorage.clear();
  for (const store of [
    learned,
    guesses,
    lastPopups,
    news,
    wellbeingSettings,
    foundInterests,
  ])
    store.forget();
  clearNotifications();
  saveNotificationMode("reviewing");
});

describe("telling the assistant what is needed", () => {
  it("changes only what was said, and can be undone", () => {
    foundInterests.set(["code review", "smart contracts"]);
    const before = wellbeingSettings.get();
    expect(
      changeNeeds(
        {
          more: "program repair; code review",
          less: "smart contracts",
          papers: "week",
          how_many: "1",
          break_after_minutes: "17",
          anything: "else",
        },
        "Program repair and code review, no smart contracts. One paper a week, no break.",
      ).done,
    ).toBe(
      "more on program repair, code review, nothing on smart contracts, papers once a week, only the best paper",
    );
    expect(wellbeingSettings.get()).toEqual({
      ...before,
      interests: ["program repair", "code review"],
      notInterested: ["smart contracts"],
      avoid: ["smart contracts"],
      papersEvery: "week",
      papersCount: 1,
    });
    expect(describeNeeds()).toContain("Interests: program repair; code review");
    expect(describeNeeds()).toContain("Never: smart contracts");
    const [said] = getNotifications();
    expect(said!.message).toMatch(/^Noted: more on program repair/);
    said!.action!.run();
    expect(wellbeingSettings.get()).toEqual(before);
    expect(learned.get().examples).toEqual([]);
  });

  it("does nothing with an empty or odd request", () => {
    for (const args of [{}, { papers: "hourly" }, { more: 3 }, { how_many: "99" }])
      expect(changeNeeds(args, "papers").done).toBeNull();
    expect(getNotifications()).toEqual([]);
  });

  it("lets plain words win, and announces only what changed", () => {
    const asked = { papers: "day", how_many: "3", citations: "on" };
    expect(changeNeeds(asked, "Only the best paper, once a week").done).toBe(
      "papers once a week, only the best paper",
    );
    expect(changeNeeds(asked, "3 papers every day, not once a week").done).toBe(
      "papers once a day, at most 3 papers",
    );
    expect(changeNeeds(asked, "3 papers a day and citations").done).toBeNull();
  });

  it.each<[string, string, Record<string, unknown>, string | null]>([
    [
      "takes no 'never' for the end of all papers",
      "Only the best paper, once a week. And never anything about energy use.",
      { papers: "never" },
      "nothing on energy use, papers once a week, only the best paper",
    ],
    [
      "stops the papers when told to",
      "No more papers please",
      { papers: "never" },
      "no new papers",
    ],
    [
      "stops them in French",
      "je ne veux plus d'articles",
      { papers: "never" },
      "no new papers",
    ],
    [
      "asks when it is not clear",
      "never bother me on Sunday",
      { papers: "never" },
      null,
    ],
    [
      "understands French",
      "Un seul article par semaine, jamais rien sur la blockchain",
      { papers: "day", how_many: "5" },
      "nothing on blockchain, papers once a week, only the best paper",
    ],
    [
      "does not read a wish as a refusal",
      "More about program repair",
      { more: "program repair" },
      "more on program repair",
    ],
  ])("%s", (_, words, args, done) => {
    expect(changeNeeds(args, words).done).toBe(done);
  });

  it("holds the assistant to what was said", () => {
    const { done, held } = changeNeeds(
      {
        papers: "week",
        how_many: "1",
        citations: "off",
        review_results: "off",
        break_after_minutes: "never",
        more: "quantum computing",
        less: "energy use",
      },
      "Only the best paper, once a week. And never anything about energy.",
    );
    expect(done).toBe("nothing on energy use, papers once a week, only the best paper");
    expect(held).toEqual(["citations", "break_after_minutes", "quantum computing"]);
    expect(wellbeingSettings.get()).toMatchObject({
      citations: true,
      breaks: true,
    });
    // In French as well, and as the answer to a question.
    expect(changeNeeds({ break_after_minutes: "never" }, "pas de pause").done).toBe(
      "no breaks",
    );
    const message = (role: "user" | "assistant", text: string) => ({
      id: text,
      role,
      text,
      activity: [],
    });
    expect(
      conversationOf([
        message("assistant", "Done: no breaks. Shall I stop news of citations?"),
        message("user", "yes"),
        message("assistant", "And I also turn off breaks"),
      ]),
    ).toBe("Shall I stop news of citations?\nyes");
  });

  it("is a tool of the assistant without a project, when the profile may be used", async () => {
    const names = (researcherProfile: boolean) =>
      availableAgentToolSchemas({
        hasNeeds: true,
        hasProject: false,
        hasActiveDocument: false,
        hasSelection: false,
        access: { ...defaultAiConfig.access, researcherProfile },
      }).map(({ name }) => name);
    expect(names(true)).toEqual(["get_my_needs", "set_my_needs"]);
    expect(names(false)).toEqual([]);
    const ctx = {
      needs: { describe: describeNeeds, change: changeNeeds },
      conversation: () => "No papers please",
    } as unknown as AgentContext;
    expect(
      await executeTool("set_my_needs", { papers: "never" }, ctx, {
        autoApprove: false,
      }),
    ).toMatchObject({
      ok: true,
    });
    expect(wellbeingSettings.get().papers).toBe(false);
    expect(
      await executeTool("set_my_needs", {}, ctx, { autoApprove: false }),
    ).toMatchObject({ ok: false });
  });
});

describe("papers", () => {
  const found = (id: string, title: string, abstract: string) => ({
    ...paper(id, title),
    abstract,
    known: true,
  });
  const taste = {
    interests: ["code review", "smart contracts"],
    titles: ["Code review in practice"],
    known: new Set<string>(),
  };
  const all = [
    found(
      "1",
      "Smart contracts at scale",
      "smart contracts smart contracts smart contracts",
    ),
    found("2", "Code review with agents", "code review code review code review"),
  ];
  const chosen = (extra: object) =>
    choosePapers(all, { ...taste, ...extra }, 3).map(({ id }) => id);

  it("never shows what is to be avoided", () => {
    expect(chosen({}).sort()).toEqual(["1", "2"]);
    expect(chosen({ avoid: ["smart contract"] })).toEqual(["2"]);
  });

  it("holds back what was sent away again and again", () => {
    for (let n = 0; n < 12; n += 1) {
      learnFrom(
        paperClues(paper("x", "Smart contracts again", "smart contracts")),
        false,
        2,
      );
      learnFrom(paperClues(paper("y", "Code review again")), true);
    }
    expect(chosen({ leaning: (one: NewPaper) => leaning(paperClues(one)) })).toEqual([
      "2",
    ]);
  });

  it("learns from what is opened, sent away and passed over", () => {
    const papers = [
      paper("1", "One study"),
      paper("2", "Two studies"),
      paper("3", "Three"),
    ];
    addNews({ kind: "papers", title: "3 new papers for you", at: 1, papers });
    markPaper(papers[0]!, "opened");
    markPaper(papers[1]!, "not-for-me");
    expect(news.get()[0]!.papers!.map(({ id, used }) => [id, used])).toEqual([
      ["1", true],
      ["3", undefined],
    ]);
    passedOver();
    expect(learned.get().examples).toHaveLength(2);
    news.set((items) => items.map((item) => ({ ...item, read: true })));
    passedOver();
    expect(learned.get().examples.map(({ liked, weight }) => [liked, weight])).toEqual([
      [true, 1],
      [false, 2],
      [false, 0.25],
    ]);
  });

  it("checks its guess once per paper, before it learns", () => {
    const one = paper("1", "One study");
    addNews({ kind: "papers", title: "A new paper for you", at: 1, papers: [one] });
    markPaper(one, "opened");
    markPaper(news.get()[0]!.papers![0]!, "saved");
    expect(guesses.get()).toEqual([{ foreseen: true, liked: true }]);
    for (let n = 0; n < 19; n += 1) markPaper(paper(`${n}`, "Bad study"), "not-for-me");
    const result = howRight(guesses.get())!;
    expect(result).toMatchObject({ of: 20, without: 1 });
    expect(result.right).toBeGreaterThan(10);
  });

  it("puts what is waited for longest first", () => {
    const item = (kind: "papers" | "citations", at: number) => ({
      id: kind,
      kind,
      title: kind,
      at,
      read: false,
    });
    const items = [item("papers", 3), item("citations", 2)];
    expect(byNeed(items).map(({ kind }) => kind)).toEqual(["citations", "papers"]);
  });
});

describe("messages", () => {
  afterEach(() => void vi.restoreAllMocks());
  const say = (message: string, source: string, severity: "warning" | "error") =>
    act(() => void notify(message, { source, severity }));
  const bin = (message: string) =>
    screen.queryByLabelText(`Delete notification: ${message}`);

  it("stops the pop-ups someone keeps sending away, but never an error", () => {
    render(<NotificationCenter />);
    let shown = 0;
    for (let n = 0; n < 8; n += 1) {
      say(`Warning ${n}`, "Git", "warning");
      const button = bin(`Warning ${n}`);
      if (!button) break;
      shown += 1;
      fireEvent.click(button);
    }
    // Not after one: that can be a slip.
    expect(shown).toBeGreaterThanOrEqual(3);
    expect(shown).toBeLessThan(8);
    say("Broken", "Git", "error");
    expect(bin("Broken")).toBeVisible();
    say("Other", "Library", "warning");
    expect(bin("Other")).toBeVisible();
    // What went quiet can be seen, and taken back.
    render(<LearnedRow />);
    fireEvent.click(screen.getByLabelText("Forget Git"));
    say("Again", "Git", "warning");
    expect(bin("Again")).toBeVisible();
  });
  it("gives what went quiet another chance after a week", () => {
    const week = 7 * 24 * 60 * 60 * 1000;
    let now = Date.now();
    vi.spyOn(Date, "now").mockImplementation(() => now);
    render(<NotificationCenter />);
    for (let n = 0; n < 8; n += 1) {
      say(`Warning ${n}`, "Git", "warning");
      const button = bin(`Warning ${n}`);
      if (button) fireEvent.click(button);
    }
    say("Too soon", "Git", "warning");
    expect(bin("Too soon")).toBeNull();
    now += week;
    say("A try", "Git", "warning");
    fireEvent.click(bin("A try")!);
    say("Quiet again", "Git", "warning");
    expect(bin("Quiet again")).toBeNull();
    now += week;
    say("Wanted", "Git", "warning");
    fireEvent.click(screen.getByText("Wanted"));
    fireEvent.click(screen.getByLabelText("Close notifications"));
    say("Back", "Git", "warning");
    expect(bin("Back")).toBeVisible();
  });
});
