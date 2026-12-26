import { Moon, Sun } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { clockText } from "./dayTime";
import { changeWellbeing, wellbeingSettings } from "./wellbeingSettings";

type End = "eveningFrom" | "morningFrom";
const names: Record<End, string> = {
  eveningFrom: "Dark from",
  morningFrom: "Light from",
};
const icons = { eveningFrom: Moon, morningFrom: Sun };

const middle = 120;
const ring = 92;
const step = 0.25;

/** Midnight is at the top, noon at the bottom: the day once around. */
const place = (hour: number, radius: number) => {
  const angle = (hour / 24) * 2 * Math.PI;
  return {
    x: middle + Math.sin(angle) * radius,
    y: middle - Math.cos(angle) * radius,
  };
};
const around = (hour: number) => ((hour % 24) + 24) % 24;

function darkArc(from: number, to: number): string {
  const [start, end] = [place(from, ring), place(to, ring)];
  const long = around(to - from) > 12 ? 1 : 0;
  return `M ${start.x} ${start.y} A ${ring} ${ring} 0 ${long} 1 ${end.x} ${end.y}`;
}

/** A clock of 24 hours whose dark part is pulled by its two ends. */
export function EveningClock() {
  const settings = wellbeingSettings.use();
  const { eveningFrom, morningFrom } = settings;
  const face = useRef<SVGSVGElement>(null);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  const set = (end: End, hour: number) => {
    const next = around(hour);
    const other = settings[end === "eveningFrom" ? "morningFrom" : "eveningFrom"];
    if (Number.isFinite(next) && Math.abs(next - other) > 0.001)
      changeWellbeing({ [end]: next });
  };
  const pull = (end: End, event: React.PointerEvent) => {
    const box = face.current!.getBoundingClientRect();
    const x = event.clientX - box.left - box.width / 2;
    const y = event.clientY - box.top - box.height / 2;
    const hour = (Math.atan2(x, -y) / (2 * Math.PI)) * 24;
    set(end, Math.round(around(hour) / step) * step);
  };

  const hand = now.getHours() + now.getMinutes() / 60;
  const tip = place(hand, 58);
  const dark = around(morningFrom - eveningFrom);
  const hours = Math.floor(dark + 0.001);
  const minutes = Math.round((dark - hours) * 60);

  return (
    <div className="settings-row evening-clock">
      <svg
        ref={face}
        viewBox="0 0 240 240"
        role="group"
        aria-label={`Dark from ${clockText(eveningFrom)} to ${clockText(morningFrom)}`}
      >
        <circle className="evening-clock-track" cx={middle} cy={middle} r={ring} />
        <path className="evening-clock-dark" d={darkArc(eveningFrom, morningFrom)} />
        {Array.from({ length: 48 }, (_, index) => {
          const hour = index / 2;
          const outer = place(hour, 72);
          const inner = place(hour, hour % 6 === 0 ? 64 : hour % 1 === 0 ? 67 : 70);
          return (
            <line
              key={index}
              className={hour % 6 === 0 ? "is-quarter" : undefined}
              x1={outer.x}
              y1={outer.y}
              x2={inner.x}
              y2={inner.y}
            />
          );
        })}
        {[0, 6, 12, 18].map((hour) => {
          const { x, y } = place(hour, 50);
          return (
            <text key={hour} x={x} y={y} aria-hidden="true">
              {hour}
            </text>
          );
        })}
        <line
          className="evening-clock-hand"
          x1={middle}
          y1={middle}
          x2={tip.x}
          y2={tip.y}
        />
        <circle className="evening-clock-pin" cx={middle} cy={middle} r={4} />
        {(["eveningFrom", "morningFrom"] as const).map((end) => {
          const { x, y } = place(settings[end], ring);
          const Icon = icons[end];
          return (
            <g
              key={end}
              className="evening-clock-end"
              role="slider"
              tabIndex={0}
              aria-label={names[end]}
              aria-valuemin={0}
              aria-valuemax={24}
              aria-valuenow={settings[end]}
              aria-valuetext={clockText(settings[end])}
              onPointerDown={(event) => {
                event.currentTarget.setPointerCapture?.(event.pointerId);
              }}
              onPointerMove={(event) => {
                if (event.buttons & 1) pull(end, event);
              }}
              onKeyDown={(event) => {
                const by = {
                  ArrowRight: step,
                  ArrowUp: step,
                  ArrowLeft: -step,
                  ArrowDown: -step,
                }[event.key];
                if (!by) return;
                event.preventDefault();
                set(end, settings[end] + by);
              }}
            >
              <circle cx={x} cy={y} r={15} />
              <Icon x={x - 8} y={y - 8} size={16} aria-hidden="true" />
            </g>
          );
        })}
      </svg>
      <div className="evening-clock-times">
        {(["eveningFrom", "morningFrom"] as const).map((end) => {
          const Icon = icons[end];
          return (
            <label key={end}>
              <Icon size={15} aria-hidden="true" />
              <span>{end === "eveningFrom" ? "Dark" : "Light"}</span>
              <input
                type="time"
                aria-label={`${names[end]}, time`}
                value={clockText(settings[end])}
                onChange={(event) => {
                  const [hour, minute] = event.target.value.split(":").map(Number);
                  if (hour !== undefined && minute !== undefined)
                    set(end, hour + minute / 60);
                }}
              />
            </label>
          );
        })}
        <small>
          {hours} h{minutes ? ` ${String(minutes).padStart(2, "0")}` : ""} of dark
        </small>
      </div>
    </div>
  );
}
