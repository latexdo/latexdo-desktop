import { fireEvent, render, screen } from "@testing-library/react";
import { Plus } from "lucide-react";
import { describe, expect, it, vi } from "vitest";
import { IconButton } from "./ui";

const tip = () => document.querySelector(".hover-tip");

describe("IconButton", () => {
  it("shows its name and what it does under the pointer, not as text", () => {
    const onClick = vi.fn();
    render(
      <IconButton icon={Plus} label="Add PDFs" hint="From here" onClick={onClick} />,
    );
    const button = screen.getByRole("button", { name: "Add PDFs" });
    expect(button).toHaveTextContent("");
    expect(button).toHaveAttribute("aria-description", "From here");
    expect(tip()).toBeNull();
    fireEvent.pointerEnter(button, { pointerType: "mouse" });
    expect(tip()).toHaveTextContent("Add PDFsFrom here");
    // Outside the library, whose scrolling area would cut it off.
    expect(tip()!.parentElement).toBe(document.body);
    fireEvent.keyDown(button, { key: "Escape" });
    expect(tip()).toBeNull();
    fireEvent.pointerEnter(button, { pointerType: "mouse" });
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
    expect(tip()).toBeNull();
    fireEvent.pointerEnter(button, { pointerType: "mouse" });
    fireEvent.pointerLeave(button);
    expect(tip()).toBeNull();
  });

  it("stays inside the window, above the button near the bottom", () => {
    render(<IconButton icon={Plus} label="Low" />);
    const button = screen.getByRole("button", { name: "Low" });
    button.getBoundingClientRect = () =>
      new DOMRect(0, window.innerHeight - 40, 34, 34);
    fireEvent.pointerEnter(button, { pointerType: "mouse" });
    expect(tip()).toHaveAttribute("data-side", "top");
    expect(parseFloat((tip() as HTMLElement).style.left)).toBeGreaterThanOrEqual(120);
  });

  it("shows a count, and a menu arrow only for menus", () => {
    render(
      <>
        <IconButton icon={Plus} label="Comments" badge={3} />
        <IconButton icon={Plus} label="Export" badge={0} aria-haspopup="menu" />
      </>,
    );
    const comments = screen.getByRole("button", { name: "Comments" });
    const menu = screen.getByRole("button", { name: "Export" });
    expect(comments).toHaveTextContent("3");
    expect(comments.querySelectorAll("svg")).toHaveLength(1);
    expect(menu).toHaveTextContent("");
    expect(menu.querySelectorAll("svg")).toHaveLength(2);
  });
});
