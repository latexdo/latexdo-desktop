import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { toggleFullScreen, useFullScreen } from "../features/layout/fullScreen";
import { CodePanelHandle } from "./CodePanelHandle";
import { CompilingScene, compilingStep } from "./CompilingScene";

beforeEach(() => window.localStorage.clear());
afterEach(() => vi.useRealTimers());

it("cooks at once without a PDF, and only for long compiles over one", () => {
  vi.useFakeTimers();
  const { unmount } = render(<CompilingScene progress={40} compact={false} />);
  expect(screen.getByRole("status")).toHaveTextContent(compilingStep(40));
  unmount();
  render(<CompilingScene progress={0} compact />);
  expect(screen.queryByRole("status")).toBeNull();
  act(() => void vi.advanceTimersByTime(800));
  expect(screen.getByRole("status")).toBeVisible();
  expect(compilingStep(100)).not.toBe(compilingStep(0));
});

it("resizes the code beside a canvas with the keyboard and remembers it", () => {
  const { container, unmount } = render(
    <div>
      <CodePanelHandle />
    </div>,
  );
  const root = container.firstElementChild as HTMLElement;
  Object.defineProperty(root, "clientWidth", { value: 1200 });
  const width = () => root.style.getPropertyValue("--code-panel-width");
  const handle = screen.getByRole("separator");
  expect(width()).toBe("380px");
  fireEvent.keyDown(handle, { key: "ArrowLeft" });
  expect(width()).toBe("396px");
  for (let i = 0; i < 40; i += 1)
    fireEvent.keyDown(handle, { key: "ArrowLeft", shiftKey: true });
  expect(width()).toBe("940px");
  unmount();
  render(<CodePanelHandle />);
  expect(screen.getByRole("separator")).toHaveAttribute("aria-valuenow", "940");
  const again = screen.getByRole("separator");
  Object.defineProperty(again.parentElement!, "clientWidth", { value: 1200 });
  fireEvent.doubleClick(again);
  expect(screen.getByRole("separator")).toHaveAttribute("aria-valuenow", "380");
});

it("enters and leaves the full screen, and accepts a refusal", async () => {
  let shown: Element | null = null;
  Object.defineProperty(document, "fullscreenElement", {
    configurable: true,
    get: () => shown,
  });
  document.exitFullscreen = vi.fn(async () => void (shown = null));
  const element = document.createElement("div");
  element.requestFullscreen = vi.fn(async () => void (shown = element));
  const { result } = renderHook(useFullScreen);
  await toggleFullScreen(element);
  act(() => void document.dispatchEvent(new Event("fullscreenchange")));
  expect(result.current).toBe(true);
  await toggleFullScreen(element);
  act(() => void document.dispatchEvent(new Event("fullscreenchange")));
  expect(result.current).toBe(false);
  element.requestFullscreen = vi.fn().mockRejectedValue(new Error("no"));
  await expect(toggleFullScreen(element)).resolves.toBeUndefined();
});
