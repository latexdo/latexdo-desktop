/*
 * One invitation to follow the LatexDo Association, for people who already get
 * something out of LatexDo. It comes right after a paper compiled, only after
 * weeks of real use, takes the place of a feature tip (never one more popup),
 * and is over once followed, declined for good, or put off twice.
 * Everything it knows stays on this computer.
 */
import { Heart } from "lucide-react";
import { featureUsed, type FeatureTip, type TipsState } from "./featureTips";

export const followFeatureId = "community.follow";

export const followInvite: FeatureTip = {
  id: "follow",
  featureId: followFeatureId,
  icon: Heart,
  title: "Your papers are coming along nicely",
  body: "LatexDo is free and made by a nonprofit. Following us helps other researchers find it, and you hear first about new features.",
};

export const followPacing = Object.freeze({
  /** Two weeks after LatexDo was first opened… */
  minAgeMs: 14 * 24 * 60 * 60 * 1000,
  /** …with three hours spent in it… */
  minActiveMs: 3 * 60 * 60 * 1000,
  /** …and papers compiled on this many different days. */
  minGoodDays: 5,
  /** The last compile worked, and that was a moment ago. */
  freshMs: 3 * 60 * 1000,
  /** Days since any other tip. */
  gapMs: 3 * 24 * 60 * 60 * 1000,
  /** "Not now" means not for two months, and then only once more. */
  retryMs: 60 * 24 * 60 * 60 * 1000,
  maxShows: 2,
});

/** Counts a day on which a paper compiled, once. */
export function recordGoodDay(state: TipsState, now: number): TipsState {
  const day = new Date(now).toDateString();
  if (state.lastGoodDay === day) return state;
  return { ...state, goodDays: (state.goodDays ?? 0) + 1, lastGoodDay: day };
}

/** `compiledAt` is when the last compile worked; null when the last one failed. */
export function followDue(
  state: TipsState,
  now: number,
  compiledAt: number | null,
  used: (featureId: string) => boolean = featureUsed,
): boolean {
  const record = state.tips[followInvite.id];
  if (record?.done || used(followFeatureId)) return false;
  if (record && record.shownCount >= followPacing.maxShows) return false;
  if (record && now - record.lastShownAt < followPacing.retryMs) return false;
  return (
    compiledAt !== null &&
    now - compiledAt <= followPacing.freshMs &&
    now - state.firstSeenAt >= followPacing.minAgeMs &&
    state.activeMs >= followPacing.minActiveMs &&
    (state.goodDays ?? 0) >= followPacing.minGoodDays &&
    (state.lastTipAt === null || now - state.lastTipAt >= followPacing.gapMs)
  );
}
