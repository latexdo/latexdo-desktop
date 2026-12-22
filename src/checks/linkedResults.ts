import type { LinkedResult, LinkedResultsReport } from "../../electron/linkedResults";
import type { Diagnostic } from "../types";

const usePattern = /\\result(?:date)?\s*\{([^{}#]*)\}/g;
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
    case "untraced":
      return "No script or data given";
  }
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

  const results = new Map(report.results.map((result) => [result.name, result]));
  const seen = new Set<string>();
  content.split("\n").forEach((text, index) => {
    for (const match of text.matchAll(usePattern)) {
      const name = match[1]!.trim();
      if (seen.has(name)) continue;
      if (!seen.size && !inputPattern.test(content)) {
        add(
          index + 1,
          "error",
          "\\result is used, but the linked results are not loaded",
          "Add \\input{latexdo-results} to the preamble.",
        );
      }
      seen.add(name);
      const result = results.get(name);
      if (!result) {
        add(
          index + 1,
          "error",
          `Result "${name}" is not in latexdo-results.json`,
          "Check the name, or add the result. The PDF shows ?? until then.",
        );
      } else if (result.status !== "current") {
        add(
          index + 1,
          "warning",
          `Result "${name}" (${result.value}): ${describeLinkedResult(result)}`,
          suggestionFor(result),
        );
      }
    }
  });
  return diagnostics;
}
