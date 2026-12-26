// What a project's checks are, which ones the author wants, and how each went.
// Kept per project on this computer; the panel and the AI assistant share it.
import { useSyncExternalStore } from "react";

export interface CheckFinding {
  message: string;
  detail?: string;
  suggestion?: string;
  file?: string;
  line?: number;
  /** Where it was seen in the PDF. */
  page?: number;
  severity?: "error" | "warning";
  /** What stays the same when the paper around it changes. */
  key?: string;
}

export interface CheckOutcome {
  /** "broken" is a check that could not run: never shown as passed. */
  state: "passed" | "problems" | "broken";
  findings: CheckFinding[];
  /** Why it is broken. */
  reason?: string;
  at: number;
  /** Which text was checked, to notice later that the paper has changed. */
  paper: string;
}

/** What the author asks for. */
export interface CheckDraft {
  /** The rule in words. The assistant follows it, unless there are `words`. */
  instruction: string;
  /** Words to find, without the assistant. */
  words?: string[];
  /** What to write in their place. */
  instead?: string;
  /** "Abstract" or the title of a section; the whole paper when missing. */
  where?: string;
  /** Kept for every project on this computer. */
  everywhere?: boolean;
}

export interface CustomCheck extends CheckDraft {
  id: string;
  title: string;
}

export interface ProjectChecks {
  /** Built-in and own checks the author switched off. */
  off: string[];
  custom: CustomCheck[];
  outcomes: Record<string, CheckOutcome>;
  /** Single problems the author does not want to see again. */
  dismissed: DismissedFinding[];
}

export interface DismissedFinding {
  check: string;
  key: string;
  finding: CheckFinding;
}

export const maxCustomChecks = 30;
const maxDismissed = 500;
const empty: ProjectChecks = { off: [], custom: [], outcomes: {}, dismissed: [] };
const cache = new Map<string, ProjectChecks>();
const listeners = new Set<() => void>();
const keyFor = (projectId: string) => `latexdo.checks.v1.${projectId}`;
const everywhereKey = "latexdo.checks.everywhere.v1";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const text = (value: unknown) =>
  typeof value === "string" && value ? value : undefined;

function parseCustom(value: unknown): CustomCheck[] {
  return (Array.isArray(value) ? value : [])
    .flatMap((item): CustomCheck[] => {
      if (!isRecord(item)) return [];
      const [id, title, instruction] = [item.id, item.title, item.instruction].map(
        text,
      );
      if (!id || !title || !instruction) return [];
      const words = Array.isArray(item.words)
        ? item.words.filter((word): word is string => Boolean(text(word)))
        : [];
      const [instead, where] = [text(item.instead), text(item.where)];
      return [
        {
          id,
          title,
          instruction,
          ...(words.length ? { words } : {}),
          ...(instead ? { instead } : {}),
          ...(where ? { where } : {}),
          ...(item.everywhere === true ? { everywhere: true } : {}),
        },
      ];
    })
    .slice(0, maxCustomChecks);
}

/** Stored text can be old or edited by hand: anything unexpected is left out. */
export function parseChecks(raw: string | null): ProjectChecks {
  let value: unknown;
  try {
    value = JSON.parse(raw ?? "null");
  } catch {
    return empty;
  }
  if (!isRecord(value)) return empty;
  const outcomes: Record<string, CheckOutcome> = {};
  for (const [id, item] of Object.entries(
    isRecord(value.outcomes) ? value.outcomes : {},
  )) {
    if (
      isRecord(item) &&
      ["passed", "problems", "broken"].includes(String(item.state)) &&
      Array.isArray(item.findings) &&
      item.findings.every(
        (entry) => isRecord(entry) && typeof entry.message === "string",
      )
    )
      outcomes[id] = {
        state: item.state as CheckOutcome["state"],
        findings: item.findings as CheckFinding[],
        reason: typeof item.reason === "string" ? item.reason : undefined,
        at: Number(item.at) || 0,
        paper: String(item.paper ?? ""),
      };
  }
  return {
    off: Array.isArray(value.off)
      ? value.off.filter((id): id is string => typeof id === "string")
      : [],
    custom: parseCustom(value.custom),
    outcomes,
    dismissed: (Array.isArray(value.dismissed) ? value.dismissed : []).filter(
      (item): item is DismissedFinding =>
        isRecord(item) &&
        typeof item.check === "string" &&
        typeof item.key === "string" &&
        isRecord(item.finding) &&
        typeof item.finding.message === "string",
    ),
  };
}

function readEverywhere(): CustomCheck[] {
  try {
    return parseCustom(JSON.parse(window.localStorage.getItem(everywhereKey) ?? "[]"));
  } catch {
    return [];
  }
}

export function readChecks(projectId: string): ProjectChecks {
  let checks = cache.get(projectId);
  if (!checks) {
    let raw: string | null = null;
    try {
      raw = window.localStorage.getItem(keyFor(projectId));
    } catch {
      // Storage is off: the checks last for this session.
    }
    checks = parseChecks(raw);
    const shared = readEverywhere();
    if (shared.length) checks = { ...checks, custom: [...shared, ...checks.custom] };
    cache.set(projectId, checks);
  }
  return checks;
}

export function changeChecks(
  projectId: string,
  change: (checks: ProjectChecks) => ProjectChecks,
): void {
  const before = readChecks(projectId);
  const next = change(before);
  cache.set(projectId, next);
  const shared = ({ custom }: ProjectChecks) =>
    JSON.stringify(custom.filter(({ everywhere }) => everywhere));
  try {
    window.localStorage.setItem(
      keyFor(projectId),
      JSON.stringify({
        ...next,
        custom: next.custom.filter(({ everywhere }) => !everywhere),
      }),
    );
    if (shared(before) !== shared(next)) {
      window.localStorage.setItem(everywhereKey, shared(next));
      // The other projects read them again.
      for (const id of [...cache.keys()]) if (id !== projectId) cache.delete(id);
    }
  } catch {
    // Storage is full or off.
  }
  for (const listener of listeners) listener();
}

/** A rule on one line, as long as it may be. */
export const ruleOf = (wish: string) => wish.replace(/\s+/g, " ").trim().slice(0, 600);

const titleOf = (rule: string) =>
  rule.length > 60 ? `${rule.slice(0, 57).trimEnd()}…` : rule;

/** Two checks that would find the same things. */
const sameRule = (a: CheckDraft, b: CheckDraft) =>
  a.instruction.toLowerCase() === b.instruction.toLowerCase() &&
  Boolean(a.words) === Boolean(b.words) &&
  (a.where ?? "") === (b.where ?? "");

/** Adds an own check; an equal one is not added twice. Null when it is refused. */
export function addCustomCheck(
  projectId: string,
  wish: string | CheckDraft,
): CustomCheck | null {
  const draft = typeof wish === "string" ? { instruction: wish } : wish;
  const instruction = ruleOf(draft.instruction);
  if (!instruction) return null;
  const checks = readChecks(projectId);
  const known = checks.custom.find((check) =>
    sameRule(check, { ...draft, instruction }),
  );
  if (known) return known;
  if (checks.custom.length >= maxCustomChecks) return null;
  const check: CustomCheck = {
    ...draft,
    id: `own-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    title: titleOf(instruction),
    instruction,
  };
  changeChecks(projectId, (current) => ({
    ...current,
    custom: [...current.custom, check],
  }));
  return check;
}

/** Changes an own check. What the old rule found says nothing about a new one. */
export function updateCustomCheck(
  projectId: string,
  id: string,
  draft: CheckDraft,
): void {
  const instruction = ruleOf(draft.instruction);
  changeChecks(projectId, (checks) => {
    const old = checks.custom.find((check) => check.id === id);
    if (!old || !instruction) return checks;
    const next = { ...draft, id, title: titleOf(instruction), instruction };
    const custom = checks.custom.map((check) => (check.id === id ? next : check));
    if (sameRule(old, next)) return { ...checks, custom };
    const { [id]: _gone, ...outcomes } = checks.outcomes;
    return {
      ...checks,
      custom,
      outcomes,
      dismissed: checks.dismissed.filter((item) => item.check !== id),
    };
  });
}

export function removeCustomCheck(projectId: string, id: string): void {
  changeChecks(projectId, (checks) => {
    const { [id]: _gone, ...outcomes } = checks.outcomes;
    return {
      off: checks.off.filter((item) => item !== id),
      custom: checks.custom.filter((item) => item.id !== id),
      outcomes,
      dismissed: checks.dismissed.filter((item) => item.check !== id),
    };
  });
}

export function dismissFinding(projectId: string, item: DismissedFinding): void {
  restoreFinding(projectId, item);
  changeChecks(projectId, (checks) => ({
    ...checks,
    dismissed: [...checks.dismissed, item].slice(-maxDismissed),
  }));
}

export function restoreFinding(
  projectId: string,
  { check, key }: Pick<DismissedFinding, "check" | "key">,
): void {
  changeChecks(projectId, (checks) => ({
    ...checks,
    dismissed: checks.dismissed.filter(
      (item) => item.check !== check || item.key !== key,
    ),
  }));
}

/** For tests: forget what was read from storage. */
export function forgetChecks(): void {
  cache.clear();
}

export function useProjectChecks(projectId: string): ProjectChecks {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    () => readChecks(projectId),
  );
}

/** A short mark of a text: the same text always gives the same one. */
export function paperMark(text: string): string {
  let hash = 5381;
  for (let index = 0; index < text.length; index += 1)
    hash = ((hash * 33) ^ text.charCodeAt(index)) >>> 0;
  return `${text.length.toString(36)}-${hash.toString(36)}`;
}
