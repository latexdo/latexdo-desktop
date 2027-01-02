// Adds entries to latexdo-results.json: a result linked to its script, or
// another paper's value to compare with. Neither one records a value.

import {
  isRecord,
  linkedResultsFile,
  parseLinkedResults,
  projectFile,
  readIfPresent,
  readLinkedResults,
  syncLinkedResultsTex,
  type LinkedResultsReport,
  type WriteText,
} from "./linkedResults.js";
import { isRunningLinkedResults } from "./linkedResultsRun.js";

type Entries = Record<string, unknown>;

/** Changes the file, or starts it, and refuses to leave an unusable entry. */
async function editResults(
  projectPath: string,
  writeText: WriteText,
  edit: (entries: Entries) => string[],
): Promise<LinkedResultsReport> {
  if (isRunningLinkedResults(projectPath)) {
    throw new Error("Wait until the results have been updated.");
  }
  const target = await projectFile(projectPath, linkedResultsFile);
  const text = await readIfPresent(target);
  const { document, problems } = parseLinkedResults(text ?? '{"results":{}}');
  if (!isRecord(document.results)) throw new Error(problems[0]);
  const names = edit(document.results);
  const next = `${JSON.stringify(document, null, 2)}\n`;
  const parsed = parseLinkedResults(next);
  for (const name of names) {
    if (!parsed.results.some((result) => result.name === name)) {
      throw new Error(
        parsed.problems.find((problem) => problem.includes(`"${name}"`)) ??
          parsed.problems[0] ??
          `"${name}" could not be saved.`,
      );
    }
  }
  if ((await readIfPresent(target)) !== text) {
    throw new Error(`${linkedResultsFile} changed meanwhile. Try again.`);
  }
  await writeText(target, next);
  await syncLinkedResultsTex(projectPath, writeText);
  return await readLinkedResults(projectPath);
}

const ownEntry = (entries: Entries, name: string): unknown =>
  Object.hasOwn(entries, name) ? entries[name] : undefined;

export interface ResultLink {
  name: string;
  /** Needed for a new result. */
  value?: string;
  script?: string;
  data?: string[];
  run?: string;
  baseline?: string;
}

export async function linkResult(
  projectPath: string,
  { name, ...fields }: ResultLink,
  writeText: WriteText,
): Promise<LinkedResultsReport> {
  return await editResults(projectPath, writeText, (entries) => {
    const current = ownEntry(entries, name);
    const next: Entries = isRecord(current)
      ? { ...current }
      : current === undefined
        ? {}
        : { value: current };
    for (const [field, value] of Object.entries(fields)) {
      if (value !== undefined) next[field] = value;
    }
    if (next.value === undefined) {
      throw new Error(`"${name}" is new, so it needs a value.`);
    }
    if (fields.baseline !== undefined && !Object.hasOwn(entries, fields.baseline)) {
      throw new Error(`There is no result "${fields.baseline}" to compare with.`);
    }
    entries[name] = next;
    return [name];
  });
}

export interface BaselineChoice {
  /** The result's name in the other paper. */
  result: string;
  /** Your own result to compare it with. */
  compareWith?: string;
}

function baselineName(fileName: string, result: string): string {
  const paper = fileName
    .replace(/\.pdf$/i, "")
    .normalize("NFKD")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "");
  return `${paper || "baseline"}.${result}`.slice(0, 100);
}

/** Copies values from an inspected PDF, with where they come from. */
export async function addBaselines(
  projectPath: string,
  pdf: { fileName: string; sha256: string; manifest: string },
  choices: readonly BaselineChoice[],
  writeText: WriteText,
): Promise<{ report: LinkedResultsReport; names: string[] }> {
  const theirs = parseLinkedResults(pdf.manifest);
  const { repository } = theirs.document;
  const names: string[] = [];
  const report = await editResults(projectPath, writeText, (entries) => {
    for (const { result, compareWith } of choices) {
      const found = theirs.results.find((candidate) => candidate.name === result);
      if (!found) throw new Error(`The PDF has no result "${result}".`);
      const name = baselineName(pdf.fileName, result);
      const existing = ownEntry(entries, name);
      if (
        existing !== undefined &&
        !(isRecord(existing) && isRecord(existing.source))
      ) {
        throw new Error(`Your paper already has its own result "${name}".`);
      }
      entries[name] = {
        value: found.value,
        source: {
          paper: pdf.fileName,
          result,
          sha256: pdf.sha256,
          ...(typeof repository === "string"
            ? { repository: repository.slice(0, 500) }
            : {}),
          ...(found.recorded?.commit ? { commit: found.recorded.commit } : {}),
        },
      };
      names.push(name);
      if (compareWith === undefined) continue;
      const mine = ownEntry(entries, compareWith);
      if (mine === undefined || compareWith === name) {
        throw new Error(`Your paper has no result "${compareWith}".`);
      }
      entries[compareWith] = {
        ...(isRecord(mine) ? mine : { value: mine }),
        baseline: name,
      };
    }
    return names;
  });
  return { report, names };
}
