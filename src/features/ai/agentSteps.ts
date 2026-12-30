/*
 * What the assistant did for an answer, step by step: what it thought, where it
 * searched and why, what each place answered, and what it read.
 */

export interface SourceAnswer {
  name: string;
  state: "asking" | "answered" | "failed";
  /** How many results it gave. */
  count?: number;
  ms?: number;
}

export interface FoundSource {
  title: string;
  url: string;
  /** Who, when and where, in one line. */
  about: string;
}

export type StepKind = "think" | "search" | "read" | "follow" | "tool";

export interface AgentStep {
  id: string;
  kind: StepKind;
  /** The tool that ran. */
  name?: string;
  /** The words searched for, or the paper that was read. */
  subject?: string;
  /** Why, in the assistant's own words. */
  why?: string;
  text?: string;
  sources?: SourceAnswer[];
  found?: FoundSource[];
  /** How many were found in all. */
  total?: number;
  startedAt: number;
  /** Missing while the step still runs. */
  ms?: number;
  ok?: boolean;
}

export type StepProgress = Partial<
  Pick<AgentStep, "subject" | "text" | "sources" | "found" | "total">
>;

const kinds: Record<string, StepKind> = {
  search_research: "search",
  read_paper: "read",
  follow_citations: "follow",
};

const words = (value: unknown, length: number) =>
  typeof value === "string" ? value.trim().slice(0, length) : "";

export function stepOf(
  call: { id: string; name: string; args: Record<string, unknown> },
  startedAt: number,
): AgentStep {
  const { args } = call;
  const subject = ["query", "title", "path", "link"]
    .map((key) => words(args[key], 200))
    .find(Boolean);
  const why = words(args.why, 300);
  return {
    id: call.id,
    kind: kinds[call.name] ?? "tool",
    name: call.name,
    ...(subject ? { subject } : {}),
    ...(why ? { why } : {}),
    startedAt,
  };
}

/** Adds to the thought in progress, or begins one. */
export function thinkMore(steps: AgentStep[], text: string, now: number): AgentStep[] {
  const last = steps.at(-1);
  if (last?.kind === "think" && last.ms === undefined)
    return text
      ? [...steps.slice(0, -1), { ...last, text: (last.text ?? "") + text }]
      : steps;
  return [
    ...steps,
    { id: `think-${steps.length}-${now}`, kind: "think", text, startedAt: now },
  ];
}

/** Whatever still runs has ended: a thought, or everything after a stop. */
export const endSteps = (
  steps: AgentStep[],
  now: number,
  only?: StepKind,
): AgentStep[] =>
  steps.some((step) => step.ms === undefined && (!only || step.kind === only))
    ? steps.map((step) =>
        step.ms !== undefined || (only && step.kind !== only)
          ? step
          : { ...step, ms: Math.max(0, now - step.startedAt) },
      )
    : steps;

/** Every source of these steps, each once. */
export const sourcesOf = (steps: readonly AgentStep[]): FoundSource[] => [
  ...new Map(
    steps.flatMap(({ found = [] }) => found.map((source) => [source.url, source])),
  ).values(),
];

export interface CitedSource extends FoundSource {
  number: number;
}

/** The found sources an answer links to, numbered as they are in it. */
export function citedIn(answer: string, steps: readonly AgentStep[]): CitedSource[] {
  const at = (url: string) => {
    const from = answer.indexOf(url);
    // "…/1" is not cited by a link to "…/12".
    return from >= 0 && !/[\w/]/.test(answer[from + url.length] ?? "") ? from : -1;
  };
  const cited = sourcesOf(steps)
    .map((source) => ({ source, from: at(source.url) }))
    .filter(({ from }) => from >= 0)
    .sort((a, b) => a.from - b.from);
  const used = new Set<number>();
  return cited.map(({ source, from }, index) => {
    const written = Number(/\[(\d{1,3})\]\(<?$/.exec(answer.slice(0, from))?.[1]);
    const number = written && !used.has(written) ? written : index + 1;
    used.add(number);
    return { ...source, number };
  });
}

const list = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value)
    ? value.filter((item) => typeof item === "object" && item !== null)
    : [];
const amount = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;

/** Steps as they are kept: short, finished, and only what is known. */
export function keptSteps(value: unknown): AgentStep[] {
  return list(value)
    .slice(0, 60)
    .flatMap((step): AgentStep[] => {
      const kind = step.kind as StepKind;
      if (
        typeof step.id !== "string" ||
        !["think", "search", "read", "follow", "tool"].includes(kind)
      )
        return [];
      const text = words(step.text, 900);
      const sources = list(step.sources)
        .slice(0, 12)
        .map((source) => ({
          name: words(source.name, 60),
          state:
            source.state === "answered" ? ("answered" as const) : ("failed" as const),
          count: amount(source.count),
          ms: amount(source.ms),
        }));
      const found = list(step.found)
        .slice(0, 15)
        .map((source) => ({
          title: words(source.title, 200),
          url: words(source.url, 300),
          about: words(source.about, 160),
        }))
        .filter(({ url }) => /^https:\/\//.test(url));
      return [
        {
          id: step.id,
          kind,
          name: words(step.name, 80) || undefined,
          subject: words(step.subject, 200) || undefined,
          why: words(step.why, 300) || undefined,
          ...(text ? { text } : {}),
          ...(sources.length ? { sources } : {}),
          ...(found.length ? { found } : {}),
          total: amount(step.total),
          startedAt: amount(step.startedAt) ?? 0,
          ms: amount(step.ms) ?? 0,
          ok: step.ok !== false,
        },
      ];
    });
}
