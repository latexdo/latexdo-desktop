import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  within,
} from "@testing-library/react";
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
  updateCustomCheck,
} from "../features/checks/checksStore";
import { findWords, partsOf, wordList } from "../features/checks/ownChecks";
import { isHidden } from "../features/checks/checkProblems";
import type { Diagnostic } from "../types";
import type { PaperAgentsHost } from "../features/paperAgents/panelParts";
import type { AppCtx23 } from "./appContext";
import { useAppChecks } from "./useAppChecks";

const source = (text: string) => ({
  text,
  origins: text.split("\n").map((_, index) => ({ file: "main.tex", line: index + 1 })),
});
const inspectPdfData = vi.hoisted(() => vi.fn());
vi.mock("../features/checks/pdfInspection", () => ({ inspectPdfData }));
const cleanPdf = {
  "pdf-pages": [],
  "pdf-layout": [],
  "pdf-figures": [],
  "pdf-fonts": [],
  "pdf-info": [],
};
const built = { data: new Uint8Array(), path: "main.pdf" };
const paper =
  "\\title{A}\\begin{abstract}B\\end{abstract}\\begin{document}\nWe show that it works.\n\\end{document}";

function setup(values: Record<string, unknown> = {}) {
  const host = {
    projectId: "p1",
    aiProblem: null as string | null,
    readSource: vi.fn(async () => source(paper)),
    buildPaper: vi.fn(async () => built),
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
  inspectPdfData.mockReset().mockResolvedValue(cleanPdf);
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
    await runAll(tools(), ["pdf-fonts", "structure", "leftovers"]);
    expect(outcome("pdf-fonts").state).toBe("passed");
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
    await runAll(tools(), ["gone"]);
    expect(outcome("gone")).toBeUndefined();
  });

  it("reads the LaTeX of a paper that does not compile, and says why not the PDF", async () => {
    const { ctx, host, tools } = setup();
    host.buildPaper.mockRejectedValue(new Error("The paper does not compile."));
    await runAll(tools(), ["structure", "pdf-pages", "pdf-info", "submission"]);
    expect(outcome("structure").state).toBe("passed");
    for (const id of ["pdf-pages", "pdf-info", "submission"])
      expect(outcome(id)).toMatchObject({
        state: "broken",
        reason: "The paper does not compile.",
      });
    expect(host.buildPaper).toHaveBeenCalledOnce();
    expect(ctx.checkPaper).toHaveBeenCalledOnce();
  });

  it("builds the PDF once and leads from the page to the LaTeX line", async () => {
    inspectPdfData.mockResolvedValue({
      ...cleanPdf,
      "pdf-layout": [
        { message: "Too wide", page: 3, at: { x: 10, y: 20 } },
        { message: "Other size", page: 4 },
      ],
      "pdf-figures": [{ message: "Blurred", page: 5, at: { x: 1, y: 2 } }],
    });
    const backwardSyncTex = vi
      .fn()
      .mockResolvedValueOnce({ file: "a.tex", line: 12, column: 1 })
      .mockRejectedValueOnce(new Error("No SyncTeX"));
    window.latexdo = { backwardSyncTex } as unknown as typeof window.latexdo;
    const { host, tools } = setup();
    await runAll(tools(), ["pdf-layout", "pdf-figures"]);
    expect(backwardSyncTex).toHaveBeenCalledWith("p1", "main.pdf", 3, 10, 20);
    expect(outcome("pdf-layout").findings).toEqual([
      { message: "Too wide", page: 3, file: "a.tex", line: 12 },
      { message: "Other size", page: 4 },
    ]);
    expect(outcome("pdf-figures").findings).toEqual([{ message: "Blurred", page: 5 }]);
    expect(host.buildPaper).toHaveBeenCalledOnce();
    expect(inspectPdfData).toHaveBeenCalledOnce();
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
    let finish = (_: typeof built) => {};
    const { host, tools } = setup();
    host.buildPaper.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    await act(async () => {
      void tools().run(["pdf-pages", "leftovers"]);
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(tools().running?.id).toBe("pdf-pages");
    act(() => tools().stop());
    expect(tools().running).toBeNull();
    await act(async () => {
      finish(built);
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(readChecks("p1").outcomes).toEqual({});
  });

  it("writes nothing into another project opened meanwhile", async () => {
    let finish = (_: typeof built) => {};
    const { ctx, host, hook, tools } = setup();
    host.buildPaper.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    await act(async () => {
      void tools().run(["pdf-pages"]);
      await vi.advanceTimersByTimeAsync(10);
    });
    hook.rerender({ ...ctx, paperAgentsHost: { ...host, projectId: "p2" } });
    await act(async () => {
      finish(built);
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

  it("looks for symbols when notation is run, though Problems does not show them", async () => {
    const { ctx, hook, tools } = setup();
    const asked = () => ctx.checkPaper.mock.lastCall![0];
    await runAll(tools(), ["notation"]);
    expect(asked()).toMatchObject({
      notationManagerEnabled: true,
      detectNotationConflicts: true,
      detectUndefinedNotation: true,
    });
    // One option chosen in Settings is a choice, and stays the only one.
    const settings = { detectNotationConflicts: true, detectUndefinedNotation: false };
    hook.rerender({ ...ctx, settings });
    await runAll(tools(), ["notation"]);
    expect(asked()).toMatchObject(settings);
  });

  it("finds words without the assistant, and tries a check without keeping it", async () => {
    const { host, tools } = setup();
    host.aiProblem = "Set up the AI first.";
    const draft = { instruction: "Never write “show”", words: ["show"] };
    let found: unknown;
    await act(async () => void (found = await tools().tryOut(draft)));
    expect(found).toMatchObject([{ file: "main.tex", line: 2 }]);
    expect(readChecks("p1").custom).toEqual([]);
    expect(tools().running).toBeNull();
    await expect(
      act(() => tools().tryOut({ instruction: "Every claim is cited" })),
    ).rejects.toThrow("Set up the AI first.");
    const own = addCustomCheck("p1", { ...draft, where: "Method" })!;
    await runAll(tools(), [own.id]);
    expect(outcome(own.id)).toMatchObject({
      state: "broken",
      reason: "This paper has no part called “Method”.",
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
        readSource: async () => source(paper),
      } as unknown as PaperAgentsHost,
      checks: readChecks("p1"),
      paper: "now",
      live: [],
      writing: false,
      running: null,
      run: vi.fn(async () => {}),
      tryOut: vi.fn(async () => []),
      stop: vi.fn(),
      fix: vi.fn(async () => {}),
      ...over,
    };
    return { tools, ...render(<ChecksPanel tools={tools} onOpenTool={vi.fn()} />) };
  };

  it("shows every check before anything runs, and leaves out unticked ones", () => {
    changeChecks("p1", (checks) => ({ ...checks, off: ["venue"] }));
    const { tools } = show();
    expect(screen.getAllByText("Not checked yet")).toHaveLength(
      builtInChecks.length - 1,
    );
    expect(screen.getByText("Skipped")).toBeVisible();
    fireEvent.click(
      screen.getByRole("button", { name: `Run ${builtInChecks.length - 1} Checks` }),
    );
    expect(tools.run).toHaveBeenCalledWith(expect.not.arrayContaining(["venue"]));
    fireEvent.click(screen.getByRole("button", { name: "Use Venue format again" }));
    expect(readChecks("p1").off).toEqual([]);
  });

  it("is about the LaTeX and the PDF, never about compiling", () => {
    show();
    const inside = (name: string) =>
      within(screen.getByRole("region", { name })).getAllByRole("listitem").length;
    expect(builtInChecks.map(({ id }) => id)).not.toContain("compile");
    expect(inside("Your PDF")).toBe(builtInChecks.filter(({ pdf }) => pdf).length);
    expect(inside("Your LaTeX")).toBe(builtInChecks.filter(({ pdf }) => !pdf).length);
  });

  it("says once why nothing could be read in the PDF", () => {
    changeChecks("p1", (checks) => ({
      ...checks,
      outcomes: Object.fromEntries(
        builtInChecks
          .filter(({ pdf }) => pdf)
          .map(({ id }) => [
            id,
            { state: "broken", findings: [], reason: "No PDF", at: 1, paper: "now" },
          ]),
      ),
    }));
    show();
    expect(screen.getAllByText("No PDF")).toHaveLength(1);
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
        citations: { state: "passed", findings: [], at: 1, paper: "before" },
        structure: { state: "passed", findings: [], at: 1, paper: "now" },
      },
    }));
    show();
    expect(
      screen.getByText(`1 of ${builtInChecks.length} checks passed`),
    ).toBeVisible();
    expect(screen.getByText("All good · paper changed since")).toBeVisible();
  });

  it("is ready when every check is, whatever LaTeX warns about", () => {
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
      warning("No abstract at line 4", { category: "Structure" }),
    ];
    const left = () => all.filter((item) => !isHidden(item, readChecks("p1")));
    const { unmount } = show({ live: left() });
    // What LaTeX warns about is in Warnings, not here.
    expect(screen.getAllByText("1 warning")[0]).toBeVisible();
    expect(screen.queryByText(/LaTeX warnings/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Structure/ }));
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    unmount();
    // The same warning, after lines were added above it.
    all[1] = warning("No abstract at line 9", { category: "Structure", line: 9 });
    expect(left()).toHaveLength(1);
    show({ checks: readChecks("p1"), live: left() });
    expect(screen.getByText("Your paper is ready")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: /1 dismissed/ }));
    fireEvent.click(screen.getByRole("button", { name: "Bring Back" }));
    expect(left()).toHaveLength(2);
  });

  it("does not call a paper ready when checks were skipped", () => {
    changeChecks("p1", (checks) => ({
      ...checks,
      off: ["venue"],
      outcomes: Object.fromEntries(
        builtInChecks.map(({ id }) => [
          id,
          { state: "passed" as const, findings: [], at: 1, paper: "now" },
        ]),
      ),
    }));
    show();
    expect(screen.getByText("Nothing to fix")).toBeVisible();
    expect(screen.getByText("1 check skipped.")).toBeVisible();
    expect(screen.queryByText("Your paper is ready")).toBeNull();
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
    fireEvent.click(screen.getByRole("button", { name: "Add Your Own Check" }));
    fireEvent.click(screen.getByRole("radio", { name: "Ask the AI" }));
    fireEvent.change(screen.getByLabelText("Rule"), {
      target: { value: "  Every   figure is explained " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(readChecks("p1").custom).toHaveLength(1);
    expect(addCustomCheck("p1", "every figure is explained")?.id).toBe(
      readChecks("p1").custom[0]!.id,
    );
    expect(addCustomCheck("p1", "  ")).toBeNull();
  });

  it("tries a check before adding it, then changes it", async () => {
    vi.useRealTimers();
    const tryOut = vi.fn(async () => [
      { message: "x", detail: "… the subjects …", file: "a.tex", line: 8 },
    ]);
    const view = show({ tryOut });
    fireEvent.click(screen.getByRole("button", { name: "Add Your Own Check" }));
    expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();
    fireEvent.click(
      screen.getByRole("button", { name: "Write “participants”, not “subjects”" }),
    );
    fireEvent.click(screen.getByRole("switch", { name: "Use in all my papers" }));
    fireEvent.click(screen.getByRole("button", { name: "Try It" }));
    expect(await screen.findByText("1 place found")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "a.tex, line 8" }));
    expect(view.tools.host.openPlace).toHaveBeenCalledWith("a.tex", 8);
    // Another rule: what was found no longer belongs to it.
    fireEvent.change(screen.getByLabelText("Never write"), {
      target: { value: "subjects, users" },
    });
    expect(screen.queryByText("1 place found")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(readChecks("p1").custom).toMatchObject([
      { words: ["subjects", "users"], instead: "participants", everywhere: true },
    ]);
    view.unmount();
    show();
    fireEvent.click(screen.getByRole("button", { name: /^Write “participants”/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Edit/ }));
    fireEvent.change(screen.getByLabelText("Write instead"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(readChecks("p1").custom[0]).toMatchObject({
      title: "Never write “subjects”, “users”",
    });
    expect(readChecks("p1").custom[0]!.instead).toBeUndefined();
  });
});

describe("own checks", () => {
  const words = { instruction: "Never write “a”", words: ["a"] };

  it("keeps one for all papers, and forgets results when its rule changes", () => {
    const own = addCustomCheck("p1", { ...words, everywhere: true })!;
    addCustomCheck("p1", "Only here");
    expect(readChecks("p2").custom).toEqual([own]);
    forgetChecks();
    expect(readChecks("p1").custom).toHaveLength(2);
    const passed = { state: "passed" as const, findings: [], at: 1, paper: "x" };
    changeChecks("p1", (checks) => ({ ...checks, outcomes: { [own.id]: passed } }));
    updateCustomCheck("p1", own.id, words);
    expect(outcome(own.id)).toEqual(passed);
    expect(readChecks("p2").custom).toEqual([]);
    updateCustomCheck("p1", own.id, { instruction: "Never write “b”", words: ["b"] });
    expect(outcome(own.id)).toBeUndefined();
    expect(readChecks("p1").custom[0]).toMatchObject({ id: own.id, words: ["b"] });
  });

  it("finds words only where a reader sees them", () => {
    const text = source(
      [
        "\\title{The Data Set}",
        "\\newcommand{\\x}{data set}",
        "\\begin{document}",
        "\\begin{abstract}No data-set.\\end{abstract}",
        "\\section{Data Set}\\label{data set}",
        "A data",
        "set and Data~sets; $data set$ \\url{data set}.",
        "\\section{End} The database set. \\cite{data set}",
        "\\end{document}",
      ].join("\n"),
    );
    const lines = (list: string, where?: string) =>
      findWords(text, { instruction: "x", words: wordList(list), where }).map(
        ({ line }) => line,
      );
    expect(lines("data set, data sets")).toEqual([1, 5, 6, 7]);
    expect(lines("data set*", "data set")).toEqual([5, 6, 7]);
    const [, , first] = findWords(text, { instruction: "x", words: ["data set"] });
    expect(first!.detail).toBe("… Data Set A data set and Data sets; . …");
    expect(lines("data set", "End")).toEqual([]);
    expect(lines("(a+")).toEqual([]);
    expect(wordList(" a, A ;*,\n b  c ")).toEqual(["A", "b c"]);
    expect(partsOf(text)).toEqual(["Abstract", "Data Set", "End"]);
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
