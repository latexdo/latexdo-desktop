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

  it("explains a difference that cannot be printed, and checks its baseline", () => {
    const check = (...results: LinkedResult[]) =>
      runLinkedResultChecks(
        `${loaded}\\resultdiff{a} \\resultdiff{a}`,
        report(...results),
      );
    const theirs = { ...result("b", "cited"), source: "Smith 2024" };
    const compared = { ...result("a", "current"), baseline: "b", difference: "+1" };
    expect(check(compared, theirs)).toEqual([]);
    expect(check(compared, result("b", "outdated"))).toMatchObject([
      { message: expect.stringContaining('"b"') },
    ]);
    expect(check({ ...compared, difference: undefined }, theirs)).toMatchObject([
      { severity: "error", suggestion: expect.stringContaining("same unit") },
    ]);
    expect(check(result("a", "current"))).toMatchObject([
      { suggestion: expect.stringContaining('"baseline"') },
    ]);
  });

  it("says why an anonymous paper does not carry its results", () => {
    expect(
      runLinkedResultChecks("", {
        ...report(),
        embedding: "anonymous",
        anonymousFile: "main.tex",
      }),
    ).toMatchObject([{ message: expect.stringContaining("main.tex looks anonymous") }]);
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
