import { useMemo } from "react";
import { Scene } from "../../features/wallpaper/LiveWallpaper";
import { sceneOf } from "../../features/wallpaper/liveScenes";
import { chosenZone, placeOf } from "../../features/wallpaper/sky";
import earth from "../../features/wallpaper/pictures/earth.webp";

/** The Earth as it is now, behind the greeting and the first questions. */
export function HelloSky() {
  const zone = chosenZone.use();
  const place = useMemo(() => placeOf(zone), [zone]);
  const scene = sceneOf("earth");
  return (
    <div
      className="hello-sky"
      style={{ backgroundImage: `url("${earth}")` }}
      aria-hidden="true"
    >
      {scene ? <Scene scene={scene} dark place={place} /> : null}
    </div>
  );
}
