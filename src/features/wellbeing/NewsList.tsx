import {
  BookmarkCheck,
  BookmarkPlus,
  ChartNoAxesColumn,
  LoaderCircle,
  Newspaper,
  Quote,
  X,
} from "lucide-react";
import { useState } from "react";
import { notify } from "../notifications/notifications";
import { deleteNews, type NewsItem } from "./news";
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
        onClick={() => void window.latexdo.openExternalUrl(paper.url)}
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
  return (
    <ul className="news-list">
      {items.map((item) => {
        const Icon = icons[item.kind];
        return (
          <li key={item.id} className={`news-item is-${item.kind}`}>
            <div className="news-head">
              <Icon size={16} aria-hidden="true" />
              {item.kind === "reviews" ? (
                <button
                  type="button"
                  className="news-title"
                  onClick={() => {
                    onDone?.();
                    openReviewOverview();
                  }}
                >
                  {item.title}
                </button>
              ) : (
                <span className="news-title">{item.title}</span>
              )}
              <button
                type="button"
                className="news-remove"
                aria-label={`Remove: ${item.title}`}
                title="Remove"
                onClick={() => deleteNews(item.id)}
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>
            {item.detail ? <p>{item.detail}</p> : null}
            {item.papers?.length ? (
              <ul className="news-papers">
                {item.papers.map((paper) => (
                  <PaperRow key={paper.id} paper={paper} />
                ))}
              </ul>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
