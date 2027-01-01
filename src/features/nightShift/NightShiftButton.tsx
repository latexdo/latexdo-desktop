import { MoonStar, Sunrise } from "lucide-react";
import { openCards } from "./night";
import type { NightShift } from "./useNightShift";
import "./nightShift.css";

/** In the title bar: gives the night its work, and has the morning's report. */
export function NightShiftButton({ shift }: { shift: NightShift }) {
  const working = shift.night?.status === "working";
  const count = openCards(shift.night).length;
  const isMorning = !working && count > 0;
  const Icon = isMorning ? Sunrise : MoonStar;
  const label = working
    ? "Night Shift: working"
    : isMorning
      ? `Night Shift: ${count} to go through`
      : "Night Shift";
  return (
    <button
      type="button"
      className="night-shift-button"
      data-working={working || undefined}
      aria-pressed={shift.open}
      aria-label={label}
      title={working || isMorning ? label : "Work on the paper while you sleep"}
      onClick={() => shift.setOpen(!shift.open)}
    >
      <Icon size={15} strokeWidth={1.8} aria-hidden="true" />
      <span>{isMorning ? "Good morning" : "Night Shift"}</span>
      {count ? <b aria-hidden="true">{count}</b> : null}
    </button>
  );
}
