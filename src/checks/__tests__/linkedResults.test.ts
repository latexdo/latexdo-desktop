import { describe, expect, it } from "vitest";
import type { LinkedResult, LinkedResultStatus } from "../../../electron/linkedResults";
import { runLinkedResultChecks } from "../linkedResults";

const result = (name: string, status: LinkedResultStatus): LinkedResult => ({
  name,
  value: "94.2",
  inputs: ["eval.py"],
  status,
  affectedInputs: ["eval.py"],
});
const report = (...results: LinkedResult[]) => ({
  exists: true,
  results,
  problems: [],
});
const loaded = "\\input{latexdo-results}\n";

describe("linked result checks", () => {
  it("leaves an author's own \\result macro alone", () => {
    const none = { exists: false, results: [], problems: [] };
    expect(runLinkedResultChecks("\\result{x}", none)).toEqual([]);
    expect(runLinkedResultChecks("\\result{x}", null)).toEqual([]);
  });

  it("reports each unknown or outdated result once, where it is first used", () => {
    const found = runLinkedResultChecks(
      `${loaded}\\result{old} \\result{ok}\n\\result{old} \\result{typo}`,
      report(result("old", "outdated"), result("ok", "current")),
    );
    expect(found).toMatchObject([
      { line: 2, severity: "warning", message: expect.stringContaining("eval.py") },
      { line: 3, severity: "error", message: expect.stringContaining("typo") },
    ]);
  });

  it("asks for the missing \\input", () => {
    expect(
      runLinkedResultChecks("\\result{ok}", report(result("ok", "current"))),
    ).toMatchObject([
      { suggestion: expect.stringContaining("\\input{latexdo-results}") },
    ]);
  });

  it("passes on problems with the file and explains every status", () => {
    expect(
      runLinkedResultChecks("", { exists: true, results: [], problems: ["bad"] }),
    ).toMatchObject([{ message: "bad", severity: "error" }]);
    for (const status of [
      "changed",
      "unrecorded",
      "missing-input",
      "untraced",
    ] as const) {
      expect(
        runLinkedResultChecks(`${loaded}\\result{a}`, report(result("a", status))),
      ).toHaveLength(1);
    }
  });
});
