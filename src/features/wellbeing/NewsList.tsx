import {
  BookmarkCheck,
  BookmarkPlus,
  ChartNoAxesColumn,
  LoaderCircle,
  Newspaper,
  Quote,
  ThumbsDown,
  X,
} from "lucide-react";
import { useState } from "react";
import { notify } from "../notifications/notifications";
import { learned } from "../needs/learner";
import { byNeed, deleteNews, learnKind, markPaper, type NewsItem } from "./news";
import type { NewPaper } from "./paperAlerts";
import { openReviewOverview } from "./reviewNews";

const icons = { papers: Newspaper, citations: Quote, reviews: ChartNoAxesColumn };

function PaperRow({ paper }: { paper: NewPaper }) {
  const [saved, setSaved] = useState<"no" | "saving" | "yes">("no");
  const library =
    window.latexdo.runtime === "browser" ? undefined : window.latexdo.library;
  const save = async () => {
    setSaved("saving");
    try {
      const [outcome] = await library!.add(paper.doi || paper.url, null);
      if (outcome?.status === "failed") throw new Error(outcome.error);
      setSaved("yes");
      markPaper(paper, "saved");
    } catch (error) {
      setSaved("no");
      notify(
        `Could not save the paper: ${error instanceof Error ? error.message : "try again"}`,
        { severity: "error", source: "Library" },
      );
    }
  };
  return (
    <li className="news-paper">
      <button
        type="button"
        className="news-paper-open"
        title={`${paper.title}\n${paper.authors.slice(0, 6).join(", ")}`}
        onClick={() => {
          void window.latexdo.openExternalUrl(paper.url);
          if (!paper.used) markPaper(paper, "opened");
        }}
      >
        <strong>{paper.title}</strong>
        <small>{[paper.venue, paper.because].filter(Boolean).join(" · ")}</small>
      </button>
      {library ? (
        <button
          type="button"
          className="news-save"
          disabled={saved !== "no"}
          aria-label={saved === "yes" ? "Saved to your library" : `Save ${paper.title}`}
          title={saved === "yes" ? "Saved to your library" : "Save to your library"}
          onClick={() => void save()}
        >
          {saved === "saving" ? (
            <LoaderCircle className="spin" size={16} />
          ) : saved === "yes" ? (
            <BookmarkCheck size={16} />
          ) : (
            <BookmarkPlus size={16} />
          )}
        </button>
      ) : null}
      <button
        type="button"
        className="news-save"
        aria-label={`Not for me: ${paper.title}`}
        title="Not for me"
        onClick={() => markPaper(paper, "not-for-me")}
      >
        <ThumbsDown size={15} aria-hidden="true" />
      </button>
    </li>
  );
}

/** The news, on the card of the day and under the bell. */
export function NewsList({
  items,
  onDone,
}: {
  items: readonly NewsItem[];
  /** The list gives way to what was opened from it. */
  onDone?: () => void;
}) {
  const from = learned.use();
  return (
    <ul className="news-list">
      {byNeed(items, from).map((item) => {
        const Icon = icons[item.kind];
        return (
          <li key={item.id} className={`notification-card news-item is-${item.kind}`}>
            <div className="news-head">
              <span className="notification-icon">
                <Icon size={18} strokeWidth={1.9} aria-hidden="true" />
              </span>
              {item.kind === "reviews" ? (
                <button
                  type="button"
                  className="news-title"
                  onClick={() => {
                    learnKind(item.kind, true);
                    onDone?.();
                    openReviewOverview();
                  }}
                >
                  {item.title}
                  {item.detail ? <small>{item.detail}</small> : null}
                </button>
              ) : (
                <span className="news-title">
                  {item.title}
                  {item.detail ? <small>{item.detail}</small> : null}
                </span>
              )}
            </div>
            {item.papers?.length ? (
              <ul className="news-papers">
                {item.papers.map((paper) => (
                  <PaperRow key={paper.id} paper={paper} />
                ))}
              </ul>
            ) : null}
            <button
              type="button"
              className="notification-delete"
              aria-label={`Remove: ${item.title}`}
              title="Remove"
              onClick={() => {
                // Papers speak for themselves.
                if (item.kind !== "papers" && !item.read) learnKind(item.kind, false);
                deleteNews(item.id);
              }}
            >
              <X size={12} strokeWidth={2.4} aria-hidden="true" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
