import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { toggleFullScreen, useFullScreen } from "../features/layout/fullScreen";
import { CodePanelHandle } from "./CodePanelHandle";
import { CompilingScene, compilingStep } from "./CompilingScene";

beforeEach(() => window.localStorage.clear());
afterEach(() => vi.useRealTimers());

const scene = (progress: number, compiling: boolean, more = {}) => (
  <CompilingScene
    progress={progress}
    compiling={compiling}
    hasPdf
    background={false}
    {...more}
  />
);
const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

it("covers the PDF until the logo is full, the first time and after", () => {
  vi.useFakeTimers();
  const { rerender } = render(scene(100, false));
  expect(screen.queryByRole("status")).toBeNull();
  for (const hasPdf of [false, true]) {
    rerender(scene(40, true, { hasPdf }));
    expect(screen.getByRole("status")).toHaveTextContent(compilingStep(40));
    // The PDF arrives just before the compile is over.
    rerender(scene(100, true));
    expect(screen.getByRole("status")).toHaveTextContent("Making your PDF");
    rerender(scene(100, false));
    expect(screen.getByText("Your PDF is ready")).toBeVisible();
    // 0.6 s to the top, then it fades.
    wait(800);
    expect(screen.getByText("Your PDF is ready")).toBeVisible();
    wait(400);
    expect(screen.queryByText("Your PDF is ready")).toBeNull();
  }
  expect(compilingStep(100)).not.toBe(compilingStep(0));
});

it("shows nothing over a PDF for a compile that started by itself", () => {
  vi.useFakeTimers();
  const { rerender } = render(scene(40, true, { background: true }));
  expect(screen.queryByRole("status")).toBeNull();
  rerender(scene(100, false, { background: true }));
  expect(screen.queryByText("Your PDF is ready")).toBeNull();
  rerender(scene(40, true, { background: true, hasPdf: false }));
  expect(screen.getByRole("status")).toBeVisible();
});

it("gives the old PDF back at once after a failed compile", () => {
  vi.useFakeTimers();
  const { rerender } = render(scene(40, true));
  rerender(scene(92, false));
  expect(screen.queryByText(/your PDF/i)).toBeNull();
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
