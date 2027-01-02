/* Text for the clipboard and the support report. */

import type { ProblemType, RecordedProblem } from "./problemLog.js";

export const problemTypes: Record<ProblemType, string> = {
  crash: "Crash",
  freeze: "Freeze",
  error: "Error",
};

export function describeProblem(problem: RecordedProblem): string {
  return [
    `${problemTypes[problem.type]}: ${problem.title}`,
    `${problem.count}×${problem.longest ? `, longest ${problem.longest} ms` : ""}, last ${problem.lastAt}, LatexDo ${problem.versions.join(", ")}`,
    problem.stack,
  ].join("\n");
}
