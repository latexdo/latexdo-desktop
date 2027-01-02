import { useState } from "react";
import {
  ChevronLeft,
  ClipboardList,
  Copy,
  History,
  MessageSquareText,
  StickyNote,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import { AiMessageMarkdown } from "../../../components/AiMessageMarkdown";
import { uiLocale } from "../../../uiLocale";
import type { AiConfig } from "../../ai/aiConfig";
import type { PdfAnnotation } from "../domain/PdfAnnotation";
import type { ResearchDocument } from "../domain/ResearchDocument";
import type { NotePlace } from "../reader/notePlaces";
import { loadPdfReviews, reviewedPapers, savePdfReviews } from "./pdfPaperReview";
import { formText, isStarted, loadForm, otherForms } from "./reviewForm";
import { ReviewFormPane } from "./ReviewFormPane";
import { readForm, type ReviewTemplate } from "./reviewTemplate";

const when = (at: number) =>
  new Date(at).toLocaleString(uiLocale(), {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

interface Earlier {
  title: string;
  text: string;
  template?: ReviewTemplate;
}

/** Reviews of other papers: this PDF may be a new version of one of them. */
function earlierReviews(documentId: string) {
  return [
    ...otherForms(documentId).map(({ id, title }) => ({
      key: `form:${id}`,
      title,
      read: (): Earlier | null => {
        const form = loadForm(id);
        return form
          ? {
              title,
              text: formText(form, readForm(form.template.text)),
              template: form.template,
            }
          : null;
      },
    })),
    ...reviewedPapers(documentId).map(({ id, title, at }) => ({
      key: `draft:${id}`,
      title: `${title} · ${when(at)}`,
      read: (): Earlier | null => {
        const [latest] = loadPdfReviews(id);
        return latest ? { title, text: latest.text } : null;
      },
    })),
  ];
}

type Shown = "start" | "paper" | "notes" | "drafts";

/** Three things to do with a paper: ask, have the form filled in, use the notes. */
export function PdfReviewPane({
  document,
  data,
  annotations,
  places,
  config,
  ready,
  onOpenSettings,
  onShowNote,
  onShowPage,
  onAsk,
}: {
  document: ResearchDocument;
  data: Uint8Array;
  annotations: PdfAnnotation[];
  places?: Readonly<Record<string, NotePlace>>;
  config: AiConfig;
  ready: boolean;
  onOpenSettings: () => void;
  onShowNote?: (id: string) => void;
  onShowPage: (page: number) => void;
  onAsk: () => void;
}) {
  const [shown, setShown] = useState<Shown>(() => {
    const form = loadForm(document.id);
    if (!form || !isStarted(form)) return "start";
    return form.reading ? "paper" : "notes";
  });
  const [way, setWay] = useState<"paper" | "notes">(
    shown === "notes" ? "notes" : "paper",
  );
  const [drafts, setDrafts] = useState(() => loadPdfReviews(document.id));
  const [others] = useState(() => earlierReviews(document.id));
  const [previous, setPrevious] = useState<Earlier | null>(null);
  const go = (next: "paper" | "notes") => {
    setWay(next);
    setShown(next);
  };
  const notes = annotations.filter(({ comment }) => comment?.trim()).length;
  const choice = (
    Icon: LucideIcon,
    title: string,
    about: string,
    choose: () => void,
  ) => (
    <button type="button" className="review-choice" onClick={choose}>
      <Icon size={22} strokeWidth={1.6} aria-hidden="true" />
      <strong>{title}</strong>
      <span>{about}</span>
    </button>
  );
  return (
    <div className="review-ways">
      {shown === "start" ? (
        <div className="review-start">
          {choice(
            MessageSquareText,
            "Ask a question",
            "Answered from the PDF, with the page",
            onAsk,
          )}
          {choice(
            ClipboardList,
            "Fill in my form",
            "Paste or open it. The AI reads the whole paper",
            () => go("paper"),
          )}
          {choice(
            StickyNote,
            "Use my notes",
            notes
              ? `Your ${notes} ${notes === 1 ? "note becomes" : "notes become"} the review`
              : "What you write in the paper becomes the review",
            () => go("notes"),
          )}
          {others.length ? (
            <select
              aria-label="Continue from an earlier review"
              value=""
              onChange={(event) => {
                const earlier = others
                  .find(({ key }) => key === event.target.value)
                  ?.read();
                if (!earlier) return;
                setPrevious(earlier);
                go("paper");
              }}
            >
              <option value="" disabled>
                A new version of a paper you reviewed?
              </option>
              {others.map(({ key, title }) => (
                <option key={key} value={key}>
                  {title}
                </option>
              ))}
            </select>
          ) : null}
          {drafts.length ? (
            <button
              type="button"
              className="review-drafts-link"
              onClick={() => setShown("drafts")}
            >
              <History size={13} aria-hidden="true" />
              Earlier drafts ({drafts.length})
            </button>
          ) : null}
        </div>
      ) : null}
      {shown === "drafts" ? (
        <Drafts
          drafts={drafts}
          onBack={() => setShown("start")}
          onDelete={(at) => {
            const left = drafts.filter((draft) => draft.at !== at);
            savePdfReviews(document.id, left);
            setDrafts(left);
            if (!left.length) setShown("start");
          }}
        />
      ) : null}
      {/* It stays: a form being filled in goes on behind the other screens. */}
      <div className="review-way-pane" hidden={shown !== "paper" && shown !== "notes"}>
        <ReviewFormPane
          way={way}
          document={document}
          data={data}
          annotations={annotations}
          places={places}
          config={config}
          ready={ready}
          onOpenSettings={onOpenSettings}
          onShowNote={onShowNote}
          onShowPage={onShowPage}
          onBack={() => setShown("start")}
          previous={previous}
        />
      </div>
    </div>
  );
}

/** Reviews that earlier versions of LatexDo wrote, to read and to copy. */
function Drafts({
  drafts,
  onBack,
  onDelete,
}: {
  drafts: ReturnType<typeof loadPdfReviews>;
  onBack: () => void;
  onDelete: (at: number) => void;
}) {
  const [at, setAt] = useState(drafts[0]!.at);
  const [copied, setCopied] = useState(false);
  const draft = drafts.find((entry) => entry.at === at) ?? drafts[0]!;
  return (
    <div className="pdf-review-pane">
      <div className="pdf-review-head">
        <button type="button" title="Back" aria-label="Back" onClick={onBack}>
          <ChevronLeft size={15} aria-hidden="true" />
        </button>
        <select
          aria-label="Version of the review"
          value={draft.at}
          onChange={(event) => setAt(Number(event.target.value))}
        >
          {drafts.map((entry) => (
            <option key={entry.at} value={entry.at}>
              {when(entry.at)}
            </option>
          ))}
        </select>
        <button
          type="button"
          title={copied ? "Copied" : "Copy the review"}
          aria-label="Copy the review"
          onClick={() => {
            void navigator.clipboard?.writeText(draft.text).then(() => {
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
              onDelete(draft.at);
          }}
        >
          <Trash2 size={14} aria-hidden="true" />
        </button>
      </div>
      <div className="pdf-review-text">
        <AiMessageMarkdown text={draft.text} />
      </div>
    </div>
  );
}
