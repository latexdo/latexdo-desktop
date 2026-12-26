import { useState } from "react";
import {
  ClipboardCheck,
  ClipboardList,
  Copy,
  RefreshCw,
  Sparkles,
  Square,
  Trash2,
} from "lucide-react";
import { AiMessageMarkdown } from "../../../components/AiMessageMarkdown";
import { uiLocale } from "../../../uiLocale";
import type { AiConfig } from "../../ai/aiConfig";
import { paperMark } from "../../checks/checksStore";
import { readPdfText } from "../../paperAgents/pdfText";
import { textLimit, useAgentTask } from "../../paperAgents/useAgentTask";
import type { PdfAnnotation } from "../domain/PdfAnnotation";
import type { ResearchDocument } from "../domain/ResearchDocument";
import type { NotePlace } from "../reader/notePlaces";
import {
  buildPdfReviewMessages,
  loadPdfReviews,
  reviewedPapers,
  savePdfReviews,
  type PdfPaperReview,
} from "./pdfPaperReview";
import { saved } from "../../wellbeing/saved";
import { ReviewFormPane } from "./ReviewFormPane";
import { reviewTemplates } from "./reviewTemplate";

const when = (at: number) =>
  new Date(at).toLocaleString(uiLocale(), {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

type ReviewWay = "form" | "draft";
export const lastReviewWay = saved<ReviewWay | null>("latexdo.review-way", (stored) =>
  stored === "form" || stored === "draft" ? stored : null,
);

interface PaneProps {
  document: ResearchDocument;
  data: Uint8Array;
  annotations: PdfAnnotation[];
  places?: Readonly<Record<string, NotePlace>>;
  config: AiConfig;
  ready: boolean;
  onOpenSettings: () => void;
}

/** The reviewer's form with their notes, or a draft of the AI to start from. */
export function PdfReviewPane({
  onShowNote,
  ...props
}: PaneProps & { onShowNote?: (id: string) => void }) {
  const { document, annotations, config, ready } = props;
  const [way, setWay] = useState<ReviewWay>(
    () =>
      lastReviewWay.get() ??
      (loadPdfReviews(document.id).length && !reviewTemplates.get().length
        ? "draft"
        : "form"),
  );
  const choose = (next: ReviewWay) => {
    lastReviewWay.set(next);
    setWay(next);
  };
  return (
    <div className="review-ways">
      <div className="review-way" role="group" aria-label="How to review">
        <button
          type="button"
          aria-pressed={way === "form"}
          onClick={() => choose("form")}
        >
          <ClipboardList size={14} aria-hidden="true" />
          My form
        </button>
        <button
          type="button"
          aria-pressed={way === "draft"}
          onClick={() => choose("draft")}
        >
          <Sparkles size={14} aria-hidden="true" />
          AI draft
        </button>
      </div>
      {/* Both stay: a draft being written goes on while the form is open. */}
      <div className="review-way-pane" hidden={way !== "form"}>
        <ReviewFormPane
          document={document}
          annotations={annotations}
          places={props.places}
          config={config}
          ready={ready}
          onShowNote={onShowNote}
        />
      </div>
      <div className="review-way-pane" hidden={way !== "draft"}>
        <ReviewDraft {...props} />
      </div>
    </div>
  );
}

/** The review of the open PDF, and bringing it up to date later. */
function ReviewDraft({
  document,
  data,
  annotations,
  config,
  ready,
  onOpenSettings,
}: PaneProps) {
  const task = useAgentTask(config);
  const [reviews, setReviews] = useState<PdfPaperReview[]>(() =>
    loadPdfReviews(document.id),
  );
  const [shown, setShown] = useState(0);
  const [copied, setCopied] = useState(false);
  const [others] = useState(() => reviewedPapers(document.id));
  const review = reviews[shown] ?? null;
  const change = (next: PdfPaperReview[]) => {
    setReviews(next);
    setShown(0);
    savePdfReviews(document.id, next);
  };

  const write = () =>
    task.start(async (run, note) => {
      note("Reading the paper");
      const { pages } = await readPdfText(data);
      if (!pages.join("").trim())
        throw new Error("This PDF has no text to read. It may be a scan.");
      note(
        reviews.length ? "Comparing with your earlier review" : "Writing the review",
      );
      const text = await run.ask(
        buildPdfReviewMessages({
          title: document.metadata.title || document.name,
          pages,
          annotations,
          previous: reviews[0] ?? null,
          limit: textLimit(config),
        }),
      );
      if (run.isStopped()) return;
      if (!text.trim()) throw new Error("The assistant gave no answer. Try again.");
      change([
        {
          text: text.trim(),
          at: Date.now(),
          paper: paperMark(pages.join("\n")),
          title: document.metadata.title || document.name,
        },
        ...reviews,
      ]);
    });

  return (
    <div className="pdf-review-pane">
      {review ? (
        <div className="pdf-review-head">
          {reviews.length > 1 ? (
            <select
              aria-label="Version of the review"
              value={shown}
              onChange={(event) => setShown(Number(event.target.value))}
            >
              {reviews.map((item, index) => (
                <option key={item.at} value={index}>
                  {index ? when(item.at) : `Latest · ${when(item.at)}`}
                </option>
              ))}
            </select>
          ) : (
            <span>{when(review.at)}</span>
          )}
          <button
            type="button"
            title={copied ? "Copied" : "Copy the review"}
            aria-label="Copy the review"
            onClick={() => {
              void navigator.clipboard?.writeText(review.text).then(() => {
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1500);
              });
            }}
          >
            <Copy size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            title="Delete this version"
            aria-label="Delete this version of the review"
            onClick={() => {
              if (window.confirm("Delete this version of the review?"))
                change(reviews.filter((item) => item !== review));
            }}
          >
            <Trash2 size={14} aria-hidden="true" />
          </button>
        </div>
      ) : (
        <div className="pdf-review-empty">
          <ClipboardCheck size={38} strokeWidth={1.4} aria-hidden="true" />
          <strong>Review this paper</strong>
          <p>
            Read it, leave notes, then let the AI draft a review from the text and your
            notes. You decide what stays.
          </p>
          {others.length ? (
            <select
              aria-label="Continue from an earlier review"
              value=""
              onChange={(event) => change(loadPdfReviews(event.target.value))}
            >
              <option value="" disabled>
                A new version of a paper you reviewed?
              </option>
              {others.map((paper) => (
                <option key={paper.id} value={paper.id}>
                  {paper.title} · {when(paper.at)}
                </option>
              ))}
            </select>
          ) : null}
        </div>
      )}
      {review ? (
        <div className="pdf-review-text">
          <AiMessageMarkdown text={review.text} />
        </div>
      ) : null}
      {task.error ? <p role="alert">{task.error}</p> : null}
      <div className="pdf-review-actions">
        {task.running ? (
          <>
            <span role="status">{task.note || "Working"}…</span>
            <button type="button" onClick={task.stop}>
              <Square size={12} aria-hidden="true" />
              Stop
            </button>
          </>
        ) : ready ? (
          <button type="button" className="primary" onClick={() => void write()}>
            {reviews.length ? (
              <RefreshCw size={14} aria-hidden="true" />
            ) : (
              <Sparkles size={14} aria-hidden="true" />
            )}
            {reviews.length ? "Update the review" : "Review with AI"}
          </button>
        ) : (
          <button type="button" onClick={onOpenSettings}>
            Set up the AI first
          </button>
        )}
      </div>
      <small>
        {config.provider === "cloud"
          ? "The paper's text goes to your AI provider. Check that your venue allows this."
          : "Many venues have rules about AI in reviews. Check yours first."}
      </small>
    </div>
  );
}
