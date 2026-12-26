import {
  ChartNoAxesColumn,
  CircleCheck,
  CircleMinus,
  Clock3,
  FileCode2,
  LoaderCircle,
  Lock,
  Plus,
  Trash2,
} from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import type { AiConfig } from "../ai/aiConfig";
import type { AgentContext } from "../ai/aiTools";
import type { PdfReadingTheme } from "../pdf/readingThemes";
import {
  researchDocumentId,
  type ResearchDocument,
} from "../pdfResearch/domain/ResearchDocument";
import { notify } from "../notifications/notifications";
import { readKeptPdf } from "./pdfStore";
import {
  addReviewedPaper,
  changeReviewedPaper,
  deleteReviewedPaper,
  useReviewedPapers,
  type Outcome,
  type ReviewedPaper,
} from "./reviewedPapers";
import { ReviewOverview } from "./ReviewOverview";
import { onReviewRequest, takeReviewRequest } from "./reviewRequest";
import "./reviewing.css";

const ResearchPdfReader = lazy(() =>
  import("../pdfResearch/reader/ResearchPdfReader").then((module) => ({
    default: module.ResearchPdfReader,
  })),
);

export const outcomeNames: Record<Outcome, string> = {
  waiting: "Waiting",
  accepted: "Accepted",
  absent: "Not accepted",
};

export function OutcomeIcon({ outcome }: { outcome: Outcome }) {
  const Icon =
    outcome === "accepted" ? CircleCheck : outcome === "absent" ? CircleMinus : Clock3;
  return <Icon size={15} className={`outcome-icon is-${outcome}`} aria-hidden="true" />;
}

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : "That did not work.";

interface ReviewEnvironmentProps {
  config: AiConfig;
  agentContext: AgentContext;
  isDesktop: boolean;
  onOpenSettings: () => void;
  pdfTheme: PdfReadingTheme;
  onPdfThemeChange: (theme: PdfReadingTheme) => void;
  /** Absent where a PDF cannot be turned into LaTeX. */
  onToLatex?: (file: File) => void;
}

/** Everything about the papers someone reviews for others. */
export function ReviewEnvironment(props: ReviewEnvironmentProps) {
  const papers = useReviewedPapers();
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [over, setOver] = useState(false);
  const [venues, setVenues] = useState<{ id: string; name: string }[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const open = papers.find((paper) => paper.id === openId) ?? null;

  useEffect(() => {
    void window.latexdo.listVenues?.().then(setVenues, () => undefined);
  }, []);

  const add = async (files: File[]) => {
    setAdding(true);
    try {
      const ids = venues.length
        ? venues
        : ((await window.latexdo.listVenues?.()) ?? []);
      for (const file of files) {
        const paper = await addReviewedPaper(
          file,
          ids.map(({ id }) => id),
        );
        setOpenId(paper.id);
      }
    } catch (error) {
      notify(errorText(error), { severity: "error", source: "Review" });
    } finally {
      setAdding(false);
    }
  };
  // A PDF chosen elsewhere in LatexDo, or a list that came out.
  const addRef = useRef(add);
  addRef.current = add;
  useEffect(() => {
    const take = () => {
      const request = takeReviewRequest();
      if (!request) return;
      if (request.file) void addRef.current([request.file]);
      else setOpenId(request.open ?? null);
    };
    take();
    return onReviewRequest(take);
  }, []);

  const show = (paper: ReviewedPaper) => {
    setOpenId(paper.id);
    changeReviewedPaper(paper.id, { openedAt: Date.now() });
  };
  const remove = async (paper: ReviewedPaper) => {
    if (
      !window.confirm(
        `Delete "${paper.title}" with your notes and your review? This cannot be undone.`,
      )
    )
      return;
    try {
      await deleteReviewedPaper(paper.id);
      if (openId === paper.id) setOpenId(null);
    } catch (error) {
      notify(errorText(error), { severity: "error", source: "Review" });
    }
  };

  return (
    <div
      className="reviewing"
      data-drop={over || undefined}
      onDragOver={(event) => {
        if (![...event.dataTransfer.types].includes("Files")) return;
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null))
          setOver(false);
      }}
      onDrop={(event) => {
        setOver(false);
        const files = [...event.dataTransfer.files];
        if (!files.length) return;
        event.preventDefault();
        void add(files);
      }}
    >
      <input
        ref={inputRef}
        type="file"
        accept="application/pdf,.pdf"
        multiple
        hidden
        aria-label="Choose papers to review"
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = "";
          if (files.length) void add(files);
        }}
      />
      {papers.length ? (
        <nav className="reviewing-list" aria-label="Papers you review">
          <button
            type="button"
            className="reviewing-nav"
            aria-current={open ? undefined : "page"}
            onClick={() => setOpenId(null)}
          >
            <ChartNoAxesColumn size={16} aria-hidden="true" />
            Overview
          </button>
          <div className="reviewing-list-head">
            <span>Papers</span>
            <button
              type="button"
              aria-label="Add a paper to review"
              title="Add a paper"
              disabled={adding}
              onClick={() => inputRef.current?.click()}
            >
              {adding ? (
                <LoaderCircle className="spin" size={15} />
              ) : (
                <Plus size={16} />
              )}
            </button>
          </div>
          {papers.map((paper) => (
            <div key={paper.id} className="reviewing-paper">
              <button
                type="button"
                aria-current={open?.id === paper.id ? "page" : undefined}
                title={paper.title}
                onClick={() => show(paper)}
              >
                <OutcomeIcon outcome={paper.outcome} />
                <span>
                  <strong>{paper.title}</strong>
                  <small>
                    {[paper.venue, paper.year].filter(Boolean).join(" ") ||
                      "No conference yet"}
                    <span className="sr-only">, {outcomeNames[paper.outcome]}</span>
                  </small>
                </span>
              </button>
              <button
                type="button"
                className="reviewing-delete"
                aria-label={`Delete ${paper.title}`}
                title="Delete"
                onClick={() => void remove(paper)}
              >
                <Trash2 size={14} aria-hidden="true" />
              </button>
            </div>
          ))}
        </nav>
      ) : null}

      <div className="reviewing-main">
        {open ? (
          <OpenPaper key={open.id} paper={open} venues={venues} {...props} />
        ) : papers.length ? (
          <ReviewOverview papers={papers} onOpen={show} />
        ) : (
          <div className="reviewing-empty">
            {adding ? (
              <LoaderCircle className="spin" size={44} strokeWidth={1.2} />
            ) : (
              <FileCheck />
            )}
            <h1>Review a paper</h1>
            <p>Drop its PDF here.</p>
            <button
              type="button"
              className="reviewing-choose"
              disabled={adding}
              onClick={() => inputRef.current?.click()}
            >
              Choose PDF
            </button>
            <small>
              <Lock size={12} aria-hidden="true" /> Kept on this computer
            </small>
          </div>
        )}
      </div>
    </div>
  );
}

function FileCheck() {
  return (
    <svg
      viewBox="0 0 48 48"
      width="64"
      height="64"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 6h17l9 9v25a2 2 0 0 1-2 2H12a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Z" />
      <path d="M29 6v9h9M17 23h14M17 29h8M24 36l3 3 6-7" />
    </svg>
  );
}

function OpenPaper({
  paper,
  venues,
  config,
  agentContext,
  isDesktop,
  onOpenSettings,
  pdfTheme,
  onPdfThemeChange,
  onToLatex,
}: ReviewEnvironmentProps & {
  paper: ReviewedPaper;
  venues: { id: string; name: string }[];
}) {
  const [data, setData] = useState<Uint8Array<ArrayBuffer> | null>(null);
  const [problem, setProblem] = useState("");
  const [title, setTitle] = useState(paper.title);
  const [venue, setVenue] = useState(paper.venue);
  useEffect(() => {
    let current = true;
    readKeptPdf(paper.id).then(
      (bytes) => {
        if (!current) return;
        if (bytes) setData(bytes);
        else setProblem("The PDF of this paper is gone. Add it again to read it.");
      },
      (error: unknown) => current && setProblem(errorText(error)),
    );
    return () => {
      current = false;
    };
  }, [paper.id]);
  // The reader keeps its place as long as its document is the same object.
  const [document] = useState<ResearchDocument>(() => ({
    id: researchDocumentId(undefined, paper.id),
    name: paper.fileName,
    source: { type: "uploaded", fileId: paper.id },
    metadata: { title: paper.title },
    processing: { status: "indexed" },
    permissions: { canAnnotate: true, canExport: true },
  }));
  const thisYear = new Date().getFullYear();
  const years = [
    ...new Set([
      thisYear + 1,
      thisYear,
      thisYear - 1,
      thisYear - 2,
      ...(paper.year ? [paper.year] : []),
    ]),
  ].sort((a, b) => b - a);
  const saveVenue = () => {
    const typed = venue.trim();
    const known = venues.find(({ id }) => id.toLowerCase() === typed.toLowerCase());
    const next = known?.id ?? typed.slice(0, 80);
    setVenue(next);
    if (next !== paper.venue)
      changeReviewedPaper(paper.id, {
        venue: next,
        year: paper.year ?? (next ? thisYear + 1 : null),
        // A list of another conference said nothing about this one.
        ...(paper.outcomeFrom === "list"
          ? { outcome: "waiting", outcomeFrom: null, outcomeAt: null }
          : {}),
      });
  };
  return (
    <>
      <header className="reviewing-bar">
        <input
          className="reviewing-title"
          aria-label="Title"
          value={title}
          maxLength={400}
          onChange={(event) => setTitle(event.target.value)}
          onBlur={() => {
            const next = title.trim();
            if (!next) setTitle(paper.title);
            else if (next !== paper.title)
              changeReviewedPaper(paper.id, { title: next });
          }}
        />
        <input
          className="reviewing-venue"
          aria-label="Conference or journal"
          placeholder="Conference"
          list="reviewing-venues"
          value={venue}
          maxLength={80}
          onChange={(event) => setVenue(event.target.value)}
          onBlur={saveVenue}
          onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
        />
        <datalist id="reviewing-venues">
          {venues.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </datalist>
        <select
          aria-label="Year"
          value={paper.year ?? ""}
          onChange={(event) =>
            changeReviewedPaper(paper.id, {
              year: event.target.value ? Number(event.target.value) : null,
            })
          }
        >
          <option value="">Year</option>
          {years.map((year) => (
            <option key={year}>{year}</option>
          ))}
        </select>
        <div className="reviewing-outcome" role="group" aria-label="What became of it">
          {(["waiting", "accepted", "absent"] as const).map((outcome) => (
            <button
              key={outcome}
              type="button"
              aria-pressed={paper.outcome === outcome}
              aria-label={outcomeNames[outcome]}
              title={
                paper.outcome === outcome && paper.acceptedAs
                  ? `Accepted as "${paper.acceptedAs}"`
                  : outcomeNames[outcome]
              }
              onClick={() =>
                changeReviewedPaper(paper.id, {
                  outcome,
                  outcomeFrom: outcome === "waiting" ? null : "you",
                  outcomeAt: outcome === "waiting" ? null : Date.now(),
                  acceptedAs: undefined,
                })
              }
            >
              <OutcomeIcon outcome={outcome} />
            </button>
          ))}
        </div>
        {onToLatex && data ? (
          <button
            type="button"
            className="reviewing-tool"
            aria-label="Turn into LaTeX"
            title="Turn into LaTeX"
            onClick={() =>
              onToLatex(new File([data], paper.fileName, { type: "application/pdf" }))
            }
          >
            <FileCode2 size={16} aria-hidden="true" />
          </button>
        ) : null}
      </header>
      <div className="reviewing-reader">
        {problem ? (
          <p className="reviewing-problem" role="alert">
            {problem}
          </p>
        ) : data ? (
          <Suspense fallback={<Loading />}>
            <ResearchPdfReader
              document={document}
              data={data}
              scale={100}
              config={config}
              agentContext={agentContext}
              isDesktop={isDesktop}
              onOpenSettings={onOpenSettings}
              pdfReadingTheme={pdfTheme}
              onPdfReadingThemeChange={onPdfThemeChange}
            />
          </Suspense>
        ) : (
          <Loading />
        )}
      </div>
    </>
  );
}

const Loading = () => (
  <div className="preview-empty" aria-label="Loading PDF">
    <LoaderCircle className="spin" size={18} />
  </div>
);
