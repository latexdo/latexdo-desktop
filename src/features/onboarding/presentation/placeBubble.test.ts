import { expect, it } from "vitest";
import { placeBubble } from "./placeBubble";

const bubble = { width: 280, height: 140 };
const screen = { width: 1200, height: 800 };
const at = (left: number, top: number, width: number, height: number) =>
  placeBubble({ left, top, width, height }, bubble, screen);

it("stands next to what it talks about, where there is room", () => {
  expect(at(500, 100, 40, 30)).toEqual({
    side: "below",
    top: 146,
    left: 380,
    arrow: 140,
  });
  expect(at(500, 740, 40, 30)).toMatchObject({ side: "above", top: 584 });
  expect(at(0, 40, 400, 750)).toMatchObject({ side: "right", left: 416, top: 345 });
  expect(at(800, 40, 400, 750)).toMatchObject({ side: "left", left: 504 });
});

it("stays in the window, with its arrow still on the target", () => {
  expect(at(1150, 100, 40, 30)).toMatchObject({ left: 908, arrow: 258 });
  expect(at(0, 100, 10, 30)).toMatchObject({ left: 12, arrow: 22 });
});

it("goes inside what fills the window, and in the middle without a target", () => {
  expect(at(0, 0, 1200, 800)).toMatchObject({ side: "inside", top: 628, left: 460 });
  expect(placeBubble(null, bubble, screen)).toMatchObject({
    side: "alone",
    top: 330,
    left: 460,
  });
});
