import {
  BookOpenCheck,
  ChevronDown,
  ChevronRight,
  FileText,
  LoaderCircle,
  PanelLeftClose,
  Plus,
} from "lucide-react";
import { saved } from "../wellbeing/saved";
import type { Outcome, ReviewedPaper } from "./reviewedPapers";
import { OutcomeIcon, outcomeNames } from "./ReviewOverview";

const groups: Outcome[] = ["waiting", "accepted", "absent"];

/** Whether the papers are listed beside the one that is read. */
export const reviewSidebar = saved<boolean>(
  "latexdo.review-sidebar.v1",
  (stored) => stored !== false,
);
export const closedGroups = saved<Outcome[]>("latexdo.review-groups.v1", (stored) =>
  Array.isArray(stored) ? groups.filter((group) => stored.includes(group)) : [],
);

/** The papers by what became of them, as the library lists its collections. */
export function ReviewSidebar({
  papers,
  openId,
  adding,
  onAdd,
  onShowAll,
  onOpen,
}: {
  papers: readonly ReviewedPaper[];
  /** None while all of them are shown. */
  openId: string | null;
  adding: boolean;
  onAdd: () => void;
  onShowAll: () => void;
  onOpen: (paper: ReviewedPaper) => void;
}) {
  const closed = closedGroups.use();
  return (
    <nav className="review-sidebar" aria-label="Reviews">
      <div className="review-sidebar-head">
        Reviews
        <button
          type="button"
          className="review-sidebar-tool"
          aria-label="Add a paper"
          title="Add a paper"
          disabled={adding}
          onClick={onAdd}
        >
          {adding ? (
            <LoaderCircle className="spin" size={14} aria-hidden="true" />
          ) : (
            <Plus size={14} aria-hidden="true" />
          )}
        </button>
        <button
          type="button"
          className="review-sidebar-tool"
          aria-label="Hide sidebar"
          title="Hide sidebar"
          onClick={() => reviewSidebar.set(false)}
        >
          <PanelLeftClose size={14} aria-hidden="true" />
        </button>
      </div>
      <button
        type="button"
        className="review-sidebar-item is-all"
        aria-current={openId ? undefined : "page"}
        onClick={onShowAll}
      >
        <BookOpenCheck size={15} aria-hidden="true" />
        <span>Your reviews</span>
        <small aria-hidden="true">{papers.length}</small>
      </button>
      {groups.map((group) => {
        const inside = papers.filter(({ outcome }) => outcome === group);
        const shut = closed.includes(group);
        const Arrow = shut ? ChevronRight : ChevronDown;
        return (
          <section key={group} aria-label={outcomeNames[group]}>
            <button
              type="button"
              className="review-sidebar-item is-group"
              aria-expanded={inside.length ? !shut : undefined}
              disabled={!inside.length}
              onClick={() =>
                closedGroups.set((all) =>
                  shut ? all.filter((other) => other !== group) : [...all, group],
                )
              }
            >
              <Arrow size={13} aria-hidden="true" />
              <OutcomeIcon outcome={group} />
              <span>{outcomeNames[group]}</span>
              {inside.length ? <small aria-hidden="true">{inside.length}</small> : null}
            </button>
            {shut
              ? null
              : inside.map((paper) => (
                  <button
                    key={paper.id}
                    type="button"
                    className="review-sidebar-item is-paper"
                    title={paper.title}
                    aria-current={paper.id === openId ? "page" : undefined}
                    onClick={() => onOpen(paper)}
                  >
                    <FileText size={14} aria-hidden="true" />
                    <span>{paper.title}</span>
                  </button>
                ))}
          </section>
        );
      })}
    </nav>
  );
}
