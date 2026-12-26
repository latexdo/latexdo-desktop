import { saved } from "./saved";

export interface WellbeingSettings {
  greeting: boolean;
  breaks: boolean;
  /** Minutes of work without a pause. */
  breakAfter: number;
  eveningDark: boolean;
  /** Hours of the day: 19.5 is half past seven. */
  eveningFrom: number;
  morningFrom: number;
  papers: boolean;
  papersEvery: "day" | "week";
  /** At most this many at once. */
  papersCount: number;
  /** Added by hand. */
  interests: string[];
  /** Found by LatexDo, but not wanted. */
  notInterested: string[];
  /** Subjects that must not come up at all. */
  avoid: string[];
  citations: boolean;
  reviews: boolean;
}

export const breakChoices = [60, 90, 120, 180, 240, 360];
export const paperCounts = [1, 3, 5];

const defaults: WellbeingSettings = {
  greeting: true,
  breaks: true,
  breakAfter: 120,
  eveningDark: true,
  eveningFrom: 19,
  morningFrom: 7,
  papers: true,
  papersEvery: "day",
  papersCount: 3,
  interests: [],
  notInterested: [],
  avoid: [],
  citations: true,
  reviews: true,
};

const words = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string").slice(0, 50)
    : [];

export function readWellbeing(stored: unknown): WellbeingSettings {
  const from = (stored && typeof stored === "object" ? stored : {}) as Partial<
    Record<keyof WellbeingSettings, unknown>
  >;
  const flag = (key: keyof WellbeingSettings) =>
    typeof from[key] === "boolean"
      ? (from[key] as boolean)
      : (defaults[key] as boolean);
  const hour = (key: "eveningFrom" | "morningFrom") => {
    const value = from[key];
    return typeof value === "number" && value >= 0 && value < 24
      ? Math.round(value * 60) / 60
      : defaults[key];
  };
  const evening = {
    eveningFrom: hour("eveningFrom"),
    morningFrom: hour("morningFrom"),
  };
  // An evening that ends as it starts is none.
  const sane = evening.eveningFrom !== evening.morningFrom;
  const choice = (key: "breakAfter" | "papersCount", choices: number[]) =>
    choices.includes(from[key] as number) ? (from[key] as number) : defaults[key];
  return {
    greeting: flag("greeting"),
    breaks: flag("breaks"),
    breakAfter: choice("breakAfter", breakChoices),
    eveningDark: flag("eveningDark"),
    eveningFrom: sane ? evening.eveningFrom : defaults.eveningFrom,
    morningFrom: sane ? evening.morningFrom : defaults.morningFrom,
    papers: flag("papers"),
    papersEvery: from.papersEvery === "week" ? "week" : "day",
    papersCount: choice("papersCount", paperCounts),
    interests: words(from.interests),
    notInterested: words(from.notInterested),
    avoid: words(from.avoid),
    citations: flag("citations"),
    reviews: flag("reviews"),
  };
}

export const wellbeingSettings = saved("latexdo.wellbeing.v1", readWellbeing);

export const changeWellbeing = (part: Partial<WellbeingSettings>) =>
  wellbeingSettings.set((current) => ({ ...current, ...part }));
