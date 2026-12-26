import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ModelPicker } from "./ModelPicker";

describe("ModelPicker", () => {
  it("keeps Escape to itself while its menu is open", () => {
    const closeAssistant = vi.fn();
    // The app's own handler, registered before the menu opens.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) closeAssistant();
    };
    window.addEventListener("keydown", onKeyDown);
    render(
      <ModelPicker label="AI off" options={[]} onSelect={vi.fn()} onManage={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole("button"));
    expect(screen.getByText("Manage models…")).toBeVisible();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(screen.queryByText("Manage models…")).not.toBeInTheDocument();
    expect(closeAssistant).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(closeAssistant).toHaveBeenCalledOnce();
    window.removeEventListener("keydown", onKeyDown);
  });
});
