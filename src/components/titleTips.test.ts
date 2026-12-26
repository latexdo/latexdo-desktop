import { fireEvent } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installTitleTips, splitShortcut } from "./titleTips";

const tip = () => document.querySelector(".hover-tip");
const over = (element: Element) => fireEvent.pointerOver(element);
const button = (id: string) => document.getElementById(id)!;

describe("title tips", () => {
  let remove: () => void;
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = `
      <button id="bold" title="Bold (⌘B)"><svg></svg></button>
      <button id="close" title="Close" aria-label="Close tab"></button>
      <button id="same" title="Compile">Compile</button>
      <div class="monaco-editor"><b id="code" title="Fold"></b></div>
      <p id="plain">text</p>`;
    remove = installTitleTips();
  });
  afterEach(() => {
    remove();
    vi.useRealTimers();
    document.body.innerHTML = "";
  });

  it("shows the name and the key, and puts the title back", () => {
    over(button("bold").firstElementChild!);
    expect(button("bold")).not.toHaveAttribute("title");
    expect(button("bold")).toHaveAccessibleName("Bold (⌘B)");
    expect(tip()).toBeNull();
    vi.advanceTimersByTime(500);
    expect(tip()?.querySelector("strong")?.textContent).toBe("Bold");
    expect(tip()?.querySelector("kbd")?.textContent).toBe("⌘B");
    // Moving within the button changes nothing.
    over(button("bold"));
    expect(tip()).not.toBeNull();
    over(button("plain"));
    expect(tip()).toBeNull();
    expect(button("bold")).toHaveAttribute("title", "Bold (⌘B)");
    expect(button("bold")).not.toHaveAttribute("aria-label");
  });

  it("shows the next one at once", () => {
    over(button("bold"));
    vi.advanceTimersByTime(500);
    over(button("close"));
    vi.advanceTimersByTime(1);
    expect(tip()?.textContent).toBe("Close");
    over(button("plain"));
    expect(button("close")).toHaveAttribute("aria-label", "Close tab");
  });

  it("goes away on a click and follows a title that changes", async () => {
    over(button("close"));
    vi.advanceTimersByTime(500);
    fireEvent.pointerDown(button("close"));
    expect(tip()).toBeNull();
    button("close").title = "Open";
    await Promise.resolve();
    expect(button("close")).not.toHaveAttribute("title");
    over(button("plain"));
    expect(button("close")).toHaveAttribute("title", "Open");
  });

  it("stays quiet for words already shown, the editor and touch", () => {
    for (const id of ["same", "code", "plain"]) {
      over(button(id));
      vi.advanceTimersByTime(500);
      expect(tip()).toBeNull();
    }
    expect(button("code")).toHaveAttribute("title", "Fold");
    fireEvent.pointerOver(button("bold"), { pointerType: "touch" });
    expect(button("bold")).toHaveAttribute("title");
  });

  it("tells a key from a remark", () => {
    expect(splitShortcut("Review (Cmd/Ctrl+Alt+R)").keys).toBe("Cmd/Ctrl+Alt+R");
    expect(splitShortcut("Close (Esc)")).toEqual({ name: "Close", keys: "Esc" });
    expect(splitShortcut("PDF builder (TeX)").keys).toBeNull();
    expect(splitShortcut("Mark as Resolved (Stage)").keys).toBeNull();
  });
});
