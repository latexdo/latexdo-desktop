import { BookOpenCheck, Clock3, Flame, Lock, PenLine, UserRound } from "lucide-react";
import { useState } from "react";
import { uiLocale } from "../../uiLocale";
import { setEnvironment } from "../environments/environment";
import { ReviewNumbers } from "../reviewing/ReviewOverview";
import { useReviewedPapers } from "../reviewing/reviewedPapers";
import { requestReview } from "../reviewing/reviewRequest";
import { OwnPapersCard } from "../wellbeing/OwnPapersCard";
import { ownPapers } from "../wellbeing/ownPapers";
import { amountText, DaysChart, type Measure } from "./DaysChart";
import { days, daysInARow, lastDays } from "./days";
import "../reviewing/reviewing.css";
import "./statistics.css";

const measures: [Measure, string][] = [
  ["work", "Time"],
  ["words", "Words"],
];
const spans: [number, string][] = [
  [7, "Week"],
  [30, "Month"],
];

function Choice<T extends string | number>({
  name,
  options,
  value,
  onChange,
}: {
  name: string;
  options: [T, string][];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className="statistics-choice" role="group" aria-label={name}>
      {options.map(([id, label]) => (
        <button
          key={id}
          type="button"
          aria-pressed={value === id}
          onClick={() => onChange(id)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** Everything LatexDo can count for someone, in one place. */
export function StatisticsPanel({ onOpenAccount }: { onOpenAccount: () => void }) {
  const all = days.use();
  const papers = useReviewedPapers();
  const own = ownPapers.use();
  const [measure, setMeasure] = useState<Measure>("work");
  const [span, setSpan] = useState(7);
  const shown = lastDays(all, span);
  const today = shown.at(-1)!;
  const total = shown.reduce((sum, day) => sum + day[measure], 0);
  const row = daysInARow(all);

  return (
    <div className="reviewing statistics">
      <div className="review-overview">
        <header>
          <h1>Statistics</h1>
          <span className="statistics-private">
            <Lock size={12} aria-hidden="true" /> Kept on this computer
          </span>
        </header>

        <div className="review-tiles">
          <div className="review-tile">
            <strong>{amountText("work", today.work)}</strong>
            <span>
              <Clock3 size={15} aria-hidden="true" /> Today
            </span>
          </div>
          <div className="review-tile">
            <strong>{today.words.toLocaleString(uiLocale())}</strong>
            <span>
              <PenLine size={15} aria-hidden="true" /> Words today
            </span>
          </div>
          <div className="review-tile">
            <strong>{row}</strong>
            <span>
              <Flame size={15} aria-hidden="true" /> {row === 1 ? "Day" : "Days"} in a
              row
            </span>
          </div>
        </div>

        <section className="statistics-card" aria-label="Day by day">
          <header>
            <Choice
              name="What"
              options={measures}
              value={measure}
              onChange={setMeasure}
            />
            <strong>{amountText(measure, total)}</strong>
            <Choice name="How long" options={spans} value={span} onChange={setSpan} />
          </header>
          <DaysChart days={shown} measure={measure} />
        </section>

        <h2>Your reviews</h2>
        {papers.length ? (
          <ReviewNumbers
            papers={papers}
            onOpen={(paper) => {
              requestReview({ open: paper.id });
              setEnvironment("review");
            }}
          />
        ) : (
          <button
            type="button"
            className="statistics-start"
            onClick={() => setEnvironment("review")}
          >
            <BookOpenCheck size={18} aria-hidden="true" /> Review a paper
          </button>
        )}

        <OwnPapersCard />
        {own?.papers.length ? null : (
          <>
            <h2>Your papers</h2>
            <button type="button" className="statistics-start" onClick={onOpenAccount}>
              <UserRound size={18} aria-hidden="true" /> Add your ORCID iD
            </button>
          </>
        )}
      </div>
    </div>
  );
}
