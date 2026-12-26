import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { UpdatePaperDialog } from "./UpdatePaperDialog";

const date = { start: 6, end: 19, before: "March 3, 2024", after: "December 26, 2026" };

it("shows the old and the new date, and updates what is chosen", async () => {
  const onUpdate = vi.fn().mockRejectedValue(new Error("Save run.py first."));
  render(
    <UpdatePaperDialog
      dates={[date]}
      results={2}
      onClose={vi.fn()}
      onUpdate={onUpdate}
    />,
  );
  expect(screen.getByText("March 3, 2024")).toBeVisible();
  expect(screen.getByText("December 26, 2026")).toBeVisible();
  fireEvent.click(screen.getByRole("switch", { name: "Results" }));
  fireEvent.click(screen.getByRole("button", { name: "Update Paper" }));
  expect(onUpdate).toHaveBeenCalledWith({ dates: true, results: false });
  expect(await screen.findByRole("alert")).toHaveTextContent("Save run.py first.");
  expect(screen.getByRole("button", { name: "Update Paper" })).toBeEnabled();
});

it("only makes the PDF again when nothing else is old", () => {
  const onUpdate = vi.fn().mockResolvedValue(undefined);
  render(
    <UpdatePaperDialog dates={[]} results={0} onClose={vi.fn()} onUpdate={onUpdate} />,
  );
  expect(screen.getByRole("switch", { name: "Date" })).toBeDisabled();
  expect(screen.getByRole("switch", { name: "Results" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Update Paper" }));
  expect(onUpdate).toHaveBeenCalledWith({ dates: false, results: false });
});
