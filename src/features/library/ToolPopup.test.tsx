import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ToolPopup } from "./ToolPopup";

const show = (found: boolean) => {
  const onClose = vi.fn();
  render(
    <>
      <header>
        <button data-tool="source">Get papers</button>
        <ToolPopup tool="source" onClose={onClose}>
          <p data-keep-open={found ? "" : undefined}>Inside</p>
        </ToolPopup>
      </header>
      <main>The papers</main>
    </>,
  );
  return onClose;
};

it("closes on a click elsewhere or Escape, not on one inside or on its button", () => {
  const onClose = show(false);
  fireEvent.pointerDown(screen.getByText("Inside"));
  fireEvent.pointerDown(screen.getByText("Get papers"));
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.pointerDown(screen.getByText("The papers"));
  expect(onClose).toHaveBeenCalledTimes(1);
  fireEvent.keyDown(document.body, { key: "Escape" });
  expect(onClose).toHaveBeenCalledTimes(2);
  expect(screen.getByText("Get papers")).toHaveFocus();
});

it("keeps what was looked up when someone clicks beside it", () => {
  const onClose = show(true);
  fireEvent.pointerDown(screen.getByText("The papers"));
  expect(onClose).not.toHaveBeenCalled();
});
