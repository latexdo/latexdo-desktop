import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { defaultAiConfig } from "../features/ai/aiConfig";
import { askAssistant } from "../features/paperExperiment/askAssistant";
import { closePdfDiff, getPdfDiffRequest } from "../features/pdfDiff/pdfDiffStore";
import type { AppCtx21 } from "./appContext";
import { useAppPaperAgents } from "./useAppPaperAgents";

const configured = vi.hoisted(() => vi.fn(() => true));
vi.mock("../components/AiSidebar", () => ({ isAiConfigured: configured }));
vi.mock("../features/paperExperiment/askAssistant", () => ({
  askAssistant: vi.fn(),
  newExperimentRequestId: () => "id",
}));

const text = {
  kind: "text",
  path: "/p/main.tex",
  name: "main.tex",
  relativePath: "main.tex",
};
function setup(changes: Record<string, unknown> = {}) {
  const ctx = {
    projectId: "p",
    rootFile: "main.tex",
    hideProjectEntries: false,
    aiIsDesktop: true,
    aiConfig: defaultAiConfig,
    citationAnalysis: { entries: [] },
    documentsRef: { current: [{ ...text, content: "new", savedContent: "old" }] },
    activePathRef: { current: "/p/main.tex" },
    readPaperFile: vi.fn(
      async (): Promise<string | null> =>
        "\\begin{document}We added BM25 as a baseline here.\\end{document}",
    ),
    compile: vi.fn(async (): Promise<unknown> => ({ ok: true, pdfPath: "main.pdf" })),
    saveDocument: vi.fn(),
    openDiagnostic: vi.fn(),
    openAiSettings: vi.fn(),
    setExperimentOpen: vi.fn(),
    addReference: vi.fn(),
    projectPath: "/p",
    editorRef: { current: null as unknown },
    activeTextDocument: { relativePath: "main.tex" },
    writeFileAndTab: vi.fn(),
    rebuttalItems: [
      { id: "1", reviewerComment: "Add BM25.", authorComment: "Added." },
      { id: "2", reviewerComment: "Why?", authorComment: "" },
    ],
    ...changes,
  };
  const hook = renderHook(
    (props: typeof ctx) => useAppPaperAgents(props as unknown as AppCtx21),
    { initialProps: ctx },
  );
  return { ...hook, ctx };
}

beforeEach(() => {
  vi.clearAllMocks();
  configured.mockReturnValue(true);
  window.latexdo = {
    readPdf: vi.fn(async () => new Uint8Array([7])),
  } as unknown as typeof window.latexdo;
});
afterEach(cleanup);

it("gives the panel the open paper, its PDF and its files", async () => {
  const { result, ctx } = setup();
  const host = result.current.paperAgentsHost!;
  expect((await host.readSource()).text).toContain("BM25");
  expect(await host.buildPdf()).toEqual(new Uint8Array([7]));
  await host.saveAll();
  expect(ctx.saveDocument).toHaveBeenCalledTimes(1);
  host.openPlace("a.tex", 4);
  expect(ctx.openDiagnostic.mock.lastCall![0]).toMatchObject({
    file: "a.tex",
    line: 4,
  });
  host.comparePdf("abcdef1", "Submitted");
  expect(getPdfDiffRequest()).toMatchObject({
    kind: "picker",
    original: { ref: { hash: "abcdef1" }, label: "Submitted" },
  });
  closePdfDiff();
});

it("never passes a figure or an old PDF off as the paper", async () => {
  const figure = { ...text, path: "/p/a.asy", name: "a.asy" };
  const drawing = setup({
    documentsRef: { current: [figure] },
    activePathRef: { current: "/p/a.asy" },
  });
  await expect(drawing.result.current.paperAgentsHost!.buildPdf()).rejects.toThrow(
    ".tex",
  );
  const broken = setup({ compile: vi.fn(async () => ({ ok: false })) });
  await expect(broken.result.current.paperAgentsHost!.buildPdf()).rejects.toThrow(
    "does not compile",
  );
});

it("says what is missing before it asks the assistant", () => {
  expect(setup({ projectId: null }).result.current.paperAgentsHost).toBeNull();
  const closed = setup({
    aiConfig: {
      ...defaultAiConfig,
      access: { ...defaultAiConfig.access, projectFiles: false },
    },
  });
  expect(closed.result.current.paperAgentsHost!.aiProblem).toContain("Project files");
  act(() => closed.result.current.rebuttalFeedback.onCheckAll());
  expect(closed.ctx.openAiSettings).toHaveBeenCalled();
  expect(askAssistant).not.toHaveBeenCalled();
});

it("checks the answered comments, and forgets them with the project", async () => {
  vi.mocked(askAssistant).mockResolvedValue(
    JSON.stringify({
      addressed: "yes",
      confidence: "high",
      changes: [{ claim: "BM25", quote: "We added BM25 as a baseline" }],
    }),
  );
  const { result, rerender, ctx } = setup();
  act(() => result.current.rebuttalFeedback.onCheck("2"));
  expect(result.current.rebuttalFeedback.error).toContain("Fill in");
  act(() => result.current.rebuttalFeedback.onCheckAll());
  await waitFor(() =>
    expect(result.current.rebuttalFeedback.feedback["1"]).toMatchObject({
      addressed: "yes",
      changes: [{ quote: "We added BM25 as a baseline" }],
    }),
  );
  expect(result.current.rebuttalFeedback.checking).toBeNull();
  expect(askAssistant).toHaveBeenCalledTimes(1);
  rerender({ ...ctx, projectId: "q" });
  expect(result.current.rebuttalFeedback.feedback).toEqual({});
});

it("puts a correction of the night in the file, or in the editor in front", async () => {
  const before = "We added BM25";
  const night = {
    status: "done",
    startedAt: 1,
    endedAt: 2,
    tasks: {},
    gaps: [],
    cards: [
      {
        id: "1",
        kind: "edit",
        title: "",
        text: "",
        file: "main.tex",
        before,
        after: "X",
      },
      {
        id: "2",
        kind: "edit",
        title: "",
        text: "",
        file: "main.tex",
        before: "gone",
        after: "X",
      },
    ],
  };
  window.localStorage.setItem("latexdo.nightShift.v1./p", JSON.stringify(night));
  const { result, ctx } = setup();
  const shift = () => result.current.nightShift;
  await expect(shift().accept(shift().night!.cards[1]!)).rejects.toThrow("has changed");
  await act(() => shift().accept(shift().night!.cards[0]!));
  expect(ctx.writeFileAndTab.mock.lastCall).toEqual([
    "p",
    "main.tex",
    "\\begin{document}X as a baseline here.\\end{document}",
  ]);
  expect(shift().night!.cards.map(({ decision }) => decision)).toEqual([
    "accepted",
    undefined,
  ]);

  const text = (await ctx.readPaperFile())!;
  const editor = {
    getModel: () => ({
      getValue: () => text,
      getPositionAt: (at: number) => ({ lineNumber: 1, column: at + 1 }),
    }),
    pushUndoStop: vi.fn(),
    executeEdits: vi.fn(() => true),
  };
  ctx.editorRef.current = editor;
  ctx.writeFileAndTab.mockClear();
  await act(() => shift().accept(shift().night!.cards[0]!));
  expect(ctx.writeFileAndTab).not.toHaveBeenCalled();
  expect(editor.executeEdits).toHaveBeenCalledWith("night-shift", [
    {
      range: {
        startLineNumber: 1,
        startColumn: text.indexOf(before) + 1,
        endLineNumber: 1,
        endColumn: text.indexOf(before) + before.length + 1,
      },
      text: "X",
    },
  ]);
  window.localStorage.clear();
});
