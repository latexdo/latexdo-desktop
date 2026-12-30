import { saved } from "../wellbeing/saved";

export const speeds = [
  { times: 0, name: "Still" },
  { times: 0.5, name: "Slow" },
  { times: 1, name: "Normal" },
  { times: 2.5, name: "Fast" },
  { times: 6, name: "Very fast" },
] as const;

/** How many times faster than real the moving wallpapers go; the sun keeps its time. */
export const wallpaperSpeed = saved<number>("latexdo.wallpaper.speed", (stored) =>
  speeds.some(({ times }) => times === stored) ? (stored as number) : 1,
);
