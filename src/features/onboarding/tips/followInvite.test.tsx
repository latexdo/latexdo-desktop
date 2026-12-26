import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { markFeatureDiscovery } from "../core/DiscoveryStore";
import { emitProductEvent } from "../core/ProductEvents";
import { loadTipsState, saveTipsState, type TipsState } from "./featureTips";
import { FollowInviteCard } from "./FollowInviteCard";
import {
  followDue,
  followFeatureId,
  followInvite,
  followPacing,
  recordGoodDay,
} from "./followInvite";
import { tipTickMs, useFeatureTips } from "./useFeatureTips";

const day = 24 * 60 * 60 * 1000;
const start = Date.UTC(2026, 10, 1, 12);
const now = start + 30 * day;
const regular = (more: Partial<TipsState> = {}): TipsState => ({
  firstSeenAt: start,
  activeMs: followPacing.minActiveMs,
  lastTipAt: null,
  tips: {},
  goodDays: followPacing.minGoodDays,
  ...more,
});
const unused = () => false;

describe("when to invite someone to follow", () => {
  it("asks a regular user, just after a paper compiled", () => {
    expect(followDue(regular(), now, now - 1000, unused)).toBe(true);
  });

  it.each<[string, Partial<TipsState>, number | null]>([
    ["is new", { firstSeenAt: now - 13 * day }, now],
    ["hardly used it", { activeMs: followPacing.minActiveMs - 1 }, now],
    ["compiled on few days", { goodDays: followPacing.minGoodDays - 1 }, now],
    ["never compiled", { goodDays: undefined }, now],
    ["has a paper that fails", {}, null],
    ["compiled a while ago", {}, now - followPacing.freshMs - 1],
    ["just had another tip", { lastTipAt: now - 2 * day }, now],
  ])("does not ask someone who %s", (_, state, compiledAt) => {
    expect(followDue(regular(state), now, compiledAt, unused)).toBe(false);
  });

  it("asks at most twice, two months apart, and never after a yes or a no", () => {
    const asked = (shownCount: number, ago: number, done?: boolean) =>
      followDue(
        regular({ tips: { follow: { shownCount, lastShownAt: now - ago, done } } }),
        now,
        now,
        unused,
      );
    expect(asked(1, 59 * day)).toBe(false);
    expect(asked(1, 60 * day)).toBe(true);
    expect(asked(2, 900 * day)).toBe(false);
    expect(asked(1, 900 * day, true)).toBe(false);
    expect(followDue(regular(), now, now, (id) => id === followFeatureId)).toBe(false);
  });

  it("counts a day once, however often one compiles", () => {
    let state = recordGoodDay(regular({ goodDays: undefined }), now);
    state = recordGoodDay(state, now + 1000);
    expect(state.goodDays).toBe(1);
    expect(recordGoodDay(state, now + day).goodDays).toBe(2);
  });
});

describe("in the app", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
    vi.setSystemTime(now);
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    // Yesterday was the fourth good day; today's compile makes the fifth.
    saveTipsState(regular({ goodDays: followPacing.minGoodDays - 1 }));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    localStorage.clear();
  });
  const setup = (enabled = true) =>
    renderHook(() =>
      useFeatureTips({ enabled, inUse: {}, onAction: vi.fn(), onTurnOff: vi.fn() }),
    ).result;
  const compile = (type: "compile:succeeded" | "compile:failed") =>
    act(() => emitProductEvent({ type }));
  const tick = () => act(() => vi.advanceTimersByTimeAsync(tipTickMs));

  it("invites after a good compile, in the place of a tip", async () => {
    const result = setup();
    compile("compile:succeeded");
    await tick();
    expect(result.current.tip).toBe(followInvite);
    act(() => result.current.later());
    // Nothing else follows it that day.
    compile("compile:succeeded");
    await tick();
    expect(result.current.tip).toBeNull();
  });

  it("does not while the paper is broken, offline, or once they follow", async () => {
    const result = setup();
    compile("compile:succeeded");
    compile("compile:failed");
    await tick();
    expect(result.current.tip?.id).toBe("ai-choice");

    for (const block of [
      () => vi.spyOn(navigator, "onLine", "get").mockReturnValue(false),
      () => markFeatureDiscovery(followFeatureId, "tried"),
    ]) {
      vi.restoreAllMocks();
      vi.spyOn(document, "hasFocus").mockReturnValue(true);
      act(() => result.current.later());
      saveTipsState(regular());
      block();
      compile("compile:succeeded");
      await tick();
      expect(result.current.tip?.id).toBe("ai-choice");
    }
  });

  it("respects the setting and the quiet modes", async () => {
    const off = setup(false);
    compile("compile:succeeded");
    await tick();
    expect(off.current.tip).toBeNull();
    localStorage.setItem("latexdo.notificationMode", "do-not-disturb");
    const quiet = setup();
    compile("compile:succeeded");
    await tick();
    expect(quiet.current.tip).toBeNull();
  });

  it("is over after “Don’t ask again”, while the tips go on", async () => {
    const result = setup();
    compile("compile:succeeded");
    await tick();
    act(() => result.current.never());
    expect(loadTipsState().tips.follow?.done).toBe(true);
    vi.setSystemTime(now + 100 * day);
    compile("compile:succeeded");
    await tick();
    expect(result.current.tip?.id).toBe("ai-choice");
  });
});

describe("the card", () => {
  it("opens the chosen network and can be put off or declined", () => {
    const props = { onFollow: vi.fn(), onLater: vi.fn(), onNever: vi.fn() };
    render(<FollowInviteCard {...props} />);
    const click = (name: string) =>
      fireEvent.click(screen.getByRole("button", { name }));
    click("Follow on LinkedIn");
    expect(props.onFollow).toHaveBeenLastCalledWith(
      "https://www.linkedin.com/company/135904658/",
    );
    click("Follow on Bluesky");
    expect(props.onFollow).toHaveBeenLastCalledWith(
      "https://bsky.app/profile/latexdo.bsky.social",
    );
    click("Not now");
    click("Don’t ask again");
    expect(props.onLater).toHaveBeenCalledOnce();
    expect(props.onNever).toHaveBeenCalledOnce();
  });

  it("only leads to sites the app may open", async () => {
    const { readFileSync } = await import("node:fs");
    const { associationSocialLinks } =
      await import("../../settings/associationSocialLinks");
    const main = readFileSync("electron/main.ts", "utf8");
    for (const { url } of associationSocialLinks)
      expect(main).toContain(`  "${new URL(url).hostname}",`);
  });
});
