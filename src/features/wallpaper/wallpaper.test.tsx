import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it } from "vitest";
import { useWallpaper, wallpaper, wallpapers } from "./wallpaper";
import { WallpaperChoice } from "./WallpaperChoice";

const Behind = () => <output>{useWallpaper() ?? "none"}</output>;
beforeEach(() => {
  localStorage.clear();
  wallpaper.forget();
});
afterEach(cleanup);

it("has none until one is chosen, shows each, and goes back to none", () => {
  render(
    <>
      <Behind />
      <WallpaperChoice />
    </>,
  );
  const behind = screen.getByRole("status");
  expect(behind.textContent).toBe("none");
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
  localStorage.setItem("latexdo.wallpaper.v1", JSON.stringify("gone"));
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
