import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { defaultAiConfig } from "../../ai/aiConfig";
import type { PdfAnnotation } from "../domain/PdfAnnotation";
import type { ResearchDocument } from "../domain/ResearchDocument";
import { loadPdfReviews, savePdfReviews } from "./pdfPaperReview";
import { lastReviewWay, PdfReviewPane } from "./PdfReviewPane";
import { lastTemplate, reviewTemplates } from "./reviewTemplate";

const mocks = vi.hoisted(() => ({
  ask: vi.fn(),
  read: vi.fn(async () => ({ pages: ["We show it works."] })),
}));
vi.mock("../../paperExperiment/askAssistant", () => ({
  askAssistant: mocks.ask,
  newExperimentRequestId: () => "r",
}));
vi.mock("../../paperAgents/pdfText", () => ({ readPdfText: mocks.read }));

const paper = (id: string) =>
  ({ id, name: `${id}.pdf`, metadata: { title: id } }) as unknown as ResearchDocument;
const notes = (...comments: string[]) =>
  comments.map((comment, index) => ({
    id: `n${index}`,
    pageNumber: index + 1,
    comment,
  })) as unknown as PdfAnnotation[];
const show = (id = "new", ready = true, annotations: PdfAnnotation[] = []) => {
  const onOpenSettings = vi.fn();
  const onShowNote = vi.fn();
  const view = render(
    <PdfReviewPane
      document={paper(id)}
      data={new Uint8Array([1])}
      annotations={annotations}
      config={defaultAiConfig}
      ready={ready}
      onOpenSettings={onOpenSettings}
      onShowNote={onShowNote}
    />,
  );
  return { onOpenSettings, onShowNote, ...view };
};
const draft = () => fireEvent.click(screen.getByRole("button", { name: "AI draft" }));
const press = async (name: string) =>
  act(async () => void fireEvent.click(screen.getByRole("button", { name })));

beforeEach(() => {
  window.localStorage.clear();
  reviewTemplates.forget();
  lastTemplate.forget();
  lastReviewWay.forget();
  mocks.ask.mockReset();
  mocks.read.mockClear();
});

it("writes a review, then updates it from the earlier one, and keeps both", async () => {
  mocks.ask.mockResolvedValueOnce("### Summary\nFirst.");
  show();
  draft();
  await press("Review with AI");
  expect(await screen.findByText("First.")).toBeVisible();
  mocks.ask.mockResolvedValueOnce("### What changed\nSolved.");
  await press("Update the review");
  expect(await screen.findByText("Solved.")).toBeVisible();
  const messages = mocks.ask.mock.lastCall![1] as { content: string }[];
  expect(messages[1]!.content).toContain("First.");
  expect(loadPdfReviews("new")).toHaveLength(2);
  fireEvent.change(screen.getByLabelText("Version of the review"), {
    target: { value: "1" },
  });
  expect(screen.getByText("First.")).toBeVisible();
});

it("continues from the review of an older version of the PDF", async () => {
  savePdfReviews("old", [{ text: "Old points", at: 5, paper: "m", title: "Study" }]);
  show();
  draft();
  fireEvent.change(screen.getByLabelText("Continue from an earlier review"), {
    target: { value: "old" },
  });
  expect(screen.getByText("Old points")).toBeVisible();
  expect(screen.getByRole("button", { name: "Update the review" })).toBeEnabled();
});

it("keeps the earlier review when a new one fails", async () => {
  savePdfReviews("new", [{ text: "Kept", at: 5, paper: "m" }]);
  show();
  mocks.ask.mockRejectedValueOnce(new Error("No connection"));
  await press("Update the review");
  await waitFor(() =>
    expect(screen.getByRole("alert")).toHaveTextContent("No connection"),
  );
  expect(screen.getByText("Kept")).toBeVisible();
  mocks.read.mockResolvedValueOnce({ pages: [" "] });
  await press("Update the review");
  expect(await screen.findByText(/no text to read/)).toBeVisible();
  expect(loadPdfReviews("new")).toHaveLength(1);
});

it("asks to set up the AI first", async () => {
  const { onOpenSettings } = show("new", false);
  draft();
  await press("Set up the AI first");
  expect(onOpenSettings).toHaveBeenCalledOnce();
});

const useForm = async (text: string) => {
  fireEvent.change(screen.getByLabelText("Review form"), { target: { value: text } });
  await press("Use this form");
};

it("puts the notes in the reviewer's form, and invents nothing", async () => {
  const { onShowNote } = show("form", true, notes("no baselin", "nice figures"));
  await useForm("Strengths:\nWeaknesses:\nScore (1-5):");
  mocks.ask.mockResolvedValueOnce(
    JSON.stringify({
      placed: [
        { note: "N1", section: "S2", text: "No baseline." },
        { note: "N2", section: "S1", text: "Nice figures that prove the claims." },
        { note: "N3", section: "S3", text: "4" },
      ],
    }),
  );
  await press("Put in my 2 notes");
  expect(await screen.findByLabelText("Note from page 1")).toHaveValue("No baseline.");
  expect(screen.getByLabelText("Note from page 2")).toHaveValue("nice figures");
  expect(screen.getByLabelText("Score (1-5)")).toHaveValue("");
  expect(screen.getByText("1 still open")).toBeVisible();
  // The paper itself was not read, let alone sent.
  expect(mocks.read).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "p. 1" }));
  expect(onShowNote).toHaveBeenCalledWith("n0");
  fireEvent.click(screen.getByRole("button", { name: "Use my exact words" }));
  expect(screen.getByLabelText("Note from page 1")).toHaveValue("no baselin");
});

it("sorts what it can without an AI, and asks for the rest", async () => {
  const view = show("plain", false, notes("Which seeds?", "Section 4"));
  await useForm("Questions:\nWeaknesses:");
  await press("Put in my 2 notes");
  expect(mocks.ask).not.toHaveBeenCalled();
  expect(screen.getByText("Where do these go?")).toBeVisible();
  fireEvent.change(screen.getAllByLabelText("Move to")[0]!, {
    target: { value: "S2" },
  });
  expect(screen.queryByText("Where do these go?")).toBeNull();
  expect(screen.getByText("Every section is filled in")).toBeVisible();
  view.unmount();
  show("plain", false, notes("Which seeds?", "Section 4"));
  expect(screen.getByLabelText("Note from page 2")).toHaveValue("Section 4");
});

it("sorts at once, and leaves alone what is changed while the AI works", async () => {
  show("both", true, notes("Which seeds?", "no baselin"));
  await useForm("Questions:\nWeaknesses:");
  let answer = (_: string) => {};
  mocks.ask.mockReturnValueOnce(new Promise<string>((done) => (answer = done)));
  await press("Put in my 2 notes");
  fireEvent.change(screen.getByLabelText("Note from page 1"), {
    target: { value: "Which seeds, and how many?" },
  });
  await act(async () =>
    answer(
      JSON.stringify({
        placed: [
          { note: "N1", section: "S2", text: "Which seeds?" },
          { note: "N2", section: "S2", text: "No baseline." },
        ],
      }),
    ),
  );
  expect(screen.getByLabelText("Note from page 1")).toHaveValue(
    "Which seeds, and how many?",
  );
  expect(screen.getByLabelText("Note from page 2")).toHaveValue("No baseline.");
});

it("sorts by words when the AI does not answer as asked", async () => {
  show("broken", true, notes("Which seeds?"));
  await useForm("Questions:\nWeaknesses:");
  mocks.ask.mockResolvedValue("Here is my review of the paper.");
  await press("Put in my 1 note");
  expect(await screen.findByText(/no usable answer/)).toBeVisible();
  expect(mocks.ask).toHaveBeenCalledTimes(2);
  expect(screen.getByLabelText("Note from page 1")).toHaveValue("Which seeds?");
  expect(screen.queryByText(/Here is my review/)).toBeNull();
});
