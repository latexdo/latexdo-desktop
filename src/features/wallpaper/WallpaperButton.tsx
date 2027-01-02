import { Ban, Play } from "lucide-react";
import { moves } from "./liveScenes";
import { wallpaper, type WallpaperId } from "./wallpaper";

export function WallpaperButton({
  id,
  name,
  url,
}: {
  id: WallpaperId;
  name: string;
  url: string | null;
}) {
  const chosen = wallpaper.use();
  return (
    <button
      type="button"
      role="radio"
      aria-checked={chosen === id}
      aria-label={name}
      title={moves(id) ? `${name}, moving` : name}
      className="wallpaper"
      style={url ? { backgroundImage: `url("${url}")` } : undefined}
      onClick={() => wallpaper.set(id)}
    >
      {url ? null : <Ban size={18} aria-hidden="true" />}
      {moves(id) ? (
        <span className="wallpaper-moves">
          <Play size={9} fill="currentColor" aria-hidden="true" />
        </span>
      ) : null}
    </button>
  );
}
