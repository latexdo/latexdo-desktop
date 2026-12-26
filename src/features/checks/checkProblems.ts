// Every problem belongs to one check, except what LaTeX itself warns about: that
// is "warnings", shown by the Warnings button. Problems, the editor, Warnings and
// Checks all go through here.
import type { Diagnostic } from "../../types";
import type { CheckFinding, CheckOutcome, ProjectChecks } from "./checksStore";

const checkOfCategory: Record<string, string> = {
  Structure: "structure",
  Citations: "citations",
  Venue: "venue",
  Submission: "submission",
  Acronyms: "acronyms",
  Notation: "notation",
  Reproducibility: "reproducibility",
  "Linked results": "reproducibility",
};

/** The check a problem belongs to. What nobody else claims came from LaTeX. */
export function checkFor(diagnostic: Diagnostic): string {
  if (/Type 3/.test(diagnostic.message)) return "pdf-fonts";
  const check = checkOfCategory[diagnostic.category ?? ""];
  if (check) return check;
  if (diagnostic.source === "proofread") return "writing";
  if (diagnostic.source === "citation-assistant") return "citations";
  if (diagnostic.source === "structure-assistant") return "structure";
  if (diagnostic.source === "pdf-compliance") return "submission";
  return diagnostic.severity === "error" ? "compile" : "warnings";
}

/** Without a PDF there is no paper: these errors are never hidden. */
export const alwaysOn = (check: string) => check === "compile";

/** The same problem keeps its key when lines are added above it. */
function keyOf(file: string | undefined, message: string, detail = ""): string {
  return `${file ?? ""}|${message}|${detail}`
    .replace(/\blines?\s+\d+(?:\s*(?:--?|–|to)\s*\d+)?/gi, "line")
    .replace(/\s+/g, " ")
    .slice(0, 700);
}

export function toFinding(diagnostic: Diagnostic): CheckFinding {
  return {
    message: diagnostic.title ?? diagnostic.message,
    detail: diagnostic.detail,
    suggestion: diagnostic.suggestion,
    file: diagnostic.file,
    line: diagnostic.line,
    severity: diagnostic.severity,
    key: keyOf(
      diagnostic.file,
      diagnostic.message,
      // Settings can switch the explanation of a LaTeX warning off.
      checkFor(diagnostic) === "warnings" ? "" : diagnostic.detail,
    ),
  };
}

export const findingKey = (finding: CheckFinding) =>
  finding.key ?? keyOf(finding.file, finding.message, finding.detail);

/** Whether the author dismissed this problem, or skips its whole check. */
export function isHidden(diagnostic: Diagnostic, checks: ProjectChecks): boolean {
  const check = checkFor(diagnostic);
  if (alwaysOn(check)) return false;
  if (checks.off.includes(check)) return true;
  if (!checks.dismissed.length) return false;
  const key = findingKey(toFinding(diagnostic));
  return checks.dismissed.some((item) => item.check === check && item.key === key);
}

export interface CheckResult {
  state: "new" | CheckOutcome["state"];
  /** What is left to look at, without what was dismissed. */
  findings: CheckFinding[];
  dismissed: ProjectChecks["dismissed"];
  reason?: string;
  /** The paper has changed since. */
  stale: boolean;
}

/** How a check stands: what it found, and what Problems shows for it now. */
export function resultOf(
  checks: ProjectChecks,
  check: string,
  live: Diagnostic[],
  paper: string,
): CheckResult {
  const outcome = checks.outcomes[check];
  const dismissed = checks.dismissed.filter((item) => item.check === check);
  const stale = Boolean(outcome && paper && outcome.paper !== paper);
  if (!outcome) return { state: "new", findings: [], dismissed, stale };
  if (outcome.state === "broken")
    return { state: "broken", findings: [], dismissed, stale, reason: outcome.reason };
  const seen = new Set(dismissed.map(({ key }) => key));
  const findings: CheckFinding[] = [];
  // The log only guesses about fonts; the check has read them in the PDF.
  const shown = live.filter(
    (item) => !item.isCascade && check !== "pdf-fonts" && checkFor(item) === check,
  );
  for (const finding of [...outcome.findings, ...shown.map(toFinding)]) {
    const key = findingKey(finding);
    const place = `${key}|${finding.line ?? ""}`;
    if (seen.has(key) || seen.has(place)) continue;
    seen.add(place);
    findings.push(finding);
  }
  return { state: findings.length ? "problems" : "passed", findings, dismissed, stale };
}
