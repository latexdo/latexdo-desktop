import { useState } from "react";
import { uiLocale } from "../../uiLocale";
import { howLong } from "../wellbeing/workClock";
import type { ChartDay } from "./days";

export type Measure = "work" | "words";

export const amountText = (measure: Measure, value: number) =>
  measure === "words"
    ? `${value.toLocaleString(uiLocale())} ${value === 1 ? "word" : "words"}`
    : value
      ? howLong(value)
      : "0 min";

/** A round number a little above the tallest bar. */
function topOf(measure: Measure, most: number): number {
  const unit = measure === "work" ? 3_600_000 : 1;
  const steps = [0.5, 1, 2, 4, 6, 8, 12, 16, 24];
  if (measure === "work")
    return (steps.find((step) => step * unit >= most) ?? 24) * unit;
  const size = 10 ** Math.floor(Math.log10(Math.max(most, 10)));
  return [1, 2, 5, 10].map((step) => step * size).find((step) => step >= most)!;
}

/** One bar a day; the day under the pointer says its number. */
export function DaysChart({ days, measure }: { days: ChartDay[]; measure: Measure }) {
  const [over, setOver] = useState<number | null>(null);
  const top = topOf(measure, Math.max(...days.map((day) => day[measure])));
  const long = days.length > 10;
  const name = (day: ChartDay) =>
    day.date.toLocaleDateString(uiLocale(), {
      weekday: "short",
      day: "numeric",
      month: "short",
    });
  const shown = over === null ? null : days[over];
  return (
    <div
      className="days-chart"
      style={{ "--days": days.length } as React.CSSProperties}
      onPointerLeave={() => setOver(null)}
    >
      <div className="days-chart-plot" aria-hidden="true">
        {[1, 0.5].map((part) => (
          <span
            key={part}
            className="days-chart-line"
            style={{ bottom: `${part * 100}%` }}
          >
            {measure === "work"
              ? howLong(top * part)
              : (top * part).toLocaleString(uiLocale())}
          </span>
        ))}
        {days.map((day, index) => (
          <div
            key={day.day}
            className="days-chart-day"
            data-over={over === index || undefined}
            onPointerEnter={() => setOver(index)}
          >
            {day[measure] ? (
              <i style={{ height: `${Math.max(1.5, (100 * day[measure]) / top)}%` }} />
            ) : null}
          </div>
        ))}
        {shown ? (
          <div
            className="days-chart-tip"
            style={{ left: `${((over! + 0.5) / days.length) * 100}%` }}
          >
            <strong>{amountText(measure, shown[measure])}</strong>
            {name(shown)}
          </div>
        ) : null}
      </div>
      <div className="days-chart-names" aria-hidden="true">
        {days.map((day, index) => (
          <span key={day.day} data-today={index === days.length - 1 || undefined}>
            {long
              ? (days.length - 1 - index) % 7 === 0
                ? day.date.toLocaleDateString(uiLocale(), {
                    day: "numeric",
                    month: "short",
                  })
                : ""
              : day.date.toLocaleDateString(uiLocale(), { weekday: "short" })}
          </span>
        ))}
      </div>
      <table className="sr-only">
        <caption>{measure === "work" ? "Time at work" : "Words written"}</caption>
        <tbody>
          {days.map((day) => (
            <tr key={day.day}>
              <th scope="row">{name(day)}</th>
              <td>{amountText(measure, day[measure])}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
