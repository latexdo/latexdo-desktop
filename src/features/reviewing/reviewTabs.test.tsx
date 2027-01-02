import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { defaultAiConfig } from "../ai/aiConfig";
import { forgetReviewedPapers, reviewedPapersKey } from "./reviewedPapers";
import { ReviewEnvironment, reviewTabs } from "./ReviewEnvironment";
import { closedGroups, reviewSidebar } from "./ReviewSidebar";

vi.mock("./pdfStore", () => ({
  readKeptPdf: async () => new Uint8Array([1]),
  keepPdf: vi.fn(),
  dropPdf: vi.fn(),
}));
vi.mock("./paperCheck", async (original) => ({
  ...(await original<typeof import("./paperCheck")>()),
  searchWeb: async () => ({ at: 1, found: [], unanswered: [] }),
  checkCode: async () => ({ at: 1, repositories: [], reports: [] }),
}));
vi.mock("../pdfResearch/reader/ResearchPdfReader", () => ({
  ResearchPdfReader: ({ document }: { document: { name: string } }) => (
    <input aria-label={`Reader of ${document.name}`} />
  ),
}));

const paper = (id: string, title: string) => ({
  id,
  title,
  fileName: `${id}.pdf`,
  addedAt: 1,
  openedAt: 1,
  outcome: "waiting",
});
beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(
    reviewedPapersKey,
    JSON.stringify([paper("a", "Reading Code"), paper("b", "Slow Tests")]),
  );
  forgetReviewedPapers();
  reviewTabs.forget();
  reviewSidebar.forget();
  closedGroups.forget();
  // The list has a test of its own; these are about the tabs.
  reviewSidebar.set(false);
});
const show = () =>
  render(
    <ReviewEnvironment
      config={defaultAiConfig}
      agentContext={{} as never}
      isDesktop
      onOpenSettings={vi.fn()}
      pdfTheme="original"
      onPdfThemeChange={vi.fn()}
      onOpenLink={vi.fn()}
      onRunExperiment={vi.fn()}
    />,
  );
const click = (role: string, name: string) =>
  fireEvent.click(screen.getByRole(role, { name }));

it("gives each open paper a tab, and leaves it as it was", async () => {
  show();
  expect(screen.queryByRole("tablist")).toBeNull();
  click("button", "Reading Code");
  const reader = await screen.findByLabelText("Reader of a.pdf");
  fireEvent.change(reader, { target: { value: "page 7" } });
  click("button", "Your reviews");
  click("button", "Slow Tests");
  await screen.findByLabelText("Reader of b.pdf");
  expect(reader.closest(".reviewing-paper")).toHaveAttribute("inert");
  click("tab", "Reading Code");
  expect(reader.closest(".reviewing-paper")).not.toHaveAttribute("inert");
  expect(reader).toHaveValue("page 7");
});

it("closes a tab to the one beside it, and never the paper itself", async () => {
  reviewTabs.set(["a", "b"]);
  show();
  expect(within(screen.getByRole("tablist")).getAllByRole("tab")).toHaveLength(2);
  click("tab", "Reading Code");
  click("button", "Close Reading Code");
  expect(screen.getByRole("tab", { name: "Slow Tests" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  click("button", "Close Slow Tests");
  expect(screen.queryByRole("tablist")).toBeNull();
  expect(screen.getByRole("button", { name: "Reading Code" })).toBeVisible();
});

it("renames a paper in the list", () => {
  show();
  click("button", "Rename Slow Tests");
  const field = screen.getByRole("textbox", { name: "Title" });
  fireEvent.change(field, { target: { value: "Fast Tests" } });
  fireEvent.blur(field);
  expect(screen.getByRole("button", { name: "Fast Tests" })).toBeVisible();
});

it("lists the papers by what became of them, beside the open one", async () => {
  reviewSidebar.set(true);
  localStorage.setItem(
    reviewedPapersKey,
    JSON.stringify([
      paper("a", "Reading Code"),
      { ...paper("b", "Slow Tests"), outcome: "accepted" },
    ]),
  );
  forgetReviewedPapers();
  show();
  const list = within(screen.getByRole("navigation", { name: "Reviews" }));
  const group = (name: string) => within(list.getByRole("region", { name }));
  expect(group("Waiting").getByRole("button", { name: "Reading Code" })).toBeVisible();
  expect(list.getByRole("button", { name: "Not accepted" })).toBeDisabled();
  fireEvent.click(group("Accepted").getByRole("button", { name: "Slow Tests" }));
  await screen.findByLabelText("Reader of b.pdf");
  expect(group("Accepted").getByRole("button", { name: "Slow Tests" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  // What the list has is not in the bar as well.
  expect(screen.getAllByRole("button", { name: "Your reviews" })).toHaveLength(1);
  expect(screen.getAllByRole("button", { name: "Add a paper" })).toHaveLength(1);
  fireEvent.click(list.getByRole("button", { name: "Accepted" }));
  expect(group("Accepted").queryByRole("button", { name: "Slow Tests" })).toBeNull();
  click("button", "Hide sidebar");
  expect(screen.queryByRole("navigation", { name: "Reviews" })).toBeNull();
  reviewSidebar.forget();
  expect(reviewSidebar.get()).toBe(false);
  click("button", "Show sidebar");
  expect(screen.getByRole("navigation", { name: "Reviews" })).toBeVisible();
});

it("has its list before the first paper too, as the library does", () => {
  reviewSidebar.set(true);
  localStorage.setItem(reviewedPapersKey, "[]");
  forgetReviewedPapers();
  show();
  const list = within(screen.getByRole("navigation", { name: "Reviews" }));
  expect(list.getByRole("button", { name: "Your reviews" })).toBeVisible();
  expect(screen.getByRole("heading", { name: "Your reviews" })).toBeVisible();
  expect(screen.getByText("0 papers")).toBeVisible();
  expect(screen.getByRole("button", { name: "Add a paper" })).toBeEnabled();
  expect(list.getByRole("button", { name: "Waiting" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Choose PDF" })).toBeVisible();
  click("button", "Hide sidebar");
  click("button", "Show sidebar");
  expect(screen.getByRole("navigation", { name: "Reviews" })).toBeVisible();
});
