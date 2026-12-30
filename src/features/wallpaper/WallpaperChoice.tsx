import { Ban, ImagePlus, LoaderCircle, Play, X } from "lucide-react";
import { useRef, useState } from "react";
import { hasPlace, moves } from "./liveScenes";
import {
  keepAsWallpaper,
  removeOwnWallpaper,
  useOwnWallpaper,
  wallpaper,
  wallpapers,
  type WallpaperId,
} from "./wallpaper";
import { SkyPlace } from "./SkyPlace";
import { WallpaperSpeed } from "./WallpaperSpeed";
import "./wallpaper.css";

export function WallpaperChoice() {
  const chosen = wallpaper.use();
  const own = useOwnWallpaper();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const tell = (error: unknown) =>
    setProblem(error instanceof Error ? error.message : "That did not work.");

  const add = async (file: File) => {
    setBusy(true);
    setProblem("");
    try {
      await keepAsWallpaper(file);
    } catch (error) {
      tell(error);
    } finally {
      setBusy(false);
    }
  };
  const picture = (id: WallpaperId, name: string, url: string | null) => (
    <button
      key={id}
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

  return (
    <>
      <div className="wallpapers" role="radiogroup" aria-label="Wallpaper">
        {picture("", "No wallpaper", null)}
        {wallpapers.map(({ id, name, url }) => picture(id, name, url))}
        {own ? (
          <span className="wallpaper-own">
            {picture("own", "My picture", own)}
            <button
              type="button"
              className="wallpaper-remove"
              aria-label="Remove my picture"
              title="Remove"
              onClick={() => void removeOwnWallpaper().catch(tell)}
            >
              <X size={12} aria-hidden="true" />
            </button>
          </span>
        ) : null}
        <button
          type="button"
          className="wallpaper"
          aria-label={own ? "Choose another picture" : "Choose my own picture"}
          title={own ? "Another picture" : "My own picture"}
          disabled={busy}
          onClick={() => input.current?.click()}
        >
          {busy ? (
            <LoaderCircle className="spin" size={20} />
          ) : (
            <ImagePlus size={20} aria-hidden="true" />
          )}
        </button>
      </div>
      {moves(chosen) ? <WallpaperSpeed /> : null}
      {hasPlace(chosen) ? <SkyPlace /> : null}
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/avif,image/gif"
        hidden
        aria-label="Choose a picture"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void add(file);
        }}
      />
      {problem ? (
        <p className="settings-hint compact" role="alert">
          {problem}
        </p>
      ) : null}
    </>
  );
}
