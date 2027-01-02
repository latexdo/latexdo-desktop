import { Moon, Sun } from "lucide-react";
import { useMemo, type CSSProperties } from "react";
import { clockAt, sunHeight, type Place } from "./sky";
import { minutesAt, minutesInDay, skyTime, timeOf } from "./skyTime";

const night = [24, 30, 66];
const dusk = [233, 142, 92];
const noon = [122, 184, 242];
const mix = (from: number[], to: number[], part: number) =>
  `rgb(${from.map((value, i) => Math.round(value + (to[i]! - value) * part)).join(" ")})`;

/** The colour of the sky, by how high the sun stands. */
const colourAt = (height: number) =>
  height < -12
    ? mix(night, night, 0)
    : height < 0
      ? mix(night, dusk, (height + 12) / 12)
      : mix(dusk, noon, Math.min(1, height / 12));

/**
 * The day as a line, from midnight to midnight, and where in it the sky above
 * is. It can be taken to another hour, and stays there.
 */
export function DayLine({
  place,
  shown,
  onChange = skyTime.set,
}: {
  place: Place;
  /** What is in the picture, while that is not what was chosen. */
  shown?: number;
  onChange?: (minutes: number | null) => void;
}) {
  const chosen = skyTime.use();
  const now = minutesAt(Date.now(), place);
  const minutes = shown ?? chosen ?? now;
  const day = useMemo(() => {
    const stops = Array.from({ length: 49 }, (_, i) =>
      colourAt(sunHeight(timeOf(i * 30, place), place)),
    );
    return `linear-gradient(to right, ${stops.join(", ")})`;
  }, [place]);
  const time = timeOf(minutes, place);
  const Icon = sunHeight(time, place) > -0.8 ? Sun : Moon;
  const at = (value: number) =>
    ({ "--at": value / (minutesInDay - 1) }) as CSSProperties;

  return (
    <div className="sky-time">
      <div className="sky-time-day" style={{ backgroundImage: day }}>
        <i className="sky-time-now" style={at(now)} title="Now" />
        <span className="sky-time-sun" style={at(minutes)}>
          <Icon size={15} strokeWidth={2.2} aria-hidden="true" />
        </span>
        <input
          type="range"
          min={0}
          max={minutesInDay - 1}
          step={5}
          value={minutes}
          aria-label="Time of your sky"
          aria-valuetext={clockAt(time, place)}
          onChange={(event) => onChange(Number(event.target.value))}
        />
      </div>
      <button
        type="button"
        aria-pressed={chosen === null && Math.abs(minutes - now) < 1}
        title="Follow the clock"
        onClick={() => onChange(null)}
      >
        Now
      </button>
    </div>
  );
}
