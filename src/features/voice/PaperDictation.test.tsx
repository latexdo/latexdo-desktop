import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { PaperDictation } from "./PaperDictation";

const voice = {
  status: "idle",
  error: null as { code: string; message: string } | null,
  durationMs: 0,
  levels: [] as number[],
  start: vi.fn(async () => {}),
  stop: vi.fn(async () => {}),
  cancel: vi.fn(),
  reset: vi.fn(),
};
let hear: (text: string) => void;
vi.mock("./useVoiceDictation", () => ({
  useVoiceDictation: (options: { onTranscript: typeof hear }) => {
    hear = options.onTranscript;
    return voice;
  },
}));

/** As much of the editor as a sentence needs. */
function paper(text: string, cursor = text.length) {
  const at = (offset: number) => ({ lineNumber: 1, column: offset + 1 });
  const range = () => ({
    getStartPosition: () => at(cursor),
    getEndPosition: () => at(cursor),
  });
  const editor = {
    text,
    trigger: vi.fn(),
    pushUndoStop: vi.fn(),
    setPosition: ({ column }: { column: number }) => void (cursor = column - 1),
    revealPositionInCenterIfOutsideViewport: vi.fn(),
    getSelection: range,
    getModel: () => ({
      getValue: () => editor.text,
      getOffsetAt: ({ column }: { column: number }) => column - 1,
      getPositionAt: at,
      getEOL: () => "\n",
    }),
    executeEdits: (
      _: string,
      [edit]: { text: string; range: { startColumn: number; endColumn: number } }[],
    ) => {
      const { text, range } = edit!;
      editor.text =
        editor.text.slice(0, range.startColumn - 1) +
        text +
        editor.text.slice(range.endColumn - 1);
    },
  };
  return editor;
}

const onMakePdf = vi.fn();
const show = (editor = paper("")) => {
  const element = () => (
    <PaperDictation
      editorRef={{ current: editor as never }}
      config={{} as never}
      isDesktop={false}
      onMakePdf={onMakePdf}
    />
  );
  const { rerender } = render(element());
  const now = (next: Partial<typeof voice>) => {
    Object.assign(voice, next);
    rerender(element());
  };
  return { editor, now };
};
const press = async (name: string) =>
  act(async () => void fireEvent.click(screen.getByRole("button", { name })));

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(voice, { status: "idle", error: null, levels: [] });
});

it("writes into the paper, sentence after sentence, from one press", async () => {
  vi.useFakeTimers();
  const { editor, now } = show(paper("We start."));
  await press("Speak into the paper");
  expect(voice.start).toHaveBeenCalledTimes(1);

  now({ status: "recording", levels: [0.02] });
  now({ levels: [0.02, 0.6] });
  vi.advanceTimersByTime(1000);
  now({ levels: [0.02, 0.6, 0.02] });
  expect(voice.stop).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1000);
  now({ levels: [0.02, 0.6, 0.02, 0.02] });
  expect(voice.stop).toHaveBeenCalled();

  now({ status: "transcribing" });
  act(() => hear("It is 50% better."));
  expect(editor.text).toBe("We start. It is 50\\% better.");
  expect(screen.getByRole("status")).toHaveTextContent("Writing…");
  now({ status: "idle" });
  expect(screen.getByRole("status")).toHaveTextContent("It is 50\\% better.");
  expect(voice.start).toHaveBeenCalledTimes(2);

  act(() => hear("Undo that."));
  expect(editor.trigger).toHaveBeenCalledWith("dictation", "undo", null);
  act(() => hear("Make the PDF."));
  expect(onMakePdf).toHaveBeenCalled();
  act(() => hear("Stop listening."));
  expect(screen.getByRole("button", { name: "Speak into the paper" })).toBeVisible();
  vi.useRealTimers();
});

it("turns the microphone off when nobody speaks", async () => {
  vi.useFakeTimers();
  const { now } = show();
  await press("Speak into the paper");
  now({ status: "recording", levels: [0.02] });
  vi.advanceTimersByTime(61_000);
  now({ levels: [0.02, 0.02] });
  expect(voice.cancel).toHaveBeenCalled();
  expect(screen.getByRole("status")).toHaveTextContent("Stopped: nobody spoke");
  vi.useRealTimers();
});

it("goes on after silence, and stops at a real problem", async () => {
  const { now } = show();
  await press("Speak into the paper");
  now({ status: "error", error: { code: "empty-recording", message: "No speech" } });
  expect(voice.start).toHaveBeenCalledTimes(2);
  now({ error: { code: "permission-denied", message: "No microphone" } });
  expect(screen.getByRole("status")).toHaveTextContent("No microphone");
  expect(screen.getByRole("button", { name: "Speak into the paper" })).toBeVisible();
  expect(voice.start).toHaveBeenCalledTimes(2);
});

it("still writes what was said too softly to be noticed", async () => {
  const { now } = show();
  await press("Speak into the paper");
  now({ status: "recording", levels: [] });
  await press("Stop listening");
  expect(voice.stop).toHaveBeenCalled();
  expect(voice.cancel).not.toHaveBeenCalled();
});

it("never writes outside the text, and goes where it is told", () => {
  const start = "\\documentclass{article}\n\\begin{document}\n\\maketitle\n";
  const { editor } = show(paper(`${start}\n\\end{document}\n`, 0));
  act(() => hear("New section aims."));
  act(() => hear("We begin."));
  act(() => hear("New section results."));
  act(() => hear("Go to section aims."));
  act(() => hear("First of all."));
  act(() => hear("Go to the end."));
  act(() => hear("Thank you."));
  expect(editor.text).toBe(
    `${start}\n\\section{Aims}\n\nFirst of all.\n\nWe begin.\n\n\\section{Results}\n\nThank you.\n\n\n\n\\end{document}\n`,
  );
  act(() => hear("Go to section moon."));
  expect(screen.getByRole("status")).toHaveTextContent("There is no section “moon”");
});
