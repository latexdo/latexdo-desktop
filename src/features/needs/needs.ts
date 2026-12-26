/*
 * What someone tells LatexDo they need. The assistant turns a conversation
 * into these few settings and nothing else; each change is said, can be seen
 * in Settings, and can be undone.
 */
import type { ToolSchema } from "../ai/aiTypes";
import { notify } from "../notifications/notifications";
import { foundInterests, activeInterests } from "../wellbeing/interests";
import {
  breakChoices,
  changeWellbeing,
  paperCounts,
  wellbeingSettings,
  type WellbeingSettings,
} from "../wellbeing/wellbeingSettings";
import { learned, learnFrom, leaningWords } from "./learner";
import { titleWords } from "../reviewing/outcomes";

export const needsTools: ToolSchema[] = [
  {
    name: "get_my_needs",
    description:
      "Read what LatexDo shows this person on its own: their research interests, what they do not want, how often, and what it learned from what they open and save. Call it before talking about their news, alerts or notifications.",
    params: {},
    required: [],
  },
  {
    name: "set_my_needs",
    description:
      "Change what LatexDo shows this person on its own. Only pass what they asked for in their own words; leave the rest out. The change is applied at once and they can undo it.",
    params: {
      more: {
        type: "string",
        description:
          "Subjects they want papers about, separated by semicolons; two to four words each, as in a paper's title, e.g. 'code review; program repair'.",
      },
      less: {
        type: "string",
        description: "Subjects they never want, separated by semicolons.",
      },
      papers: {
        type: "string",
        description: "How often they want new papers.",
        enum: ["day", "week", "never"],
      },
      how_many: {
        type: "string",
        description: "The most papers at once.",
        enum: paperCounts.map(String),
      },
      citations: {
        type: "string",
        description: "News of citations of their papers.",
        enum: ["on", "off"],
      },
      review_results: {
        type: "string",
        description: "Results of the papers they reviewed.",
        enum: ["on", "off"],
      },
      break_after_minutes: {
        type: "string",
        description: "Suggest a break after this much work.",
        enum: [...breakChoices.map(String), "never"],
      },
    },
    required: [],
  },
];

export const isNeedsTool = (name: string) =>
  needsTools.some((tool) => tool.name === name);

const list = (value: unknown): string[] =>
  typeof value === "string"
    ? [
        ...new Set(
          value
            .split(/[;\n]/)
            .map((entry) => entry.replace(/\s+/g, " ").trim().slice(0, 80))
            .filter(Boolean),
        ),
      ].slice(0, 12)
    : [];

const has = (entries: readonly string[], entry: string) =>
  entries.some((other) => other.toLowerCase() === entry.toLowerCase());
const drop = (entries: readonly string[], gone: readonly string[]) =>
  entries.filter((entry) => !has(gone, entry));

export function describeNeeds(): string {
  const settings = wellbeingSettings.get();
  const { more, less } = leaningWords(learned.get());
  const line = (name: string, entries: readonly string[]) =>
    `${name}: ${entries.length ? entries.join("; ") : "nothing yet"}`;
  return [
    line("Interests", activeInterests(settings, foundInterests.get())),
    line("Never", settings.avoid),
    `New papers: ${settings.papers ? `at most ${settings.papersCount} a ${settings.papersEvery}` : "never"}`,
    `Citations: ${settings.citations ? "on" : "off"}`,
    `Results of reviewed papers: ${settings.reviews ? "on" : "off"}`,
    `Breaks: ${settings.breaks ? `after ${settings.breakAfter} minutes` : "never"}`,
    line("Learned from what they open: more", more),
    line("Learned from what they dismiss: less", less),
  ].join("\n");
}

/** The words someone would use for it, in the languages most of them write in. */
const spokenOf = {
  citations: /cit|zit|استشهاد|اقتباس|引用/i,
  review_results:
    /review|result|résultat|relect|évalu|revis|ergebnis|gutacht|accept|مراجع|نتائج|审/i,
  break_after_minutes: /break|paus|rest\b|repos|descans|استراح|راحة|休息/i,
};

/** Whether a subject was named; the first letters do, for other forms of it. */
const named = (subject: string, conversation: string) => {
  const said = [...titleWords(conversation)];
  return [...titleWords(subject)].some((word) =>
    word.length < 4
      ? said.includes(word)
      : said.some((other) => other.startsWith(word.slice(0, Math.min(5, word.length)))),
  );
};

const weekly = /week|semaine|hebdo|semana|settimana|woche|أسبوع|每周/i;
const daily = /\bday|daily|\bjour|quotidien|\bd[ií]a|giorno|\btag|täglich|يوم|每天/i;
const justOne =
  /(only|just) (the best|one)|the best (one|paper)\b|\bone paper|un seul|(le|la) meilleur|solo (el|uno)|nur (das|ein)/i;

const paperWord = /paper|article|papier|art[ií]culo|artikel|publi|أبحاث|ورقة|论文/i;
/** "No more papers", in the same breath; "never anything about X" is not that. */
const noPapers =
  /(\bno\b|\bstop\b|\bnever\b|without|\boff\b|don't|do not|\bpas\b|\bplus d|arrête|aucun|\bsans\b|\bkein|\bsin\b|\bning|لا|بدون|不)[^.,;!?]{0,24}(paper|article|papier|art[ií]culo|artikel|publi|أبحاث|ورقة|论文)|papers? off/i;
const neverAbout =
  /(?:never|nothing|not|no more|jamais|rien|pas|nunca|nada)\s+(?:(?:anything|something|papers?|articles?|news|more|rien|plus|de|d'articles?|nada|art[ií]culos?)\s+){0,2}(?:about|on|sur|sobre)\s+(?:the\s+|les?\s+|la\s+)?([^.,;:!?\n]{3,60})/giu;

/**
 * Where the words are plain, they win over what an assistant made of them, and
 * what it forgot of the last message is still done.
 */
function asWorded(args: Record<string, unknown>, conversation: string) {
  const worded = { ...args };
  const last = conversation.split("\n").at(-1) ?? "";
  const often = (text: string) =>
    weekly.test(text) === daily.test(text) ? null : weekly.test(text) ? "week" : "day";
  const isStop = args.papers === "never" && noPapers.test(conversation);
  const said =
    args.papers === undefined
      ? paperWord.test(last) && often(last)
      : !isStop && often(conversation);
  if (said) worded.papers = said;
  const one = args.how_many === undefined ? last : conversation;
  if (
    !isStop &&
    justOne.test(one) &&
    !/\d/.test(one) &&
    (args.how_many !== undefined || paperWord.test(last))
  )
    worded.how_many = "1";
  if (!list(args.less).length) {
    const less = [...last.matchAll(neverAbout)]
      .map((match) => match[1]!.trim())
      .filter((subject) => subject.split(/\s+/).length <= 4);
    if (less.length) {
      worded.less = less.join("; ");
      worded.more = drop(list(args.more), less).join("; ");
    }
  }
  return worded;
}

/**
 * Holds an assistant to what was talked about: a small model likes to fill in
 * every field it is offered. What it added by itself is left out and named.
 */
export function onlyWhatWasSaid(
  args: Record<string, unknown>,
  conversation: string,
  now: Pick<WellbeingSettings, "interests" | "avoid">,
): { args: Record<string, unknown>; held: string[] } {
  const kept = asWorded(args, conversation);
  const held: string[] = [];
  for (const key of ["citations", "review_results", "break_after_minutes"] as const) {
    if (kept[key] === undefined || spokenOf[key].test(conversation)) continue;
    delete kept[key];
    held.push(key);
  }
  if (kept.papers === "never" && !noPapers.test(conversation)) {
    delete kept.papers;
    held.push("papers");
  }
  for (const key of ["more", "less"] as const) {
    const subjects = drop(list(kept[key]), key === "more" ? now.interests : now.avoid);
    if (kept[key] !== undefined) kept[key] = subjects.join("; ");
    const own = subjects.filter((subject) => named(subject, conversation));
    if (own.length === subjects.length) continue;
    kept[key] = own.join("; ");
    held.push(...subjects.filter((subject) => !own.includes(subject)));
  }
  return { args: kept, held };
}

const about = (subject: string) => [
  `i:${subject.toLowerCase()}`,
  ...[...titleWords(subject)].map((word) => `w:${word}`),
];

/** What the arguments of the assistant come to; nothing else gets through. */
export function needsFrom(
  args: Record<string, unknown>,
  settings: WellbeingSettings,
  found: readonly string[],
): {
  change: Partial<WellbeingSettings>;
  said: string[];
  more: string[];
  less: string[];
} {
  const more = list(args.more);
  const less = drop(list(args.less), more);
  const change: Partial<WellbeingSettings> = {};
  const said: string[] = [];
  if (more.length || less.length) {
    change.interests = [...more, ...drop(drop(settings.interests, more), less)].slice(
      0,
      50,
    );
    change.notInterested = [
      ...drop(settings.notInterested, more),
      ...less.filter(
        (entry) => has(found, entry) && !has(settings.notInterested, entry),
      ),
    ].slice(-50);
    change.avoid = [...drop(drop(settings.avoid, more), less), ...less].slice(-50);
    if (more.length) said.push(`more on ${more.join(", ")}`);
    if (less.length) said.push(`nothing on ${less.join(", ")}`);
  }
  if (args.papers === "never") {
    change.papers = false;
    if (settings.papers) said.push("no new papers");
  } else if (args.papers === "day" || args.papers === "week") {
    change.papers = true;
    change.papersEvery = args.papers;
    if (!settings.papers || settings.papersEvery !== args.papers)
      said.push(`papers once a ${args.papers}`);
  }
  const count = Number(args.how_many);
  if (paperCounts.includes(count)) {
    change.papersCount = count;
    if (settings.papersCount !== count)
      said.push(count === 1 ? "only the best paper" : `at most ${count} papers`);
  }
  for (const [key, setting, name] of [
    ["citations", "citations", "citations"],
    ["review_results", "reviews", "review results"],
  ] as const) {
    if (args[key] !== "on" && args[key] !== "off") continue;
    change[setting] = args[key] === "on";
    if (settings[setting] !== change[setting])
      said.push(`${name} ${args[key] as string}`);
  }
  const minutes = Number(args.break_after_minutes);
  if (args.break_after_minutes === "never") {
    change.breaks = false;
    if (settings.breaks) said.push("no breaks");
  } else if (breakChoices.includes(minutes)) {
    change.breaks = true;
    change.breakAfter = minutes;
    if (!settings.breaks || settings.breakAfter !== minutes)
      said.push(`a break after ${minutes} minutes`);
  }
  return { change, said, more, less };
}

/** Applies what was asked; `done` is null when nothing of it could be. */
export function changeNeeds(
  asked: Record<string, unknown>,
  conversation: string,
): { done: string | null; held: string[] } {
  const before = wellbeingSettings.get();
  const { args, held } = onlyWhatWasSaid(asked, conversation, before);
  const learnedBefore = learned.get();
  const { change, said, more, less } = needsFrom(args, before, foundInterests.get());
  if (!said.length) return { done: null, held };
  changeWellbeing(change);
  for (const subject of more) learnFrom(about(subject), true, 2);
  for (const subject of less) learnFrom(about(subject), false, 2);
  notify(`Noted: ${said.join(", ")}.`, {
    severity: "info",
    source: "News",
    popup: true,
    action: {
      label: "Undo",
      run: () => {
        wellbeingSettings.set(before);
        learned.set(learnedBefore);
      },
    },
  });
  return { done: said.join(", "), held };
}
