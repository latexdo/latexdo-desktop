import { useEffect, useMemo, useRef, useState } from "react";
import { Scene } from "./LiveWallpaper";
import { hasPlace, sceneOf } from "./liveScenes";
import { SkyPlace } from "./SkyPlace";
import { DayLine } from "./DayLine";
import { chosenZone, clockAt, placeOf } from "./sky";
import { minutesAt, minutesInDay, skyTime, timeOf } from "./skyTime";
import { useWallpaper, wallpaper, wallpapers } from "./wallpaper";
import { WallpaperButton } from "./WallpaperButton";
import "./wallpaper.css";

/** One day in a few seconds, and then back to the sky of now. */
const dayTime = 8_000;
const backTime = 1_200;
const smooth = (part: number) => part * part * (3 - 2 * part);

const still = () =>
  document.documentElement.hasAttribute("data-reduce-motion") ||
  Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

/** The wallpaper, chosen where it is seen, and the hour of its sky. */
export function SetupSky({ dark }: { dark: boolean }) {
  const chosen = wallpaper.use();
  const picture = useWallpaper();
  const scene = sceneOf(chosen);
  const withSky = hasPlace(chosen);
  const zone = chosenZone.use();
  const place = useMemo(() => placeOf(zone), [zone]);
  const hour = skyTime.use();
  // How long the day has been shown; null once it is over, or was taken over.
  const began = useRef(performance.now());
  const [playing, setPlaying] = useState(() => hour === null && !still());
  const [, tick] = useState(0);

  const minutes = () => {
    const now = minutesAt(Date.now(), place);
    if (!playing) return hour ?? now;
    const passed = performance.now() - began.current;
    const last = minutesInDay - 1;
    if (passed < dayTime) return (passed / dayTime) * last;
    return last + (now - last) * smooth(Math.min(1, (passed - dayTime) / backTime));
  };
  useEffect(() => {
    if (!withSky) return;
    const timer = window.setInterval(
      () => {
        if (performance.now() - began.current > dayTime + backTime) setPlaying(false);
        tick((count) => count + 1);
      },
      playing ? 50 : 10_000,
    );
    return () => window.clearInterval(timer);
  }, [playing, withSky]);

  const clock = () => timeOf(minutes(), place);
  const shown = minutes();
  return (
    <div className="ai-wizard-section setup-personalize setup-sky">
      <h2 id="ai-wizard-title">Wallpaper</h2>
      <div
        className="setup-sky-window"
        role="img"
        aria-label={wallpapers.find(({ id }) => id === chosen)?.name ?? "No wallpaper"}
        style={picture ? { backgroundImage: `url("${picture}")` } : undefined}
        data-empty={!picture || undefined}
      >
        {scene ? (
          <Scene
            key={scene.program}
            scene={scene}
            dark={dark}
            place={place}
            clock={clock}
          />
        ) : null}
        {withSky ? <time>{clockAt(timeOf(shown, place), place)}</time> : null}
      </div>
      {/* Kept in its place, so that the pictures below do not jump. */}
      <div className="setup-sky-when" inert={!withSky} data-off={!withSky || undefined}>
        <DayLine
          place={place}
          shown={shown}
          onChange={(minutes) => {
            setPlaying(false);
            skyTime.set(minutes);
          }}
        />
        <SkyPlace />
      </div>
      <div className="wallpapers" role="radiogroup" aria-label="Wallpaper">
        {wallpapers.map(({ id, name, url }) => (
          <WallpaperButton key={id} id={id} name={name} url={url} />
        ))}
        <WallpaperButton id="" name="No wallpaper" url={null} />
      </div>
    </div>
  );
}
