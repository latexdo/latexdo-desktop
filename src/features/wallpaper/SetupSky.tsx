import { useEffect, useMemo, useRef, useState } from "react";
import { Scene } from "./LiveWallpaper";
import { sceneOf } from "./liveScenes";
import { SkyPlace } from "./SkyPlace";
import { chosenZone, clockAt, placeOf } from "./sky";
import "./wallpaper.css";

const day = 86_400_000;
const showTime = 10_000;

/** One day in a few seconds, which ends at the sky of now. */
export function SetupSky({ dark }: { dark: boolean }) {
  const zone = chosenZone.use();
  const place = useMemo(() => placeOf(zone), [zone]);
  const began = useRef(performance.now());
  const [time, setTime] = useState(Date.now);
  const clock = () => {
    const part = Math.min(1, (performance.now() - began.current) / showTime);
    const slowing = 1 - (1 - part) ** 1.25;
    return Date.now() - day * (1 - slowing);
  };
  const latest = useRef(clock);
  latest.current = clock;
  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches)
      began.current = -Infinity;
    began.current = Math.min(began.current, performance.now());
    const timer = window.setInterval(() => setTime(latest.current()), 100);
    return () => window.clearInterval(timer);
  }, [place]);
  const scene = sceneOf("today", time, place);
  return (
    <div className="ai-wizard-section setup-personalize setup-sky">
      <h2 id="ai-wizard-title">Your sky</h2>
      <div className="setup-sky-window" role="img" aria-label="The sky where you are">
        {scene ? (
          <Scene
            key={scene.program}
            scene={scene}
            dark={dark}
            place={place}
            clock={clock}
          />
        ) : null}
        <time>{clockAt(time, place)}</time>
      </div>
      <SkyPlace />
    </div>
  );
}
