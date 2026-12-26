import { expect, it } from "vitest";
import { mars, noonOn, orbits, planetAt } from "./planets";

const on = (name: string, day: string) =>
  planetAt(orbits.find((each) => each.name === name)!, Date.parse(day)).direction;
const apart = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

it("has all nine, from the sun outwards", () => {
  expect(orbits.map(({ name }) => name).join(" ")).toBe(
    "Mercury Venus Earth Mars Jupiter Saturn Uranus Neptune Pluto",
  );
});

it("puts the Earth where spring begins", () => {
  // Directions are those of 2000; the axis of the Earth has moved 0.37° since.
  expect(apart(on("Earth", "2026-03-20T14:46Z"), 180 - 0.366)).toBeLessThan(0.05);
});

it.each([
  // Published days on which the Earth passes between the sun and a planet.
  ["Mars", "2025-01-16T02:39Z"],
  ["Jupiter", "2026-01-10T08:42Z"],
  ["Saturn", "2025-09-21T05:46Z"],
  ["Neptune", "2025-09-23T12:54Z"],
])("lines up the Earth with %s on the day it did", (name, day) => {
  expect(apart(on("Earth", day), on(name, day))).toBeLessThan(0.3);
});

it("knows the seasons of Mars", () => {
  // Its spring began on 12 November 2024: the sun stood over its equator.
  expect(Math.abs(noonOn(mars, Date.parse("2024-11-12T12:00Z")).latitude)).toBeLessThan(
    0.5,
  );
  // Midsummer in the north, 29 May 2025.
  expect(noonOn(mars, Date.parse("2025-05-29T12:00Z")).latitude).toBeCloseTo(25.2, 0);
});
