import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { liveScenes, sceneOf } from "./liveScenes";
import {
  chosenZone,
  clockAt,
  computerPlace,
  moonAt,
  placeOf,
  places,
  sunAt,
  sunOverhead,
  sunTimes,
} from "./sky";
import { SkyPlace } from "./SkyPlace";

const at = (text: string) => Date.parse(text);
const paris = placeOf("Europe/Paris");
const minutes = (a: number | undefined, b: string) => Math.abs(a! - at(b)) / 60_000;

beforeEach(() => {
  localStorage.clear();
  chosenZone.forget();
});
afterEach(() => vi.restoreAllMocks());

it("knows when the sun rises and sets", () => {
  // From published tables, to the minute.
  const winter = sunTimes(at("2026-12-26T00:00Z"), paris);
  expect(minutes(winter.rise, "2026-12-26T07:43Z")).toBeLessThan(3);
  expect(minutes(winter.set, "2026-12-26T15:59Z")).toBeLessThan(3);
  // Midsummer in the far north: it does not set.
  const north = placeOf("Arctic/Longyearbyen");
  expect(sunTimes(at("2026-06-21T00:00Z"), north)).toEqual({});
});

it("puts the sun over the tropics at midsummer, and knows a full moon", () => {
  expect(sunOverhead(at("2026-06-21T12:00Z")).latitude).toBeCloseTo(23.4, 1);
  const full = moonAt(at("2026-12-24T01:28Z"), paris).phase;
  expect(Math.abs(full - 180)).toBeLessThan(3);
});

it("lets the sun cross the picture, the other way round in the south", () => {
  const across = (place: typeof paris, times: string[]) =>
    times.map((time) => sunAt(at(time), place));
  const [morning, noon, evening] = across(paris, [
    "2026-12-26T08:30Z",
    "2026-12-26T11:50Z",
    "2026-12-26T15:30Z",
  ]);
  expect(morning.x).toBeLessThan(0.3);
  expect(noon.x).toBeCloseTo(0.5, 1);
  expect(evening.x).toBeGreaterThan(0.7);
  expect(noon.y).toBeGreaterThan(morning.y);
  const [early, late] = across(placeOf("Australia/Sydney"), [
    "2026-12-25T20:00Z",
    "2026-12-26T07:00Z",
  ]);
  expect(early.x).toBeGreaterThan(late.x);
});

it("goes up into space when it is night for good", () => {
  const scene = (time: string) => sceneOf("today", at(time), paris);
  expect(scene("2026-12-26T22:00Z")).toBe(liveScenes.earth);
  expect(scene("2026-12-26T12:00Z")).not.toBe(liveScenes.earth);
  expect(sceneOf("ridge", 0, paris)).toBeUndefined();
});

it("finds the city from the clock of the computer, also by an old name", () => {
  const zone = (timeZone: string) =>
    vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue({
      timeZone,
    } as Intl.ResolvedDateTimeFormatOptions);
  zone("Asia/Calcutta");
  expect(computerPlace()).toMatchObject({ city: "Kolkata", latitude: 22.5 });
  zone("UTC");
  expect(computerPlace().city).toBe("");
  expect(places.length).toBeGreaterThan(400);
});

it("follows another city when one is chosen", () => {
  render(<SkyPlace />);
  fireEvent.change(screen.getByLabelText("City of your sky"), {
    target: { value: "Asia/Tokyo" },
  });
  chosenZone.forget();
  expect(placeOf(chosenZone.get()).city).toBe("Tokyo");
  expect(clockAt(at("2026-12-26T00:00Z"), placeOf("Asia/Tokyo"))).toMatch(/09.00/);
});
