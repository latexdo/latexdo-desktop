import { expect, it } from "vitest";
import { liveScenes } from "./liveScenes";
import { placeOf } from "./sky";

const here = (place: ReturnType<typeof placeOf>) =>
  liveScenes.earth!.facts!(Date.UTC(2026, 11, 30), place).here;

it("marks the city of someone's sky on the Earth, and nothing without one", () => {
  const paris = placeOf("Europe/Paris");
  const [x, y, z, known] = here(paris);
  expect((Math.asin(z) * 180) / Math.PI).toBeCloseTo(paris.latitude, 5);
  expect((Math.atan2(y, x) * 180) / Math.PI).toBeCloseTo(paris.longitude, 5);
  expect(known).toBe(1);
  expect(here({ ...paris, city: "" })[3]).toBe(0);
});
