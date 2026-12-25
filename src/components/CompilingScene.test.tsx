import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { toggleFullScreen, useFullScreen } from "../features/layout/fullScreen";
import { CodePanelHandle } from "./CodePanelHandle";
import { CompilingScene, compilingStep } from "./CompilingScene";

beforeEach(() => window.localStorage.clear());
afterEach(() => vi.useRealTimers());

const scene = (progress: number, compiling: boolean, hasPdf = true) => (
  <CompilingScene progress={progress} compiling={compiling} hasPdf={hasPdf} />
);
const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

it("fills the empty preview at once, and leaves when the first PDF is there", () => {
  vi.useFakeTimers();
  const { rerender } = render(scene(40, true, false));
  const status = screen.getByRole("status");
  expect(status).toHaveTextContent(compilingStep(40));
  expect(status).not.toHaveClass("is-compact");
  // The PDF arrives just before the compile is over.
  rerender(scene(100, true));
  rerender(scene(100, false));
  expect(status).toHaveTextContent("Your PDF is ready");
  expect(status).not.toHaveClass("is-compact");
  wait(800);
  expect(screen.queryByRole("status")).toBeNull();
  expect(compilingStep(100)).not.toBe(compilingStep(0));
});

it("shows a card over a PDF for a long compile, and says when it is ready", () => {
  vi.useFakeTimers();
  const { rerender } = render(scene(100, false));
  expect(screen.queryByRole("status")).toBeNull();
  rerender(scene(20, true));
  expect(screen.queryByRole("status")).toBeNull();
  wait(800);
  expect(screen.getByRole("status")).toHaveClass("is-compact");
  expect(screen.getByRole("status")).toHaveTextContent("Making your PDF");
  rerender(scene(100, false));
  expect(screen.getByRole("status")).toHaveTextContent("Your PDF is ready");
  rerender(scene(0, true));
  expect(screen.getByRole("status")).toHaveTextContent("Making your PDF");
  rerender(scene(100, false));
  wait(1600);
  expect(screen.queryByRole("status")).toBeNull();
});

it("claims nothing for a failed or a very short compile", () => {
  vi.useFakeTimers();
  const { rerender } = render(scene(0, true));
  wait(300);
  rerender(scene(100, false));
  expect(screen.queryByRole("status")).toBeNull();
  rerender(scene(40, true));
  wait(800);
  rerender(scene(92, false));
  expect(screen.queryByRole("status")).toBeNull();
  rerender(scene(40, true, false));
  rerender(scene(92, false, false));
  expect(screen.queryByRole("status")).toBeNull();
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
