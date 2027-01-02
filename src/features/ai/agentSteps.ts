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
  /** What a database knows of it, when it is a paper. */
  paper?: PaperFacts;
}

/** Enough for a reference; some papers have thousands. */
export const maxAuthors = 12;

export interface PaperFacts {
  authors: string[];
  moreAuthors?: boolean;
  year?: number;
  venue?: string;
  doi?: string;
  pdf?: string;
  cited?: number;
  preprint?: boolean;
}

/** How much of a paper could be read. */
export type ReadDepth = "full" | "passages" | "abstract" | "nothing";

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
  /** Retracted papers that were found and left out. */
  retracted?: number;
  read?: ReadDepth;
  /** How the search was narrowed, as "from 2020, newest first". */
  limits?: string;
  startedAt: number;
  /** Missing while the step still runs. */
  ms?: number;
  ok?: boolean;
}

export type StepProgress = Partial<
  Pick<
    AgentStep,
    "subject" | "text" | "sources" | "found" | "total" | "retracted" | "read"
  >
>;

const kinds: Record<string, StepKind> = {
  search_research: "search",
  read_paper: "read",
  follow_citations: "follow",
};

const words = (value: unknown, length: number) =>
  typeof value === "string" ? value.trim().slice(0, length) : "";

/** What someone needs, with the words, to do the same search again. */
function limitsOf(name: string, args: Record<string, unknown>): string {
  if (name === "follow_citations")
    return args.direction === "references"
      ? "earlier papers it builds on"
      : "later papers that cite it";
  if (name !== "search_research") return "";
  const from = Math.floor(Number(args.from_year));
  return [
    ["background", "code", "data"].includes(String(args.kind)) ? String(args.kind) : "",
    from >= 1500 && from <= new Date().getFullYear() ? `from ${from}` : "",
    args.sort === "newest" ? "newest first" : "",
  ]
    .filter(Boolean)
    .join(", ");
}

export function stepOf(
  call: { id: string; name: string; args: Record<string, unknown> },
  startedAt: number,
): AgentStep {
  const { args } = call;
  const subject = ["query", "title", "path", "link"]
    .map((key) => words(args[key], 200))
    .find(Boolean);
  const why = words(args.why, 300);
  const limits = limitsOf(call.name, args);
  return {
    id: call.id,
    kind: kinds[call.name] ?? "tool",
    name: call.name,
    ...(subject ? { subject } : {}),
    ...(why ? { why } : {}),
    ...(limits ? { limits } : {}),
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

/** A pause between two steps too short to tell of. */
const isPause = ({ kind, text, ms }: AgentStep) =>
  kind === "think" && !text?.trim() && ms !== undefined && ms < 1000;

/** The model is at it again: it thinks, whether it says what or not. */
export const beginThinking = (steps: AgentStep[], now: number): AgentStep[] =>
  thinkMore(
    steps.filter((step, index) => !index || !isPause(step)),
    "",
    now,
  );

/** Every source of these steps, each once, with the fullest record of it. */
export function sourcesOf(steps: readonly AgentStep[]): FoundSource[] {
  const sources = new Map<string, FoundSource>();
  for (const source of steps.flatMap(({ found = [] }) => found))
    // A search joins several databases; opening one paper asks fewer.
    if (!sources.get(source.url)?.paper) sources.set(source.url, source);
  return [...sources.values()];
}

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
  // Small models name a paper by its whole title and forget the link.
  const named = ({ title, url }: FoundSource) => {
    const linked = at(url);
    return linked >= 0 || title.length < 20
      ? linked
      : answer.toLowerCase().indexOf(title.toLowerCase());
  };
  const cited = sourcesOf(steps)
    .map((source) => ({ source, from: named(source) }))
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

function keptFacts(value: unknown): PaperFacts | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const facts = value as Record<string, unknown>;
  const pdf = words(facts.pdf, 300);
  return {
    authors: (Array.isArray(facts.authors) ? facts.authors : [])
      .map((name) => words(name, 80))
      .filter(Boolean)
      .slice(0, maxAuthors),
    ...(facts.moreAuthors === true ? { moreAuthors: true } : {}),
    year: amount(facts.year),
    venue: words(facts.venue, 200) || undefined,
    doi: words(facts.doi, 200) || undefined,
    pdf: /^https:\/\//.test(pdf) ? pdf : undefined,
    cited: amount(facts.cited),
    ...(facts.preprint === true ? { preprint: true } : {}),
  };
}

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
        .map((source) => {
          const paper = keptFacts(source.paper);
          return {
            title: words(source.title, 200),
            url: words(source.url, 300),
            about: words(source.about, 160),
            ...(paper ? { paper } : {}),
          };
        })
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
          retracted: amount(step.retracted) || undefined,
          read: (["full", "passages", "abstract", "nothing"] as const).find(
            (depth) => depth === step.read,
          ),
          limits: words(step.limits, 80) || undefined,
          startedAt: amount(step.startedAt) ?? 0,
          ms: amount(step.ms) ?? 0,
          ok: step.ok !== false,
        },
      ];
    });
}

/** "3 searches · 4 papers read", while it goes on. */
export function doneSoFar(steps: readonly AgentStep[]): string {
  const count = (...kinds: StepKind[]) =>
    steps.filter(({ kind, ms }) => ms !== undefined && kinds.includes(kind)).length;
  const searches = count("search", "follow");
  const read = count("read");
  return [
    searches ? `${searches} ${searches === 1 ? "search" : "searches"}` : "",
    read ? `${read} ${read === 1 ? "paper" : "papers"} read` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}
