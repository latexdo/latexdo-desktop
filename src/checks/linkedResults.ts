import type { LinkedResult, LinkedResultsReport } from "../../electron/linkedResults";
import type { Diagnostic } from "../types";

const usePattern = /\\result(date|diff)?\s*\{([^{}#]*)\}/g;
const inputPattern =
  /\\(?:input|include)\s*\{\s*(?:\.\/)?latexdo-results(?:\.tex)?\s*\}/;

const recordHint =
  "Choose Tools > Update Linked Results to run the script again, or Record Linked Results if the value is already right.";

export function describeLinkedResult(result: LinkedResult): string {
  const files = result.affectedInputs.join(", ");
  switch (result.status) {
    case "current":
      return "Up to date";
    case "outdated":
      return `Outdated: ${files} changed since it was recorded`;
    case "changed":
      return `Value changed from ${result.recorded?.value ?? "?"} since it was recorded`;
    case "unrecorded":
      return "Not recorded yet";
    case "missing-input":
      return `Cannot read ${files}`;
    case "cited":
      return `From ${result.source ?? "another paper"}`;
    case "untraced":
      return "No script or data given";
  }
}

/** Said once, when recording a result first puts them in the PDF. */
export function describeReuse(
  before: Pick<LinkedResultsReport, "embedding">,
  after: LinkedResultsReport,
): string {
  if (before.embedding === after.embedding) return "";
  if (after.embedding === "on") {
    return ` The PDF now carries your results, commands${after.repository ? ` and ${after.repository}` : ""}, so readers can reuse the paper. Set "embed": false in latexdo-results.json to leave them out.`;
  }
  return "";
}

function suggestionFor(result: LinkedResult): string {
  if (result.status === "untraced") {
    return 'Add "script" and "data" to this result in latexdo-results.json.';
  }
  if (result.status === "missing-input") {
    return "Restore the file, or correct its path in latexdo-results.json. Paths start at the paper folder.";
  }
  return recordHint;
}

/** Checks each \result{name} in the paper against latexdo-results.json. */
export function runLinkedResultChecks(
  content: string,
  report: LinkedResultsReport | null,
): Diagnostic[] {
  // Without latexdo-results.json, \result may be the author's own macro.
  if (!report?.exists) return [];
  const diagnostics: Diagnostic[] = [];
  const add = (
    line: number,
    severity: Diagnostic["severity"],
    message: string,
    suggestion: string,
  ) =>
    diagnostics.push({
      file: "check",
      line,
      column: 1,
      severity,
      source: "latex",
      message,
      suggestion,
    });

  for (const problem of report.problems) {
    add(1, "error", problem, "Correct latexdo-results.json, then compile again.");
  }

  if (report.embedding === "anonymous") {
    add(
      1,
      "warning",
      `The PDF leaves out your linked results, because ${report.anonymousFile ?? "the paper"} looks anonymous`,
      'They could name the authors. If the paper is not anonymous, set "embed": "always" in latexdo-results.json.',
    );
  }

  const results = new Map(report.results.map((result) => [result.name, result]));
  const seen = new Set<string>();
  let used = false;
  const check = (line: number, name: string) => {
    if (seen.has(name)) return;
    seen.add(name);
    const result = results.get(name);
    if (!result) {
      add(
        line,
        "error",
        `Result "${name}" is not in latexdo-results.json`,
        "Check the name, or add the result. The PDF shows ?? until then.",
      );
    } else if (result.status !== "current" && result.status !== "cited") {
      add(
        line,
        "warning",
        `Result "${name}" (${result.value}): ${describeLinkedResult(result)}`,
        suggestionFor(result),
      );
    }
  };
  const checkedDifferences = new Set<string>();
  content.split("\n").forEach((text, index) => {
    for (const match of text.matchAll(usePattern)) {
      const name = match[2]!.trim();
      if (!used && !inputPattern.test(content)) {
        add(
          index + 1,
          "error",
          "\\result is used, but the linked results are not loaded",
          "Add \\input{latexdo-results} to the preamble.",
        );
      }
      used = true;
      check(index + 1, name);
      const result = results.get(name);
      if (match[1] !== "diff" || !result || checkedDifferences.has(name)) continue;
      checkedDifferences.add(name);
      if (result.baseline) check(index + 1, result.baseline);
      if (result.difference === undefined) {
        add(
          index + 1,
          "error",
          `Result "${name}" has no difference to show`,
          result.baseline
            ? `"${name}" and "${result.baseline}" must both be a plain number with the same unit.`
            : `Add "baseline": "another-result" to "${name}" in latexdo-results.json.`,
        );
      }
    }
  });
  return diagnostics;
}
