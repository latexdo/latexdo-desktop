import {
  FileText,
  FileUp,
  LayoutGrid,
  LoaderCircle,
  PanelLeftOpen,
  Plus,
  ScanSearch,
} from "lucide-react";
import { EnvironmentPicture } from "../environments/EnvironmentPicture";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { PrivateNote } from "../../components/PrivateNote";
import { StartScreen } from "../../components/StartScreen";
import { WorkspaceTabs } from "../../components/WorkspaceTabs";
import type { AiConfig } from "../ai/aiConfig";
import type { AgentContext } from "../ai/aiTools";
import type { PdfReadingTheme } from "../pdf/readingThemes";
import {
  researchDocumentId,
  type ResearchDocument,
} from "../pdfResearch/domain/ResearchDocument";
import { notify } from "../notifications/notifications";
import { saved } from "../wellbeing/saved";
import type { ExperimentRequest } from "../paperExperiment/PaperExperimentPanel";
import { PaperCheckPane, usePaperCheck } from "./PaperCheckPane";
import { readKeptPdf } from "./pdfStore";
import {
  addReviewedPaper,
  changeReviewedPaper,
  deleteReviewedPaper,
  useReviewedPapers,
  type ReviewedPaper,
} from "./reviewedPapers";
import { ReviewOverview } from "./ReviewOverview";
import { reviewSidebar, ReviewSidebar } from "./ReviewSidebar";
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
  /** The width every environment's sidebar has, and what changes it. */
  sidebarStyle?: React.CSSProperties;
  splitter?: React.ReactNode;
  onOpenLink: (url: string) => void;
  onRunExperiment: (request: ExperimentRequest) => void;
}

/** The papers that have a tab, also after a restart. */
export const reviewTabs = saved<string[]>("latexdo.review-tabs.v1", (stored) =>
  Array.isArray(stored) ? stored.filter((id) => typeof id === "string") : [],
);

/** Everything about the papers someone reviews for others. */
export function ReviewEnvironment(props: ReviewEnvironmentProps) {
  const papers = useReviewedPapers();
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [over, setOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const tabs = reviewTabs
    .use()
    .flatMap((id) => papers.find((paper) => paper.id === id) ?? []);
  const open = tabs.find((paper) => paper.id === openId) ?? null;
  // Once looked at, a paper stays as it was left: its page, its size, its chat.
  const [seen, setSeen] = useState<ReadonlySet<string>>(new Set());
  if (open && !seen.has(open.id)) setSeen(new Set(seen).add(open.id));
  const beside = reviewSidebar.use();
  const [toolsPlace, setToolsPlace] = useState<HTMLElement | null>(null);

  const show = (id: string) => {
    reviewTabs.set((ids) => (ids.includes(id) ? ids : [...ids, id]));
    setOpenId(id);
    changeReviewedPaper(id, { openedAt: Date.now() });
  };
  const close = (id: string) => {
    const at = tabs.findIndex((paper) => paper.id === id);
    if (openId === id) setOpenId((tabs[at + 1] ?? tabs[at - 1])?.id ?? null);
    reviewTabs.set((ids) => ids.filter((other) => other !== id));
    setSeen((ids) => new Set([...ids].filter((other) => other !== id)));
  };

  const add = async (files: File[]) => {
    setAdding(true);
    try {
      for (const file of files) show((await addReviewedPaper(file)).id);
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

  const remove = async (paper: ReviewedPaper) => {
    if (
      !window.confirm(
        `Delete "${paper.title}" with your notes and your review? This cannot be undone.`,
      )
    )
      return;
    try {
      await deleteReviewedPaper(paper.id);
      close(paper.id);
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
      {beside ? (
        <>
          <ReviewSidebar
            papers={papers}
            openId={open?.id ?? null}
            style={props.sidebarStyle}
            onShowAll={() => setOpenId(null)}
            onOpen={(paper) => show(paper.id)}
          />
          {props.splitter}
        </>
      ) : null}
      <div className="reviewing-main">
        <header className="reviewing-bar">
          {beside ? null : (
            <button
              type="button"
              className="reviewing-tool"
              aria-label="Show sidebar"
              title="Show sidebar"
              onClick={() => reviewSidebar.set(true)}
            >
              <PanelLeftOpen size={16} aria-hidden="true" />
            </button>
          )}
          {!open ? (
            <div className="reviewing-title">
              <h1>Your reviews</h1>
              <span>
                {papers.length} {papers.length === 1 ? "paper" : "papers"}
              </span>
            </div>
          ) : beside ? null : (
            <button
              type="button"
              className="reviewing-tool"
              aria-label="Your reviews"
              title="Your reviews"
              onClick={() => setOpenId(null)}
            >
              <LayoutGrid size={16} aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            className="reviewing-tool is-main"
            data-tour-id="review-add"
            aria-label="Add a paper"
            title="Add a paper"
            disabled={adding}
            onClick={() => inputRef.current?.click()}
          >
            {adding ? (
              <LoaderCircle className="spin" size={16} aria-hidden="true" />
            ) : (
              <Plus size={16} aria-hidden="true" />
            )}
          </button>
          {tabs.length ? (
            <WorkspaceTabs
              label="Open papers"
              tabs={tabs.map((paper) => ({
                id: paper.id,
                label: paper.title,
                icon: <FileText className="tab-file-icon" size={14} />,
                active: paper === open,
                onSelect: () => show(paper.id),
                onClose: () => close(paper.id),
              }))}
            />
          ) : null}
          <div className="reviewing-tools" ref={setToolsPlace} />
        </header>
        <div className="reviewing-papers">
          {tabs
            .filter((paper) => seen.has(paper.id))
            .map((paper) => (
              <div
                key={paper.id}
                className="reviewing-paper"
                inert={paper !== open}
                aria-label={paper.title}
                role="tabpanel"
              >
                <OpenPaper
                  paper={paper}
                  toolsInto={paper === open ? toolsPlace : null}
                  {...props}
                  onShow={() => show(paper.id)}
                />
              </div>
            ))}
          {open ? null : papers.length ? (
            <ReviewOverview
              papers={papers}
              onOpen={(paper) => show(paper.id)}
              onDelete={(paper) => void remove(paper)}
            />
          ) : (
            <StartScreen
              picture={
                adding ? (
                  <LoaderCircle className="spin" size={48} strokeWidth={1.2} />
                ) : (
                  <EnvironmentPicture of="review" />
                )
              }
              title="Review a paper"
              heading="h2"
              lead="Read it, write notes, decide."
              ways={[
                {
                  icon: FileUp,
                  title: "Choose PDF",
                  hint: "Or drop it here",
                  disabled: adding,
                  onClick: () => inputRef.current?.click(),
                },
              ]}
            >
              <PrivateNote
                tourId="review-private"
                text="Kept on this computer. The title is searched on the web and the links to its code are opened. The AI reads the paper only when you ask."
              />
            </StartScreen>
          )}
        </div>
      </div>
    </div>
  );
}

function OpenPaper({
  paper,
  toolsInto,
  config,
  agentContext,
  isDesktop,
  onOpenSettings,
  pdfTheme,
  onPdfThemeChange,
  onOpenLink,
  onRunExperiment,
  onShow,
}: ReviewEnvironmentProps & {
  paper: ReviewedPaper;
  toolsInto: HTMLElement | null;
  /** Brings this paper in front. */
  onShow: () => void;
}) {
  const [data, setData] = useState<Uint8Array<ArrayBuffer> | null>(null);
  const [problem, setProblem] = useState("");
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
  const check = usePaperCheck(paper, data);
  const onWeb = check.check.web?.found.some(({ same }) => same);
  // The reader keeps its place as long as its document is the same object.
  const [document] = useState<ResearchDocument>(() => ({
    id: researchDocumentId(undefined, paper.id),
    name: paper.fileName,
    source: { type: "uploaded", fileId: paper.id },
    metadata: { title: paper.title },
    processing: { status: "indexed" },
    permissions: { canAnnotate: true, canExport: true },
  }));
  if (problem)
    return (
      <p className="reviewing-problem" role="alert">
        {problem}
      </p>
    );
  if (!data) return <Loading />;
  return (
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
        toolsInto={toolsInto}
        extraPane={{
          label: "Checker",
          icon: ScanSearch,
          mark: onWeb,
          startsOpen: check.first,
          title: onWeb ? "Checker: already on the web" : "Checker",
          content: (
            <PaperCheckPane
              paper={paper}
              data={data}
              state={check}
              onOpenLink={onOpenLink}
              onRunExperiment={onRunExperiment}
              config={config}
              onOpenSettings={onOpenSettings}
              onShow={onShow}
            />
          ),
        }}
      />
    </Suspense>
  );
}

const Loading = () => (
  <div className="preview-empty" aria-label="Loading PDF">
    <LoaderCircle className="spin" size={18} />
  </div>
);
