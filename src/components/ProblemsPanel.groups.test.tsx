import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { Diagnostic } from "../types";
import { ProblemsPanel } from "./ProblemsPanel";

const problem = (file: string, extra: Partial<Diagnostic> = {}): Diagnostic => ({
  file,
  line: 1,
  column: 1,
  severity: "warning",
  message: `Problem in ${file}`,
  ...extra,
});
const files = () =>
  screen
    .getAllByRole("treeitem")
    .filter((item) => item.hasAttribute("aria-expanded"))
    .map((item) => item.textContent);

it("lists errors first, then the main file, then the others by name", () => {
  render(
    <ProblemsPanel
      diagnostics={[
        problem("b.tex"),
        problem("main.tex"),
        problem("a.tex"),
        problem("z.tex", { severity: "error" }),
      ]}
      rootFile="main.tex"
      onOpen={vi.fn()}
      onApplyFix={vi.fn()}
      onApplyReplacement={vi.fn()}
    />,
  );
  expect(files().map((text) => text!.match(/[a-z]+\.tex/)![0])).toEqual([
    "z.tex",
    "main.tex",
    "a.tex",
    "b.tex",
  ]);
});

it("folds a file, shows warnings only, and applies a fix", () => {
  const onApplyFix = vi.fn();
  const fix = { title: "Add \\label", line: 1, column: 1 };
  const withFix = problem("a.tex", { fixes: [fix] } as Partial<Diagnostic>);
  render(
    <ProblemsPanel
      diagnostics={[withFix, problem("b.tex", { severity: "error" })]}
      rootFile="main.tex"
      onOpen={vi.fn()}
      onApplyFix={onApplyFix}
      onApplyReplacement={vi.fn()}
    />,
  );
  const group = () =>
    screen
      .getAllByRole("treeitem")
      .find(
        (item) =>
          item.hasAttribute("aria-expanded") && /a\.tex/.test(item.textContent!),
      )!;
  const toggle = () => fireEvent.click(group().matches("button") ? group() : group());
  expect(screen.getByText("Problem in a.tex")).toBeVisible();
  toggle();
  expect(screen.queryByText("Problem in a.tex")).toBeNull();
  toggle();
  expect(screen.getByText("Problem in a.tex")).toBeVisible();

  const warnings = screen
    .getAllByRole("button")
    .find((button) => button.querySelector(".warning-icon"))!;
  fireEvent.click(warnings);
  expect(warnings).toHaveAttribute("aria-pressed", "true");
  expect(screen.queryByText("Problem in b.tex")).toBeNull();
  fireEvent.click(warnings);
  expect(screen.getByText("Problem in b.tex")).toBeVisible();

  const button = screen.queryByRole("button", { name: "Add \\label" });
  if (!button) fireEvent.click(screen.getByText("Problem in a.tex"));
  fireEvent.click(within(document.body).getByRole("button", { name: "Add \\label" }));
  expect(onApplyFix).toHaveBeenCalledWith(withFix, fix);
});

it("names the assistant a problem comes from", () => {
  const sources = ["citation-assistant", "structure-assistant", "pdf-compliance"];
  render(
    <ProblemsPanel
      diagnostics={sources.map((source, index) =>
        problem("main.tex", { source, line: index + 1 } as Partial<Diagnostic>),
      )}
      rootFile="main.tex"
      onOpen={vi.fn()}
      onApplyFix={vi.fn()}
      onApplyReplacement={vi.fn()}
    />,
  );
  for (const name of ["Citations", "Structure", "Submission"]) {
    expect(screen.getAllByText(new RegExp(name)).length).toBeGreaterThan(0);
  }
});
