import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import {
  forgetReviewedPapers,
  getReviewedPapers,
  reviewedPapersKey,
  useReviewedPapers,
} from "./reviewedPapers";
import { ReviewOverview } from "./ReviewOverview";

const old = (id: string, title: string, outcome: string) => ({
  id,
  title,
  fileName: `${id}.pdf`,
  venue: "ICSE",
  year: 2026,
  addedAt: 1,
  openedAt: 1,
  outcome,
  outcomeFrom: "list",
  outcomeAt: 1,
});

beforeEach(() => {
  localStorage.setItem(
    reviewedPapersKey,
    JSON.stringify([
      old("a", "Reading Code", "accepted"),
      old("b", "Slow Tests", "waiting"),
    ]),
  );
  forgetReviewedPapers();
});

const onOpen = vi.fn();
function Home() {
  return (
    <ReviewOverview
      papers={useReviewedPapers()}
      adding={false}
      onAdd={vi.fn()}
      onOpen={onOpen}
      onDelete={vi.fn()}
    />
  );
}

it("forgets where a paper was submitted, and keeps what became of it", () => {
  expect(getReviewedPapers()[0]).toEqual({
    id: "a",
    title: "Reading Code",
    fileName: "a.pdf",
    addedAt: 1,
    openedAt: 1,
    outcome: "accepted",
  });
  render(<Home />);
  expect(document.body.textContent).not.toMatch(/ICSE|2026|conference/i);
  fireEvent.click(
    within(screen.getByRole("group", { name: "What became of Slow Tests" })).getByRole(
      "button",
      { name: "Accepted" },
    ),
  );
  expect(getReviewedPapers().map(({ outcome }) => outcome)).toEqual([
    "accepted",
    "accepted",
  ]);
  expect(localStorage.getItem(reviewedPapersKey)).not.toMatch(/ICSE|venue/);
});

it("shows the papers behind a number, and opens one", () => {
  render(<Home />);
  fireEvent.click(screen.getByRole("button", { name: /^1\s*Waiting$/ }));
  expect(screen.queryByRole("button", { name: "Reading Code" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Slow Tests" }));
  expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: "b" }));
});
