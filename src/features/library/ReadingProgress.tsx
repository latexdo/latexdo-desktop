import { Bookmark, Check } from "lucide-react";
import type { Progress } from "./view";

/** A little ring that fills up as pages are read. */
export function ProgressRing({
  progress,
  size = 18,
}: {
  progress: Progress;
  size?: number;
}) {
  if (progress.status === "new") return null;
  const done = progress.status === "finished";
  const label = done ? "Read" : `${progress.percent}% read`;
  return (
    <span
      className="reflib-ring"
      data-done={done || undefined}
      role="img"
      aria-label={label}
      title={label}
      style={{ width: size, height: size }}
    >
      <svg viewBox="0 0 36 36" aria-hidden="true">
        <circle cx="18" cy="18" r="15" pathLength="100" />
        <circle
          cx="18"
          cy="18"
          r="15"
          pathLength="100"
          className="reflib-ring-value"
          // Something shows from the first page on.
          strokeDasharray={`${Math.max(4, progress.percent)} 100`}
        />
      </svg>
      {done ? <Check size={size * 0.55} strokeWidth={3} aria-hidden="true" /> : null}
    </span>
  );
}

/**
 * The paper as a trail of pages: the ones read are filled in, the bookmark
 * stands where the person is, and a dot marks a page with comments.
 */
export function PageTrail({
  pages,
  page,
  seen,
  commented,
  finished,
  onGo,
}: {
  pages: number;
  page: number;
  seen: ReadonlySet<number>;
  commented: ReadonlySet<number>;
  finished: boolean;
  onGo: (page: number) => void;
}) {
  return (
    <div
      className="reflib-trail-bar"
      role="group"
      aria-label="Pages"
      data-done={finished || undefined}
    >
      {Array.from({ length: pages }, (_, index) => {
        const number = index + 1;
        const label = [
          `Page ${number}`,
          seen.has(number) ? "read" : "",
          commented.has(number) ? "has comments" : "",
        ]
          .filter(Boolean)
          .join(", ");
        return (
          <button
            key={number}
            type="button"
            aria-label={label}
            title={label}
            aria-current={number === page ? "page" : undefined}
            // One stop for the keyboard; the page number field goes anywhere.
            tabIndex={number === page ? 0 : -1}
            data-seen={seen.has(number) || undefined}
            data-commented={commented.has(number) || undefined}
            onClick={() => onGo(number)}
          >
            {number === page ? (
              <Bookmark size={13} fill="currentColor" aria-hidden="true" />
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
