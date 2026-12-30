import { Rabbit, Turtle } from "lucide-react";
import { speeds, wallpaperSpeed } from "./speed";

/** How fast the moving ones move, seen at once behind the settings. */
export function WallpaperSpeed() {
  const speed = wallpaperSpeed.use();
  const at = speeds.findIndex(({ times }) => times === speed);
  const { name } = speeds[at];
  return (
    <div className="wallpaper-speed" title="Speed">
      <Turtle size={18} aria-hidden="true" />
      <input
        type="range"
        min={0}
        max={speeds.length - 1}
        step={1}
        value={at}
        aria-label="Wallpaper speed"
        aria-valuetext={name}
        onChange={(event) =>
          wallpaperSpeed.set(speeds[Number(event.target.value)].times)
        }
      />
      <Rabbit size={18} aria-hidden="true" />
      <span aria-hidden="true">{name}</span>
    </div>
  );
}
