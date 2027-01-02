import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SetupSky } from "./SetupSky";
import { chosenZone, clockAt, placeOf } from "./sky";
import { minutesAt, skyTime, timeOf } from "./skyTime";
import { wallpaper } from "./wallpaper";

const morning = Date.parse("2027-01-01T06:36:00Z");
const line = () => screen.getByLabelText<HTMLInputElement>("Time of your sky");

beforeEach(() => {
  localStorage.clear();
  for (const value of [skyTime, chosenZone, wallpaper]) value.forget();
  chosenZone.set("Europe/Paris");
  vi.useFakeTimers({
    now: morning,
    toFake: ["Date", "performance", "setInterval", "clearInterval"],
  });
});
afterEach(() => vi.useRealTimers());

it("knows an hour of the day in another city", () => {
  const tokyo = placeOf("Asia/Tokyo");
  expect(minutesAt(morning, tokyo)).toBe(15 * 60 + 36);
  expect(clockAt(timeOf(20 * 60, tokyo, morning), tokyo)).toMatch(/20.00|08.00/);
  expect(timeOf(null, tokyo, morning)).toBe(morning);
});

it("shows where it is in the day, and ends at now", () => {
  render(<SetupSky dark />);
  act(() => vi.advanceTimersByTime(4_000));
  expect(Number(line().value)).toBeGreaterThan(690);
  expect(Number(line().value)).toBeLessThan(750);
  act(() => vi.advanceTimersByTime(6_000));
  expect(Number(line().value)).toBeCloseTo(7 * 60 + 36, -1);
  expect(screen.getByRole("button", { name: "Now" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

it("stays at the hour someone chose, until they go back to now", () => {
  const { unmount } = render(<SetupSky dark />);
  fireEvent.change(line(), { target: { value: "1080" } });
  act(() => vi.advanceTimersByTime(20_000));
  expect(line()).toHaveValue("1080");
  unmount();
  skyTime.forget();
  render(<SetupSky dark />);
  expect(line()).toHaveValue("1080");
  fireEvent.click(screen.getByRole("button", { name: "Now" }));
  expect(skyTime.get()).toBeNull();
});

it("chooses the wallpaper; one without a sky has no hour", () => {
  render(<SetupSky dark />);
  fireEvent.click(screen.getByRole("radio", { name: "Dunes" }));
  expect(wallpaper.get()).toBe("dunes");
  expect(screen.getByRole("img", { name: "Dunes" })).toBeVisible();
  expect(line().closest("[inert]")).not.toBeNull();
});
