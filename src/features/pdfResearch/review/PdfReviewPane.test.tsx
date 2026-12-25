import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { defaultAiConfig } from "../../ai/aiConfig";
import type { ResearchDocument } from "../domain/ResearchDocument";
import { loadPdfReviews, savePdfReviews } from "./pdfPaperReview";
import { PdfReviewPane } from "./PdfReviewPane";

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
const show = (id = "new", ready = true) => {
  const onOpenSettings = vi.fn();
  const view = render(
    <PdfReviewPane
      document={paper(id)}
      data={new Uint8Array([1])}
      annotations={[]}
      config={defaultAiConfig}
      ready={ready}
      onOpenSettings={onOpenSettings}
    />,
  );
  return { onOpenSettings, ...view };
};
const press = async (name: string) =>
  act(async () => void fireEvent.click(screen.getByRole("button", { name })));

beforeEach(() => {
  window.localStorage.clear();
  mocks.ask.mockReset();
});

it("writes a review, then updates it from the earlier one, and keeps both", async () => {
  mocks.ask.mockResolvedValueOnce("### Summary\nFirst.");
  show();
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
  await press("Set up the AI first");
  expect(onOpenSettings).toHaveBeenCalledOnce();
});
