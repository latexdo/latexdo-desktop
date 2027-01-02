import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Sheet } from "./Sheet";

const tab = (shiftKey = false) => fireEvent.keyDown(window, { key: "Tab", shiftKey });

describe("Sheet", () => {
  it("is named by its title, or by its label, and shows the app icon", () => {
    const { rerender, container } = render(
      <Sheet title="Hello" subtitle="World" footer={<button>OK</button>}>
        text
      </Sheet>,
    );
    expect(screen.getByRole("dialog", { name: "Hello" })).toBeVisible();
    expect(screen.getByText("World")).toBeVisible();
    expect(container.querySelector("img")).not.toBeNull();
    rerender(
      <Sheet title="Ada" label="Account" picture={<b>AL</b>} footer={null}>
        text
      </Sheet>,
    );
    expect(screen.getByRole("dialog", { name: "Account" })).toBeVisible();
    expect(container.querySelector("img")).toBeNull();
    // Nothing to reach with the keyboard: Tab is left alone.
    expect(tab()).toBe(true);
  });

  it("goes round inside with Tab, and comes back from outside", () => {
    render(
      <>
        <button>Outside</button>
        <Sheet title="Hello" footer={<button>Last</button>}>
          <button>First</button>
          <input aria-label="Middle" />
        </Sheet>
      </>,
    );
    const [first, middle, last] = [
      screen.getByText("First"),
      screen.getByLabelText("Middle"),
      screen.getByText("Last"),
    ];
    last.focus();
    tab();
    expect(first).toHaveFocus();
    tab(true);
    expect(last).toHaveFocus();
    middle.focus();
    // The browser moves on by itself.
    expect(tab()).toBe(true);
    screen.getByText("Outside").focus();
    tab();
    expect(first).toHaveFocus();
  });

  it("cannot be closed when it asks for an answer", () => {
    const onClose = vi.fn();
    const sheet = (close?: () => void) => (
      <Sheet title="Hello" onClose={close} footer={null}>
        text
      </Sheet>
    );
    const { rerender, container } = render(sheet());
    const backdrop = container.querySelector(".sheet-backdrop")!;
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.mouseDown(backdrop);
    rerender(sheet(onClose));
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.mouseDown(backdrop);
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
