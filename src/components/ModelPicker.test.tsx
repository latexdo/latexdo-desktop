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
    fireEvent.click(screen.getByRole("button", { name: /Change model/ }));
    expect(screen.getByRole("button", { name: "Manage models" })).toBeVisible();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(
      screen.queryByRole("button", { name: "Manage models" }),
    ).not.toBeInTheDocument();
    expect(closeAssistant).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(closeAssistant).toHaveBeenCalledOnce();
    window.removeEventListener("keydown", onKeyDown);
  });

  const tier = (name: string, part: object) => ({
    id: `tier:${name}`,
    group: "LatexDo AI",
    label: name,
    available: true,
    active: false,
    ...part,
  });
  const openWith = (options: Parameters<typeof ModelPicker>[0]["options"]) => {
    const onSelect = vi.fn();
    const onManage = vi.fn();
    render(
      <ModelPicker
        label="Small"
        options={options}
        onSelect={onSelect}
        onManage={onManage}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Change model/ }));
    return { onSelect, onManage, line: screen.getByRole("slider") };
  };

  it("chooses where the line comes to rest, not what it passes", () => {
    vi.useFakeTimers();
    try {
      const { onSelect, line } = openWith([
        tier("Small", { active: true }),
        tier("Middle", {}),
        tier("Large", {}),
      ]);
      expect(line).toHaveAttribute("aria-valuetext", "Small, On this computer");
      fireEvent.change(line, { target: { value: "1" } });
      fireEvent.change(line, { target: { value: "2" } });
      expect(onSelect).not.toHaveBeenCalled();
      vi.advanceTimersByTime(300);
      expect(onSelect.mock.calls).toEqual([["tier:Large"]]);
      // Closed at once: it still counts, once.
      fireEvent.change(line, { target: { value: "1" } });
      fireEvent.keyDown(document.body, { key: "Escape" });
      vi.advanceTimersByTime(300);
      expect(onSelect.mock.calls).toEqual([["tier:Large"], ["tier:Middle"]]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("offers the download of a model that is not here", () => {
    const { onSelect, onManage, line } = openWith([
      tier("Small", {}),
      tier("Large", { available: false, reason: "5.0 GB to download", download: true }),
    ]);
    // Nothing chosen yet: the first one is a click away.
    fireEvent.click(screen.getByRole("button", { name: "Use" }));
    expect(onSelect).toHaveBeenCalledWith("tier:Small");
    fireEvent.change(line, { target: { value: "1" } });
    expect(screen.getByText("5.0 GB to download")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Download…" }));
    expect(onManage).toHaveBeenCalledOnce();
    expect(onSelect).toHaveBeenCalledOnce();
  });
});
