import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useWallpaper, wallpaper, wallpapers } from "./wallpaper";
import { LiveWallpaper } from "./LiveWallpaper";
import { WallpaperChoice } from "./WallpaperChoice";
import { wallpaperSpeed } from "./speed";

const Behind = () => <output>{useWallpaper() ?? "none"}</output>;
beforeEach(() => {
  localStorage.clear();
  wallpaper.forget();
  wallpaperSpeed.forget();
});
afterEach(cleanup);

it("starts with a moving one, shows each, and goes back to none", () => {
  render(
    <>
      <Behind />
      <WallpaperChoice />
    </>,
  );
  const behind = screen.getByRole("status");
  expect(behind.textContent).toBe(wallpapers[0].url);
  for (const { name, url } of wallpapers) {
    fireEvent.click(screen.getByRole("radio", { name }));
    expect(behind.textContent).toBe(url);
    expect(screen.getAllByRole("radio", { checked: true })).toHaveLength(1);
  }
  fireEvent.click(screen.getByRole("radio", { name: "No wallpaper" }));
  expect(behind.textContent).toBe("none");
});

it("remembers the choice, and ignores one it does not know", () => {
  wallpaper.set("dunes");
  wallpaper.forget();
  expect(wallpaper.get()).toBe("dunes");
  localStorage.setItem("latexdo.wallpaper.v2", JSON.stringify("gone"));
  wallpaper.forget();
  expect(wallpaper.get()).toBe("today");
  // To have none is a choice too.
  wallpaper.set("");
  wallpaper.forget();
  expect(wallpaper.get()).toBe("");
});

it("says so when a file is no picture, and keeps the wallpaper", async () => {
  wallpaper.set("waves");
  render(<WallpaperChoice />);
  await act(async () => {
    fireEvent.change(screen.getByLabelText("Choose a picture"), {
      target: { files: [new File(["words"], "a.txt")] },
    });
  });
  expect((await screen.findByRole("alert")).textContent).toMatch(/cannot be read/);
  expect(wallpaper.get()).toBe("waves");
});

it("moves while someone is there, and rests when they look elsewhere", () => {
  const drawArrays = vi.fn();
  const gl = new Proxy(
    { drawArrays, getProgramParameter: () => true },
    { get: (own, name) => own[name as keyof typeof own] ?? (() => ({})) },
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(gl as never);
  const focused = vi.spyOn(document, "hasFocus").mockReturnValue(true);
  vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] });
  try {
    const { unmount } = render(<LiveWallpaper dark />);
    vi.advanceTimersByTime(1000);
    // Not more often than is seen.
    expect(drawArrays.mock.calls.length).toBeGreaterThan(15);
    expect(drawArrays.mock.calls.length).toBeLessThan(35);
    focused.mockReturnValue(false);
    fireEvent.blur(window);
    drawArrays.mockClear();
    vi.advanceTimersByTime(1000);
    expect(drawArrays).not.toHaveBeenCalled();
    unmount();
    expect(document.querySelector(".live-wallpaper")).toBeNull();
  } finally {
    vi.useRealTimers();
    vi.restoreAllMocks();
  }
});

it.each([
  [1512, 2, 3024],
  [1512, 1, 1512],
  [3000, 2, 3840],
])("is as sharp as the screen, up to 4K: %i at %i", (across, ratio, width) => {
  const gl = new Proxy({}, { get: () => () => ({}) });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(gl as never);
  vi.spyOn(HTMLCanvasElement.prototype, "clientWidth", "get").mockReturnValue(across);
  vi.stubGlobal("devicePixelRatio", ratio);
  try {
    render(<LiveWallpaper dark />);
    expect(document.querySelector("canvas")!.width).toBe(width);
  } finally {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  }
});

it("goes as fast as someone likes, or stands still", () => {
  const drawArrays = vi.fn();
  const times: number[] = [];
  const gl = new Proxy(
    {
      drawArrays,
      getProgramParameter: () => true,
      getUniformLocation: (_program: unknown, name: string) => name,
      uniform1f: (name: string, value: number) => {
        if (name === "time") times.push(value);
      },
    },
    { get: (own, name) => own[name as keyof typeof own] ?? (() => ({})) },
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(gl as never);
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] });
  try {
    wallpaper.set("waves");
    render(
      <>
        <LiveWallpaper dark />
        <WallpaperChoice />
      </>,
    );
    const slider = screen.getByRole("slider", { name: "Wallpaper speed" });
    const moved = (step: number) => {
      fireEvent.change(slider, { target: { value: String(step) } });
      vi.advanceTimersByTime(200);
      times.length = 0;
      vi.advanceTimersByTime(2000);
      return times.length ? times.at(-1)! - times[0] : 0;
    };
    const normal = moved(2);
    expect(normal).toBeGreaterThan(1.5);
    expect(moved(4) / normal).toBeCloseTo(6, 0);
    expect(moved(1) / normal).toBeCloseTo(0.5, 1);
    expect(slider).toHaveAttribute("aria-valuetext", "Slow");
    drawArrays.mockClear();
    expect(moved(0)).toBe(0);
    expect(drawArrays.mock.calls.length).toBeLessThan(2);
    expect(moved(2)).toBeGreaterThan(1.5);
    // It is remembered, and only asked for one that moves.
    moved(3);
    wallpaperSpeed.forget();
    expect(wallpaperSpeed.get()).toBe(2.5);
    fireEvent.click(screen.getByRole("radio", { name: "Dunes" }));
    expect(screen.queryByRole("slider")).toBeNull();
  } finally {
    vi.useRealTimers();
    vi.restoreAllMocks();
  }
});

it("shows the still picture where nothing can move", () => {
  render(<LiveWallpaper dark={false} />);
  const behind = document.querySelector<HTMLElement>(".live-wallpaper")!;
  expect(behind.style.backgroundImage).toContain(wallpapers[0].url);
  expect(behind.querySelector("canvas")).toBeNull();
});

it("keeps a picture of one's own from before there was a sky", () => {
  localStorage.setItem("latexdo.wallpaper.v1", JSON.stringify("own"));
  wallpaper.forget();
  expect(wallpaper.get()).toBe("own");
});
