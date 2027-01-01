import { ImagePlus, LoaderCircle, X } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { hasPlace, moves } from "./liveScenes";
import {
  keepAsWallpaper,
  removeOwnWallpaper,
  useOwnWallpaper,
  wallpaper,
  wallpapers,
} from "./wallpaper";
import { SkyPlace } from "./SkyPlace";
import { DayLine } from "./DayLine";
import { chosenZone, placeOf } from "./sky";
import { WallpaperButton } from "./WallpaperButton";
import { WallpaperSpeed } from "./WallpaperSpeed";
import "./wallpaper.css";

export function WallpaperChoice() {
  const chosen = wallpaper.use();
  const own = useOwnWallpaper();
  const zone = chosenZone.use();
  const place = useMemo(() => placeOf(zone), [zone]);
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
  return (
    <>
      <div className="wallpapers" role="radiogroup" aria-label="Wallpaper">
        <WallpaperButton id="" name="No wallpaper" url={null} />
        {wallpapers.map(({ id, name, url }) => (
          <WallpaperButton key={id} id={id} name={name} url={url} />
        ))}
        {own ? (
          <span className="wallpaper-own">
            <WallpaperButton id="own" name="My picture" url={own} />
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
      {hasPlace(chosen) ? (
        <>
          <DayLine place={place} />
          <SkyPlace />
        </>
      ) : null}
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
