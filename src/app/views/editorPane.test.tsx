/* eslint-disable @typescript-eslint/no-explicit-any */
// The PDF pane's buttons, and dropping files on the editor.
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defaultSettings } from "../../features/settings/settings";
import type { AppCtx } from "../appContext";

const captured = vi.hoisted(() => ({ preview: null as any }));
vi.mock("../../PdfPreview", () => ({
  default: (props: unknown) => {
    captured.preview = props;
    return <div data-testid="pdf" />;
  },
}));
vi.mock("@monaco-editor/react", () => ({
  default: () => <div data-testid="editor" />,
  DiffEditor: () => null,
}));
vi.mock("../../components/ReadAloudBar", () => ({
  usePdfReadAloud: () => ({ overlays: [] }),
  ReadAloudBar: ({ onClose }: { onClose: () => void }) => (
    <button onClick={onClose}>Stop listening</button>
  ),
}));

import { renderEditorDropZone, renderSplitHandle } from "./editorPaneView";

function makeCtx(values: Record<string, unknown> = {}) {
  const known: Record<string, any> = {
    projectId: "p",
    rootFile: "main.tex",
    settings: defaultSettings,
    pdfData: new Uint8Array([1]),
    pdfPathRef: { current: "/p/main.pdf" },
    pdfSurfaceRef: { current: null },
    pdfScale: 100,
    pdfRotation: 270,
    pdfTarget: null,
    lastPdfLocation: { page: 1, x: 5, y: 6 },
    compileResult: { ok: true },
    compiling: false,
    reviewChats: [{ id: "chat", filePath: "main.tex", comments: [] }],
    activeCollaborationReadOnlyMessage: null,
    // Not a promise.
    then: undefined,
    ...values,
  };
  return new Proxy(known, {
    get: (target, name: string) =>
      name in target ? target[name] : (target[name] = vi.fn()),
  }) as unknown as AppCtx & Record<string, any>;
}
async function openPdf(values?: Record<string, unknown>) {
  const ctx = makeCtx(values);
  await act(async () => void render(renderSplitHandle(ctx)));
  await screen.findByTestId("pdf");
  return ctx;
}
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
/** What a setter that was given a function makes of a value. */
const update = (setter: unknown, value: unknown) =>
  (setter as ReturnType<typeof vi.fn>).mock.lastCall![0](value);

beforeEach(() => {
  window.latexdo = { runtime: "desktop" } as unknown as typeof window.latexdo;
});

describe("the PDF pane", () => {
  it("zooms between 30 and 400 percent and turns the pages", async () => {
    const ctx = await openPdf();
    const from = ctx.pdfScale;
    click("Zoom in");
    await vi.waitFor(() => expect(ctx.setPdfScale).toHaveBeenLastCalledWith(from + 10));
    for (let i = 0; i < 12; i += 1) click("Zoom out");
    await vi.waitFor(() => expect(ctx.setPdfScale).toHaveBeenLastCalledWith(30));
    click("Rotate PDF");
    expect([0, 270].map((turn) => update(ctx.setPdfRotation, turn))).toEqual([90, 0]);
  });

  it("goes between the PDF and the source, adds a review and saves the PDF", async () => {
    const ctx = await openPdf();
    click("Show PDF point in source");
    expect(ctx.handlePdfPointToSource).toHaveBeenCalledOnce();
    click("Show editor cursor in PDF");
    expect(ctx.handleEditorCursorToPdf).toHaveBeenCalledOnce();
    click("Add review at selected PDF point");
    expect(ctx.handleAddPdfReview).toHaveBeenCalledWith({ page: 1, x: 5, y: 6 });
    click("Download PDF");
    expect(ctx.downloadPdf).toHaveBeenCalledOnce();
    fireEvent.doubleClick(screen.getByRole("separator"));
    expect(ctx.setSplitPercent).toHaveBeenCalledWith(expect.any(Number));
  });

  it("opens the review behind a mark, and follows a click in the PDF", async () => {
    const ctx = await openPdf();
    captured.preview.onReviewMarkerClick("deleted");
    expect(ctx.openSidebar).not.toHaveBeenCalled();
    captured.preview.onReviewMarkerClick("chat");
    expect(ctx.setActiveReviewChatId).toHaveBeenCalledWith("chat");
    expect(ctx.openSidebar).toHaveBeenCalledWith("reviews");
    expect(ctx.handleJumpToReviewSelection).toHaveBeenCalledWith(ctx.reviewChats[0]);
    const place = { page: 2, x: 1, y: 1 };
    captured.preview.onNavigate(place);
    expect(ctx.setPdfTarget).toHaveBeenCalledWith(null);
    expect(ctx.handleBackwardSync).toHaveBeenCalledWith(place);
  });

  it("opens and closes listening", async () => {
    await openPdf();
    click("Listen to paper");
    expect(screen.getByRole("button", { name: "Listen to paper" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    click("Stop listening");
    expect(screen.queryByRole("button", { name: "Stop listening" })).toBeNull();
  });
});

describe("dropping on the editor", () => {
  const document = {
    path: "/p/main.tex",
    relativePath: "main.tex",
    name: "main.tex",
    kind: "text",
    content: "",
    savedContent: "",
  };
  const zone = () => window.document.querySelector(".editor-drop-zone")!;
  const over = (types: string[]) => {
    const dataTransfer = { types, dropEffect: "none", files: [] };
    const accepted = !fireEvent.dragOver(zone(), { dataTransfer });
    return { accepted, effect: dataTransfer.dropEffect };
  };

  it("accepts files and paths from the project tree, nothing else", () => {
    const ctx = makeCtx({ activeDocument: document, latexEditorView: "source" });
    render(renderEditorDropZone(ctx));
    expect(over(["Files"])).toEqual({ accepted: true, effect: "copy" });
    expect(over(["text/plain"]).accepted).toBe(true);
    expect(over(["application/x-other"]).accepted).toBe(false);
    fireEvent.drop(zone(), { dataTransfer: { files: [], types: [] } });
    expect(ctx.handleEditorFileDrop).toHaveBeenCalledOnce();
  });
});
