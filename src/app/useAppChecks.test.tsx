import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChecksPanel, type ChecksTools } from "../features/checks/ChecksPanel";
import {
  builtInChecks,
  findLeftovers,
  findMissingParts,
  placeOfQuote,
  runCustomCheck,
} from "../features/checks/checkList";
import {
  addCustomCheck,
  changeChecks,
  forgetChecks,
  parseChecks,
  readChecks,
} from "../features/checks/checksStore";
import { isHidden } from "../features/checks/checkProblems";
import type { Diagnostic } from "../types";
import type { PaperAgentsHost } from "../features/paperAgents/panelParts";
import type { AppCtx23 } from "./appContext";
import { useAppChecks } from "./useAppChecks";

const source = (text: string) => ({
  text,
  origins: text.split("\n").map((_, index) => ({ file: "main.tex", line: index + 1 })),
});
const paper =
  "\\title{A}\\begin{abstract}B\\end{abstract}\\begin{document}\nWe show that it works.\n\\end{document}";

function setup(values: Record<string, unknown> = {}) {
  const host = {
    projectId: "p1",
    aiProblem: null as string | null,
    readSource: vi.fn(async () => source(paper)),
    openPlace: vi.fn(),
  };
  const ctx = {
    paperAgentsHost: host,
    aiConfig: {},
    settings: {},
    sidebarVisible: true,
    activeSidebar: "checks",
    documents: [],
    diagnostics: [],
    activeTextDocument: null,
    compile: vi.fn(async () => ({ ok: true, diagnostics: [] as unknown[] })),
    checkPaper: vi.fn(async (..._args: unknown[]) => [] as unknown[]),
    setStatusMessage: vi.fn(),
    openAiSettings: vi.fn(),
    openAiSidebarApi: vi.fn(),
    ...values,
  };
  const hook = renderHook((props) => useAppChecks(props as unknown as AppCtx23), {
    initialProps: ctx,
  });
  return { ctx, host, hook, tools: () => hook.result.current.checksTools! };
}
const outcome = (id: string, project = "p1") => readChecks(project).outcomes[id];

beforeEach(() => {
  window.localStorage.clear();
  forgetChecks();
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

async function runAll(tools: ChecksTools, ids: string[]) {
  await act(async () => {
    const done = tools.run(ids);
    await vi.advanceTimersByTimeAsync(600 * ids.length + 600);
    await done;
  });
}

describe("running the checks", () => {
  it("runs them one after the other and remembers how each went", async () => {
    const { ctx, tools } = setup();
    ctx.checkPaper.mockResolvedValueOnce([
      { message: "No abstract", severity: "warning", file: "main.tex", line: 2 },
    ]);
    await runAll(tools(), ["compile", "structure", "leftovers"]);
    expect(outcome("compile").state).toBe("passed");
    expect(outcome("structure")).toMatchObject({
      state: "problems",
      findings: [{ message: "No abstract", line: 2 }],
    });
    expect(outcome("leftovers").state).toBe("passed");
    expect(tools().running).toBeNull();
    forgetChecks();
    expect(outcome("structure").findings).toHaveLength(1);
  });

  it("never calls a check that could not run passed", async () => {
    const { ctx, tools } = setup();
    ctx.checkPaper.mockImplementationOnce(async (...args) => {
      (args[2] as (name: string, error: unknown) => void)("x", new Error("Damaged"));
      return [];
    });
    await runAll(tools(), ["citations"]);
    expect(outcome("citations")).toMatchObject({ state: "broken", reason: "Damaged" });
    ctx.compile.mockResolvedValueOnce(null as never);
    await runAll(tools(), ["compile", "gone"]);
    expect(outcome("compile").state).toBe("broken");
    expect(outcome("gone")).toBeUndefined();
    ctx.compile.mockResolvedValueOnce({ ok: false, diagnostics: [] });
    await runAll(tools(), ["compile"]);
    expect(outcome("compile").state).toBe("problems");
  });

  it("builds once for the errors and the warnings", async () => {
    const { ctx, tools } = setup();
    ctx.compile.mockResolvedValue({
      ok: true,
      diagnostics: [
        { message: "Too wide", severity: "warning", file: "a.tex", line: 1 },
      ],
    });
    await runAll(tools(), ["compile", "warnings"]);
    expect(ctx.compile).toHaveBeenCalledOnce();
    expect(outcome("compile").state).toBe("passed");
    expect(outcome("warnings").findings).toHaveLength(1);
    ctx.compile.mockResolvedValue({ ok: false, diagnostics: [] });
    await runAll(tools(), ["warnings"]);
    expect(outcome("warnings").state).toBe("broken");
  });

  it("reads the writing of the open file only", async () => {
    const proofreadDocument = vi.fn(async () => ({
      diagnostics: [{ message: "Typo", severity: "warning", source: "proofread" }],
    }));
    window.latexdo = { proofreadDocument } as unknown as typeof window.latexdo;
    const { ctx, hook, tools } = setup();
    await runAll(tools(), ["writing"]);
    expect(outcome("writing").state).toBe("broken");
    const open = { name: "a.tex", relativePath: "a.tex", content: "A text." };
    hook.rerender({ ...ctx, activeTextDocument: open as never });
    await runAll(tools(), ["writing"]);
    expect(proofreadDocument).toHaveBeenCalledWith("a.tex", "A text.", undefined);
    expect(outcome("writing").findings).toMatchObject([{ message: "Typo" }]);
  });

  it("stops at once, without writing the check that was running", async () => {
    let finish = (_: unknown) => {};
    const { tools } = setup({
      compile: () => new Promise((resolve) => (finish = resolve)),
    });
    await act(async () => {
      void tools().run(["compile", "leftovers"]);
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(tools().running?.id).toBe("compile");
    act(() => tools().stop());
    expect(tools().running).toBeNull();
    await act(async () => {
      finish({ ok: true, diagnostics: [] });
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(readChecks("p1").outcomes).toEqual({});
  });

  it("writes nothing into another project opened meanwhile", async () => {
    let finish = (_: unknown) => {};
    const { ctx, host, hook, tools } = setup({
      compile: () => new Promise((resolve) => (finish = resolve)),
    });
    await act(async () => {
      void tools().run(["compile"]);
      await vi.advanceTimersByTimeAsync(10);
    });
    hook.rerender({ ...ctx, paperAgentsHost: { ...host, projectId: "p2" } });
    await act(async () => {
      finish({ ok: true, diagnostics: [] });
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(readChecks("p1").outcomes).toEqual({});
    expect(readChecks("p2").outcomes).toEqual({});
  });

  it("says why an own check cannot run without the assistant", async () => {
    const own = addCustomCheck("p1", "Every figure is explained")!;
    const { host, tools } = setup();
    host.aiProblem = "Set up the AI first.";
    await runAll(tools(), [own.id]);
    expect(outcome(own.id)).toMatchObject({
      state: "broken",
      reason: "Set up the AI first.",
    });
  });

  it("hands the problems to the assistant, or opens its settings", async () => {
    const sendPrompt = vi.fn(() => true);
    const { ctx, host, tools } = setup({
      openAiSidebarApi: async () => ({ sendPrompt }),
    });
    const items = [
      {
        title: "Structure",
        findings: [{ message: "No abstract", file: "a.tex", line: 3 }],
      },
    ];
    await act(() => tools().fix(items));
    expect(sendPrompt).toHaveBeenCalledWith(
      expect.stringContaining("- a.tex:3 No abstract"),
      "Fix 1 problem from the checks: Structure",
    );
    host.aiProblem = "Off";
    await act(() => tools().fix(items));
    expect(ctx.openAiSettings).toHaveBeenCalledOnce();
    expect(sendPrompt).toHaveBeenCalledOnce();
  });
});

describe("the list of checks", () => {
  const show = (over: Partial<ChecksTools> = {}) => {
    const tools: ChecksTools = {
      host: {
        projectId: "p1",
        aiProblem: null,
        openPlace: vi.fn(),
      } as unknown as PaperAgentsHost,
      checks: readChecks("p1"),
      paper: "now",
      live: [],
      writing: false,
      running: null,
      run: vi.fn(async () => {}),
      stop: vi.fn(),
      fix: vi.fn(async () => {}),
      ...over,
    };
    return { tools, ...render(<ChecksPanel tools={tools} onOpenTool={vi.fn()} />) };
  };

  it("shows every check before anything runs, and leaves out unticked ones", () => {
    changeChecks("p1", (checks) => ({ ...checks, off: ["venue"] }));
    const { tools } = show();
    expect(screen.getAllByText("Not checked yet")).toHaveLength(9);
    expect(screen.getByText("Skipped")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Run 9 Checks" }));
    expect(tools.run).toHaveBeenCalledWith(expect.not.arrayContaining(["venue"]));
    fireEvent.click(screen.getByRole("button", { name: "Use Venue format again" }));
    expect(readChecks("p1").off).toEqual([]);
  });

  it("says which check is running and can stop", () => {
    const { tools } = show({ running: { id: "citations", done: 3, total: 9 } });
    expect(screen.getByText("Checking your paper")).toBeVisible();
    expect(screen.getAllByText("Following every citation…")).toHaveLength(2);
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "3");
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(tools.stop).toHaveBeenCalledOnce();
  });

  it("does not count a result from an older version of the paper", () => {
    changeChecks("p1", (checks) => ({
      ...checks,
      outcomes: {
        compile: { state: "passed", findings: [], at: 1, paper: "before" },
        structure: { state: "passed", findings: [], at: 1, paper: "now" },
      },
    }));
    show();
    expect(screen.getByText("1 of 10 checks passed")).toBeVisible();
    expect(screen.getByText("All good · paper changed since")).toBeVisible();
  });

  it("is ready only when Problems is empty too", () => {
    const warning = (message: string, more = {}) =>
      ({ message, severity: "warning", file: "a.tex", line: 4, ...more }) as Diagnostic;
    changeChecks("p1", (checks) => ({
      ...checks,
      outcomes: Object.fromEntries(
        builtInChecks.map(({ id }) => [
          id,
          { state: "passed" as const, findings: [], at: 1, paper: "now" },
        ]),
      ),
    }));
    const all = [
      warning("Overfull box at lines 4--5"),
      warning("No abstract", { category: "Structure" }),
    ];
    const left = () => all.filter((item) => !isHidden(item, readChecks("p1")));
    const { unmount } = show({ live: left() });
    expect(screen.getByText("2 warnings")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: /No LaTeX warnings/ }));
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    unmount();
    // The same warning, after lines were added above it.
    all[0] = warning("Overfull box at lines 9--10", { line: 9 });
    expect(left()).toHaveLength(1);
    changeChecks("p1", (checks) => ({ ...checks, off: ["structure"] }));
    expect(left()).toEqual([]);
    show({ checks: readChecks("p1"), live: left() });
    expect(screen.getByText("Your paper is ready")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: /1 dismissed/ }));
    fireEvent.click(screen.getByRole("button", { name: "Bring Back" }));
    expect(left()).toHaveLength(1);
  });

  it("never hides an error that stops the PDF", () => {
    const error = { message: "Undefined", severity: "error", file: "a.tex", line: 1 };
    changeChecks("p1", (checks) => ({
      ...checks,
      off: ["compile"],
      dismissed: [
        {
          check: "compile",
          key: "a.tex|Undefined|",
          finding: { message: "Undefined" },
        },
      ],
    }));
    expect(isHidden(error as Diagnostic, readChecks("p1"))).toBe(false);
  });

  it("adds an own check once", () => {
    show();
    fireEvent.change(screen.getByLabelText("Add your own check"), {
      target: { value: "  Every   figure is explained " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add this check" }));
    expect(readChecks("p1").custom).toHaveLength(1);
    expect(addCustomCheck("p1", "every figure is explained")?.id).toBe(
      readChecks("p1").custom[0]!.id,
    );
    expect(addCustomCheck("p1", "  ")).toBeNull();
  });
});

describe("reading the paper", () => {
  it("finds what was left to write, but not in comments, addresses or code", () => {
    const text = [
      "\\newcommand{\\x}{TODO}",
      "\\begin{document}",
      "\\section{Intro}",
      "\\label{a}",
      "\\section{Method}",
      "See Figure ?? here.",
      "\\url{https://a.org/TODO}",
      "\\begin{verbatim}",
      "TODO",
      "\\end{verbatim}",
      "\\todo{write}",
      "\\cite{}",
      "\\end{document}",
    ].join("\n");
    expect(findLeftovers(source(text)).map(({ line }) => line)).toEqual([3, 6, 11, 12]);
  });

  it("notices a missing title or abstract, but not in a letter", () => {
    const missing = (text: string) =>
      findMissingParts(source(text)).map(({ message }) => message);
    expect(missing("\\documentclass{article}")).toEqual([
      "The paper has no title",
      "The paper has no abstract",
    ]);
    expect(missing("\\title[S]{Long}\n\\begin{abstract}")).toEqual([]);
    expect(missing("\\icmltitle{A}\\abstract{B}")).toEqual([]);
    expect(missing("\\documentclass[11pt]{letter}")).toEqual([]);
  });

  it("keeps only answers whose words are in the paper", async () => {
    const text = source("Line one.\nWe obviously\nwin always.");
    expect(placeOfQuote(text, "obviously win")).toEqual({ file: "main.tex", line: 2 });
    const ask = vi.fn(async () =>
      JSON.stringify({
        problems: [
          { quote: "We obviously win always.", problem: "Too strong", fix: "Soften" },
          { quote: "These words were never written.", problem: "Invented" },
        ],
      }),
    );
    const check = { id: "own", title: "t", instruction: "No strong words" };
    const run = { ask, isStopped: () => false };
    expect(await runCustomCheck(check, text, run, 1000)).toMatchObject([
      { message: "Too strong", line: 2 },
    ]);
    ask.mockResolvedValue("{}");
    await expect(runCustomCheck(check, text, run, 1000)).rejects.toThrow();
  });

  it("survives damaged storage", () => {
    for (const raw of [null, "x", "[]", '{"off":3,"custom":[{}],"outcomes":{"a":1}}'])
      expect(parseChecks(raw)).toEqual({
        off: [],
        custom: [],
        outcomes: {},
        dismissed: [],
      });
  });
});
