import { ChevronLeft, LoaderCircle, Lock } from "lucide-react";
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

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : "That did not work.";

interface ReviewEnvironmentProps {
  config: AiConfig;
  agentContext: AgentContext;
  isDesktop: boolean;
  onOpenSettings: () => void;
  pdfTheme: PdfReadingTheme;
  onPdfThemeChange: (theme: PdfReadingTheme) => void;
}

/** Everything about the papers someone reviews for others. */
export function ReviewEnvironment(props: ReviewEnvironmentProps) {
  const papers = useReviewedPapers();
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [over, setOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const open = papers.find((paper) => paper.id === openId) ?? null;

  const add = async (files: File[]) => {
    setAdding(true);
    try {
      for (const file of files) setOpenId((await addReviewedPaper(file)).id);
    } catch (error) {
      notify(errorText(error), { severity: "error", source: "Review" });
    } finally {
      setAdding(false);
    }
  };
  // A PDF chosen elsewhere in LatexDo.
  const addRef = useRef(add);
  addRef.current = add;
  useEffect(() => {
    const take = () => {
      const request = takeReviewRequest();
      if (!request) return;
      if (request.file) void addRef.current([request.file]);
      else setOpenId(null);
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
      <div className="reviewing-main">
        {open ? (
          <OpenPaper
            key={open.id}
            paper={open}
            onBack={() => setOpenId(null)}
            {...props}
          />
        ) : papers.length ? (
          <ReviewOverview
            papers={papers}
            adding={adding}
            onAdd={() => inputRef.current?.click()}
            onOpen={show}
            onDelete={(paper) => void remove(paper)}
          />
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
  onBack,
  config,
  agentContext,
  isDesktop,
  onOpenSettings,
  pdfTheme,
  onPdfThemeChange,
}: ReviewEnvironmentProps & { paper: ReviewedPaper; onBack: () => void }) {
  const [data, setData] = useState<Uint8Array<ArrayBuffer> | null>(null);
  const [problem, setProblem] = useState("");
  const [title, setTitle] = useState(paper.title);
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
  const lead = (
    <>
      <button
        type="button"
        className="reviewing-back"
        aria-label="Back to your reviews"
        title="Your reviews"
        onClick={onBack}
      >
        <ChevronLeft size={19} aria-hidden="true" />
      </button>
      <input
        className="reviewing-title"
        aria-label="Title"
        value={title}
        maxLength={400}
        onChange={(event) => setTitle(event.target.value)}
        onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
        onBlur={() => {
          const next = title.trim();
          if (!next) setTitle(paper.title);
          else if (next !== paper.title) changeReviewedPaper(paper.id, { title: next });
        }}
      />
    </>
  );
  const waiting = (inside: React.ReactNode) => (
    <>
      <header className="reviewing-bar">{lead}</header>
      <div className="reviewing-reader">{inside}</div>
    </>
  );
  if (problem)
    return waiting(
      <p className="reviewing-problem" role="alert">
        {problem}
      </p>,
    );
  if (!data) return waiting(<Loading />);
  return (
    <Suspense fallback={waiting(<Loading />)}>
      <div className="reviewing-reader">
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
          lead={lead}
        />
      </div>
    </Suspense>
  );
}

const Loading = () => (
  <div className="preview-empty" aria-label="Loading PDF">
    <LoaderCircle className="spin" size={18} />
  </div>
);
