import { AiMessageMarkdown } from "../../../components/AiMessageMarkdown";
import { PdfThemePicker } from "../../../components/PdfThemePicker";
import type { PdfReadingTheme } from "../../pdf/readingThemes";
import { createPortal } from "react-dom";
import React from "react";
import { usePdfZoom } from "../../pdf/usePdfZoom";
import { toggleFullScreen, useFullScreen } from "../../layout/fullScreen";
import { PdfReviewPane } from "../review/PdfReviewPane";
import "./readerWorkspace.css";
import {
  ArrowUp,
  ClipboardCheck,
  Copy,
  Download,
  Highlighter,
  type LucideIcon,
  Lightbulb,
  Maximize2,
  MessageSquareText,
  Minimize2,
  PanelRight,
  TableOfContents,
  RotateCcw,
  Sparkles,
  Square,
  StickyNote,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import PdfPreview, { type PdfPreviewOverlay } from "../../../PdfPreview";
import type { AiConfig } from "../../ai/aiConfig";
import type { AgentContext } from "../../ai/aiTools";
import { useAiAgent } from "../../ai/useAiAgent";
import type { PdfAnnotation } from "../domain/PdfAnnotation";
import type { PdfSelection } from "../domain/PdfSelection";
import type { ResearchContext } from "../domain/ResearchEvidence";
import type { ResearchDocument } from "../domain/ResearchDocument";
import {
  buildResearchPrompt,
  readingInstructions,
  resolvePdfSelectionContext,
} from "../context/ResearchContextService";
import { pagesNamed, paperInstructions, textFor } from "../context/paperText";
import { readPdfText } from "../../paperAgents/pdfText";
import { errorText, textLimit } from "../../paperAgents/useAgentTask";
import { useEscape } from "../../../useEscape";
import {
  createPdfSelection,
  elementFromNode,
  jumpToAnchor,
  normalizedText,
  pageInView,
  wholePage,
} from "./pdfSelection";
import {
  createAnnotationFromSelection,
  deletePdfAnnotation,
  loadPdfAnnotations,
  savePdfAnnotation,
} from "../annotations/AnnotationStore";
import { markedLines } from "./markedLines";
import { useNoteHover } from "./NoteHover";
import { placesOf, placeText, type NotePlace } from "./notePlaces";
import { loadPdfOutline, type OutlineEntry } from "./pdfOutline";
import {
  buildPdfReviewText,
  downloadTextFile,
  pdfReviewFileName,
} from "./ResearchReviewExport";

interface ResearchPdfReaderProps {
  document: ResearchDocument;
  data: Uint8Array;
  scale: number;
  rotation?: number;
  config: AiConfig;
  agentContext: AgentContext;
  isDesktop: boolean;
  onOpenSettings: () => void;
  pdfReadingTheme?: PdfReadingTheme;
  onPdfReadingThemeChange?: (theme: PdfReadingTheme) => void;
  /** A bar that is there already and takes the tools; null while it is not. */
  toolsInto?: HTMLElement | null;
  /** One more tab beside the paper, with a button of its own above it. */
  extraPane?: {
    /** In sight from the start: something happens there. */
    startsOpen?: boolean;
    label: string;
    icon: LucideIcon;
    /** Something there is worth a look. */
    mark?: boolean;
    title: string;
    content: React.ReactNode;
  };
}

type ReaderPane = "notes" | "ask" | "review" | "extra";
const panes: { id: ReaderPane; label: string; icon: LucideIcon }[] = [
  { id: "notes", label: "Notes", icon: StickyNote },
  { id: "ask", label: "Ask AI", icon: MessageSquareText },
  { id: "review", label: "Review", icon: ClipboardCheck },
];
/** Lines longer than this on screen are hard to follow. */
const widestPage = 900;
const firstQuestions = [
  "What is the main idea?",
  "How was it tested?",
  "Where are its limits?",
];
const noteSize = { width: 320, height: 210 };

interface ToolbarState {
  selection: PdfSelection;
  top: number;
  left: number;
  /** Where the selection ends, for the note under it. */
  bottom: number;
}

function annotationOverlays(
  annotations: PdfAnnotation[],
  focusedAnnotationId: string | null,
): PdfPreviewOverlay[] {
  return annotations.flatMap((annotation) => [
    {
      id: annotation.id,
      pageNumber: annotation.pageNumber,
      rects: markedLines(annotation.anchor.geometry),
      className: [
        `pdf-annotation-${annotation.type}`,
        `pdf-annotation-${annotation.color ?? "yellow"}`,
        focusedAnnotationId === annotation.id ? "pdf-annotation-focus" : "",
      ]
        .filter(Boolean)
        .join(" "),
      title:
        annotation.type === "note"
          ? annotation.comment || "Note"
          : annotation.anchor.quote.exact,
    },
  ]);
}

function contextOverlays(context: ResearchContext | null): PdfPreviewOverlay[] {
  if (!context) return [];
  return [
    {
      id: `research-context:${context.primarySource.anchorId}`,
      pageNumber: context.primarySource.pageNumber,
      rects: markedLines(context.primarySource.boundingRects),
      className: "pdf-annotation-evidence",
      title: "Current AI evidence",
    },
  ];
}

function isResearchAiReady(config: AiConfig, isDesktop: boolean): boolean {
  if (config.provider === "off") return false;
  if (config.provider === "cloud") return config.cloud.credentialConfigured;
  if (!isDesktop) return false;
  if (config.provider === "local") return config.modelDownloaded;
  return true;
}

export const ResearchPdfReader: React.FC<ResearchPdfReaderProps> = ({
  document,
  data,
  scale: startScale,
  rotation = 0,
  config,
  agentContext,
  isDesktop,
  onOpenSettings,
  pdfReadingTheme = "original",
  onPdfReadingThemeChange,
  toolsInto,
  extraPane,
}) => {
  const [annotations, setAnnotations] = React.useState<PdfAnnotation[]>(() =>
    loadPdfAnnotations(document.id),
  );
  const [toolbar, setToolbar] = React.useState<ToolbarState | null>(null);
  const [activeContext, setActiveContext] = React.useState<ResearchContext | null>(
    null,
  );
  const [question, setQuestion] = React.useState("");
  const [noteDraft, setNoteDraft] = React.useState("");
  const [noteAt, setNoteAt] = React.useState<ToolbarState | null>(null);
  const pageNoteRef = React.useRef<HTMLButtonElement | null>(null);
  // Back to where the keyboard was, once the note is written.
  const onPage = noteAt?.selection.text === "";
  React.useEffect(() => {
    if (!onPage) return;
    const button = pageNoteRef.current;
    return () => button?.focus();
  }, [onPage]);
  const [focusedAnnotationId, setFocusedAnnotationId] = React.useState<string | null>(
    null,
  );
  const [outline, setOutline] = React.useState<OutlineEntry[]>([]);
  React.useEffect(() => {
    let current = true;
    setOutline([]);
    // Without an outline the reader works the same.
    loadPdfOutline(data).then(
      (entries) => current && setOutline(entries),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [data]);
  const readerRef = React.useRef<HTMLDivElement | null>(null);
  const scrollRef = React.useRef<HTMLDivElement | null>(null);
  const [pane, setPane] = React.useState<ReaderPane>(
    extraPane?.startsOpen ? "extra" : "notes",
  );
  // The paper alone, until something else is asked for.
  const [sideOpen, setSideOpen] = React.useState(Boolean(extraPane?.startsOpen));
  const [outlineOpen, setOutlineOpen] = React.useState(false);
  const [places, setPlaces] = React.useState<Record<string, NotePlace>>({});
  React.useEffect(() => {
    let current = true;
    // Without it a note still has its page.
    placesOf(data, annotations, outline).then(
      (found) => current && setPlaces(found),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [annotations, data, outline]);
  const fullScreen = useFullScreen();

  // The zoom belongs to this paper; the compiled PDF beside it keeps its own.
  const [scale, setScale] = React.useState(startScale);
  /** Until the reader picks a size, the page fits the room there is. */
  const ownSize = React.useRef(false);
  const [settled, setSettled] = React.useState(false);
  const zoom = usePdfZoom({
    surface: scrollRef,
    scale,
    onScale: setScale,
    onStart: () => {
      ownSize.current = true;
      setToolbar(null);
    },
  });
  const scaleRef = React.useRef(scale);
  scaleRef.current = scale;
  const fitting = React.useCallback(() => {
    const surface = scrollRef.current;
    const width = surface
      ?.querySelector<HTMLElement>(".pdf-page")
      ?.getBoundingClientRect().width;
    if (!surface || !width || surface.clientWidth < 120) return null;
    return (scaleRef.current * Math.min(surface.clientWidth - 48, widestPage)) / width;
  }, []);
  const { show } = zoom;
  React.useEffect(() => {
    const surface = scrollRef.current;
    if (!surface) return;
    let tries = 0;
    const fit = () => {
      const next = ownSize.current ? null : fitting();
      // What is at the top stays there: a paper opens on its title.
      const room = surface.getBoundingClientRect();
      if (next) show(next, { x: room.left + surface.clientWidth / 2, y: room.top });
      return next !== null;
    };
    // The first page has no size until the PDF is read.
    const timer = window.setInterval(() => {
      if (!fit() && !ownSize.current && (tries += 1) < 250) return;
      window.clearInterval(timer);
      setSettled(true);
    }, 40);
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(fit);
    observer?.observe(surface);
    return () => {
      window.clearInterval(timer);
      observer?.disconnect();
    };
  }, [data, fitting, show]);
  const fitWidth = () => {
    ownSize.current = false;
    const next = fitting();
    if (next) zoom.glideTo(next);
  };
  const questionInputRef = React.useRef<HTMLTextAreaElement | null>(null);
  const ready = isResearchAiReady(config, isDesktop);
  /** Pages that are really there. */
  const named = (answer: string) => pagesNamed(answer, 2000);
  useEscape(noteAt ? () => setNoteAt(null) : toolbar && (() => setToolbar(null)));
  const { messages, isRunning, status, send, abort, reset } = useAiAgent(
    config,
    agentContext,
    `research-ai:${document.id}`,
  );

  React.useEffect(() => {
    setAnnotations(loadPdfAnnotations(document.id));
    setToolbar(null);
    setActiveContext(null);
    setQuestion("");
    setNoteDraft("");
    setNoteAt(null);
  }, [document.id]);

  const saveAnnotation = React.useCallback((annotation: PdfAnnotation) => {
    savePdfAnnotation(annotation);
    setAnnotations(loadPdfAnnotations(annotation.documentId));
  }, []);

  const removeAnnotation = React.useCallback(
    (annotation: PdfAnnotation) => {
      deletePdfAnnotation(document.id, annotation.id);
      setAnnotations(loadPdfAnnotations(document.id));
    },
    [document.id],
  );

  const resolveSelection = React.useCallback(
    (selection: PdfSelection) => resolvePdfSelectionContext(document, selection),
    [document],
  );

  const handleSelectionCapture = React.useCallback(() => {
    window.setTimeout(() => {
      const selection = window.getSelection();
      if (!selection || selection.rangeCount === 0 || selection.isCollapsed) {
        setToolbar(null);
        return;
      }
      const text = normalizedText(selection.toString());
      if (!text) return;
      const range = selection.getRangeAt(0);
      const readerElement = readerRef.current;
      if (
        readerElement &&
        !readerElement.contains(elementFromNode(range.commonAncestorContainer))
      ) {
        return;
      }
      const pdfSelection = createPdfSelection(document.id, range, text);
      if (!pdfSelection) return;
      const rects = Array.from(range.getClientRects()).filter(
        (rect) => rect.width > 1 && rect.height > 1,
      );
      const [firstRect] = rects;
      setToolbar({
        selection: pdfSelection,
        left: Math.min(
          window.innerWidth - 190,
          Math.max(190, (firstRect?.left ?? 24) + (firstRect?.width ?? 0) / 2),
        ),
        top: Math.max(16, (firstRect?.top ?? 80) - 48),
        bottom: Math.max(...rects.map(({ bottom }) => bottom), 80),
      });
    }, 0);
  }, [document]);

  const attachSelection = React.useCallback(
    (selection: PdfSelection) => {
      const context = resolveSelection(selection);
      setActiveContext(context);
      setToolbar(null);
      setPane("ask");
      setSideOpen(true);
      return context;
    },
    [resolveSelection],
  );

  const askSelection = React.useCallback(
    (selection: PdfSelection) => {
      attachSelection(selection);
      setQuestion("");
      window.setTimeout(() => questionInputRef.current?.focus(), 0);
    },
    [attachSelection],
  );

  const highlightSelection = React.useCallback(
    (selection: PdfSelection) => {
      const annotation = createAnnotationFromSelection(selection, {
        type: "highlight",
        color: "yellow",
      });
      saveAnnotation(annotation);
      setToolbar(null);
      window.getSelection()?.removeAllRanges();
    },
    [saveAnnotation],
  );

  const saveNote = () => {
    const comment = noteDraft.trim();
    if (!noteAt || !comment) return;
    saveAnnotation(
      createAnnotationFromSelection(noteAt.selection, {
        type: "note",
        color: "blue",
        comment,
      }),
    );
    setNoteAt(null);
    setNoteDraft("");
    window.getSelection()?.removeAllRanges();
  };

  /** The text of the paper, read for the first question about all of it. */
  const paperPages = React.useRef<{ of: Uint8Array; pages: Promise<string[]> } | null>(
    null,
  );
  const [opening, setOpening] = React.useState(false);
  const [askProblem, setAskProblem] = React.useState("");
  const askPaper = async (asked: string) => {
    if (paperPages.current?.of !== data)
      paperPages.current = {
        of: data,
        pages: readPdfText(data).then(({ pages }) => pages),
      };
    const mine = paperPages.current;
    setOpening(true);
    setAskProblem("");
    try {
      const pages = await mine.pages;
      if (paperPages.current !== mine) return;
      if (!pages.join("").trim())
        throw new Error("This PDF has no text to read. It may be a scan.");
      const before = messages.filter(({ role }) => role === "user").slice(-2);
      const { text, whole } = textFor(
        // "And why?" is about what was asked before.
        [asked, ...before.map(({ text: earlier }) => earlier)].join(" "),
        pages,
        textLimit(config),
      );
      void send(asked, {
        displayText: asked,
        reading: paperInstructions(
          document.metadata.title || document.name,
          text,
          whole,
        ),
      });
    } catch (reason) {
      paperPages.current = null;
      setQuestion(asked);
      setAskProblem(errorText(reason));
    } finally {
      setOpening(false);
    }
  };
  const submitQuestion = (asked = question.trim()) => {
    if (!ready || isRunning || opening || !asked) return;
    setQuestion("");
    if (!activeContext) {
      void askPaper(asked);
      return;
    }
    void send(buildResearchPrompt(activeContext, "ask", asked), {
      displayText: asked,
      reading: readingInstructions,
    });
  };
  const explain = () => {
    if (!activeContext || !ready || isRunning) return;
    void send(buildResearchPrompt(activeContext, "explain"), {
      displayText: "Explain this",
      reading: readingInstructions,
    });
  };

  const copySelection = React.useCallback(
    (selection: PdfSelection) => {
      const text = `"${selection.text}"\n— ${document.metadata.title || document.name}, p. ${
        selection.pageNumber
      }`;
      void navigator.clipboard?.writeText(text);
      setToolbar(null);
    },
    [document.metadata.title, document.name],
  );

  const saveAsText = async () => {
    const found = await placesOf(data, annotations, outline).catch(() => places);
    downloadTextFile(
      pdfReviewFileName(document),
      buildPdfReviewText(document, annotations, found),
    );
  };

  const overlays = React.useMemo(
    () => [
      ...annotationOverlays(annotations, focusedAnnotationId),
      ...contextOverlays(activeContext),
    ],
    [activeContext, annotations, focusedAnnotationId],
  );

  const comments = useNoteHover(annotations, Boolean(toolbar || noteAt));

  const showOutline = outline.length > 0 && outlineOpen;
  // Full screen shows the reader alone, so it brings its own bar then.
  const hasOwnBar = toolsInto === undefined || fullScreen;
  const tools = (
    <div
      className="research-review-actions"
      aria-label="Review tools"
      data-tour-id="review-view"
    >
      <div className="reader-zoom" role="group" aria-label="Zoom">
        <button
          type="button"
          onClick={() => zoom.step(-1)}
          title="Zoom out"
          aria-label="Zoom out"
        >
          <ZoomOut size={16} />
        </button>
        <button
          type="button"
          className="reader-zoom-value"
          onClick={fitWidth}
          title="Fit to the window"
          aria-label={`Zoom ${Math.round(scale)}%. Fit to the window`}
        >
          {Math.round(scale)}%
        </button>
        <button
          type="button"
          onClick={() => zoom.step(1)}
          title="Zoom in"
          aria-label="Zoom in"
        >
          <ZoomIn size={16} />
        </button>
      </div>
      {onPdfReadingThemeChange ? (
        <PdfThemePicker value={pdfReadingTheme} onChange={onPdfReadingThemeChange} />
      ) : null}
      <button
        type="button"
        onClick={() => void toggleFullScreen(readerRef.current)}
        title={fullScreen ? "Leave full screen" : "Full screen"}
        aria-label={fullScreen ? "Leave full screen" : "Full screen"}
      >
        {fullScreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
      </button>
      {outline.length ? (
        <button
          type="button"
          aria-pressed={outlineOpen}
          title="Contents"
          aria-label="Contents"
          onClick={() => setOutlineOpen((open) => !open)}
        >
          <TableOfContents size={16} />
        </button>
      ) : null}
      {extraPane ? (
        <button
          type="button"
          className="reader-extra-button"
          data-mark={extraPane.mark || undefined}
          aria-pressed={sideOpen && pane === "extra"}
          title={extraPane.title}
          aria-label={extraPane.title}
          onClick={() => {
            setSideOpen(!(sideOpen && pane === "extra"));
            setPane("extra");
          }}
        >
          <extraPane.icon size={16} />
        </button>
      ) : null}
      <button
        type="button"
        className="reader-side-button"
        data-tour-id="review-side-button"
        aria-pressed={sideOpen}
        title="Notes and review"
        aria-label={`Notes and review, ${annotations.length} ${
          annotations.length === 1 ? "note" : "notes"
        }`}
        onClick={() => setSideOpen((open) => !open)}
      >
        <PanelRight size={16} />
        {annotations.length ? <small>{annotations.length}</small> : null}
      </button>
    </div>
  );
  return (
    <div
      ref={readerRef}
      className={`research-reader ${showOutline ? "has-outline" : ""} ${
        sideOpen ? "has-side" : ""
      } ${hasOwnBar ? "" : "has-no-bar"}`}
      onMouseUp={handleSelectionCapture}
      onKeyUp={(event) => {
        if (event.key === "Escape") {
          setToolbar(null);
          comments.hide();
        } else handleSelectionCapture();
      }}
    >
      {hasOwnBar ? (
        <div className="research-review-command-strip">
          <div className="research-review-mode">
            <strong>{document.metadata.title || document.name}</strong>
          </div>
          {tools}
        </div>
      ) : toolsInto ? (
        createPortal(tools, toolsInto)
      ) : null}
      {showOutline ? (
        <aside className="research-outline" aria-label="Contents">
          <div className="research-outline-section">
            {outline.map((entry, index) => (
              <button
                type="button"
                key={index}
                title={`Page ${entry.pageNumber}`}
                onClick={() => jumpToAnchor(entry.pageNumber, [])}
              >
                {entry.title}
              </button>
            ))}
          </div>
        </aside>
      ) : null}

      <main
        className="research-pdf-stage"
        data-tour-id="review-pages"
        data-detail-tour="review-paper"
        aria-label={`${document.name} reader`}
      >
        <div
          className="research-pdf-scroll"
          ref={scrollRef}
          tabIndex={0}
          role="region"
          aria-label="PDF"
          data-settled={settled || undefined}
          onScroll={() => {
            if (toolbar) setToolbar(null);
            comments.hide();
          }}
          {...comments.surface}
        >
          <PdfPreview
            data={data}
            scale={scale}
            rotation={rotation}
            target={null}
            overlays={overlays}
          />
        </div>
      </main>

      <aside
        className="research-assistant"
        data-tour-id="review-side"
        aria-label="Notes and review"
        hidden={!sideOpen}
      >
        <div className="reader-tabs" role="tablist" aria-label="Notes and review">
          {[
            ...panes,
            ...(extraPane ? [{ id: "extra" as const, ...extraPane }] : []),
          ].map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`reader-tab-${id}`}
              data-tour-id={`review-tab-${id}`}
              aria-selected={pane === id}
              aria-controls={`reader-pane-${id}`}
              onClick={() => setPane(id)}
            >
              <Icon size={14} aria-hidden="true" />
              {label}
              {id === "notes" && annotations.length ? (
                <small>{annotations.length}</small>
              ) : null}
            </button>
          ))}
        </div>

        {extraPane ? (
          <div
            id="reader-pane-extra"
            className="reader-pane"
            role="tabpanel"
            aria-labelledby="reader-tab-extra"
            hidden={pane !== "extra"}
          >
            {extraPane.content}
          </div>
        ) : null}
        <div
          id="reader-pane-notes"
          className="reader-pane"
          role="tabpanel"
          aria-labelledby="reader-tab-notes"
          hidden={pane !== "notes"}
        >
          <section className="research-annotation-list" aria-label="Annotations">
            <button
              ref={pageNoteRef}
              type="button"
              className="research-page-note"
              onClick={(event) => {
                const { top, left, bottom } =
                  event.currentTarget.getBoundingClientRect();
                const page = scrollRef.current ? pageInView(scrollRef.current) : 1;
                setToolbar(null);
                setNoteDraft("");
                setNoteAt({
                  selection: wholePage(document.id, page),
                  top,
                  left,
                  bottom,
                });
              }}
            >
              <StickyNote size={15} aria-hidden="true" />
              Note on this page
            </button>
            {annotations.length === 0 ? (
              <div className="research-assistant-empty">
                <StickyNote size={34} strokeWidth={1.4} aria-hidden="true" />
                <p>Select text to write a note</p>
              </div>
            ) : (
              annotations.map((annotation) => (
                <article key={annotation.id}>
                  <button
                    type="button"
                    className="research-annotation-body"
                    onClick={() => {
                      setFocusedAnnotationId(annotation.id);
                      jumpToAnchor(annotation.pageNumber, annotation.anchor.geometry);
                    }}
                  >
                    <span title={places[annotation.id]?.section || undefined}>
                      {placeText(annotation.pageNumber, places[annotation.id])}
                    </span>
                    {annotation.comment ? <em>{annotation.comment}</em> : null}
                    {annotation.anchor.quote.exact ? (
                      <q>{annotation.anchor.quote.exact.slice(0, 120)}</q>
                    ) : null}
                  </button>
                  <button
                    type="button"
                    className="research-annotation-delete"
                    onClick={() => removeAnnotation(annotation)}
                    aria-label="Delete annotation"
                  >
                    <Trash2 size={13} />
                  </button>
                </article>
              ))
            )}
          </section>
          {annotations.length ? (
            <div className="pdf-review-actions reader-save-notes">
              <button type="button" onClick={() => void saveAsText()}>
                <Download size={14} aria-hidden="true" />
                Save as text
              </button>
            </div>
          ) : null}
        </div>

        <div
          id="reader-pane-ask"
          className="reader-pane"
          role="tabpanel"
          aria-labelledby="reader-tab-ask"
          hidden={pane !== "ask"}
        >
          {activeContext ? (
            <div className="research-context-chip">
              <button
                type="button"
                className="research-context-main"
                onClick={() =>
                  jumpToAnchor(
                    activeContext.primarySource.pageNumber,
                    activeContext.primarySource.boundingRects,
                  )
                }
              >
                <span>Page {activeContext.primarySource.pageNumber}</span>
                <q>{activeContext.primarySource.textQuote.slice(0, 180)}</q>
              </button>
              <button
                type="button"
                className="research-context-remove"
                onClick={() => setActiveContext(null)}
                aria-label="Remove PDF context"
              >
                <X size={13} />
              </button>
            </div>
          ) : null}
          {!ready || (!activeContext && !messages.length && !opening) ? (
            <div className="research-assistant-empty">
              {ready ? (
                <>
                  <MessageSquareText size={34} strokeWidth={1.4} aria-hidden="true" />
                  <p>Ask anything about this paper</p>
                  <div className="reader-questions">
                    {firstQuestions.map((asked) => (
                      <button
                        key={asked}
                        type="button"
                        onClick={() => submitQuestion(asked)}
                      >
                        {asked}
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                <>
                  <Sparkles size={34} strokeWidth={1.4} aria-hidden="true" />
                  <p>Ask the AI about this paper</p>
                  <button type="button" onClick={onOpenSettings}>
                    Set Up AI
                  </button>
                </>
              )}
            </div>
          ) : null}

          <div className="research-ai-messages">
            {messages.map((message) => (
              <div key={message.id} className={`research-ai-message ${message.role}`}>
                <span>{message.role === "user" ? "You" : "AI"}</span>
                {message.role === "assistant" && message.text ? (
                  <AiMessageMarkdown text={message.text} />
                ) : (
                  <p>{message.text || (message.pending ? "…" : "")}</p>
                )}
                {message.role === "assistant" && named(message.text).length ? (
                  <div className="reader-pages">
                    {named(message.text).map((page) => (
                      <button
                        key={page}
                        type="button"
                        className="research-evidence-link"
                        onClick={() => jumpToAnchor(page, [])}
                      >
                        p. {page}
                      </button>
                    ))}
                  </div>
                ) : message.role === "assistant" && activeContext ? (
                  <button
                    type="button"
                    className="research-evidence-link"
                    onClick={() =>
                      jumpToAnchor(
                        activeContext.primarySource.pageNumber,
                        activeContext.primarySource.boundingRects,
                      )
                    }
                  >
                    p. {activeContext.primarySource.pageNumber}
                  </button>
                ) : null}
              </div>
            ))}
            {opening ? (
              <div className="research-ai-status">Reading the paper…</div>
            ) : isRunning && status ? (
              <div className="research-ai-status">{status}</div>
            ) : null}
            {askProblem ? <p role="alert">{askProblem}</p> : null}
          </div>

          {ready && activeContext && !messages.length ? (
            <button type="button" className="reader-explain" onClick={explain}>
              <Lightbulb size={14} aria-hidden="true" />
              Explain this
            </button>
          ) : null}
          <div className="research-question-box" hidden={!ready}>
            <textarea
              ref={questionInputRef}
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              placeholder={
                activeContext ? "Ask about this passage" : "Ask about the paper"
              }
              aria-label="Your question"
              onKeyDown={(event) => {
                if (
                  event.key !== "Enter" ||
                  event.shiftKey ||
                  event.nativeEvent.isComposing
                )
                  return;
                event.preventDefault();
                submitQuestion();
              }}
              disabled={!ready}
              rows={2}
            />
            {isRunning ? (
              <button type="button" aria-label="Stop" title="Stop" onClick={abort}>
                <Square size={13} fill="currentColor" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                aria-label="Ask"
                title="Ask"
                onClick={() => submitQuestion()}
                disabled={!ready || opening || !question.trim()}
              >
                <ArrowUp size={17} strokeWidth={2.4} aria-hidden="true" />
              </button>
            )}
          </div>
          {messages.length ? (
            <button type="button" className="reader-new-thread" onClick={reset}>
              <RotateCcw size={12} aria-hidden="true" />
              Start over
            </button>
          ) : null}
        </div>

        <div
          id="reader-pane-review"
          className="reader-pane"
          role="tabpanel"
          aria-labelledby="reader-tab-review"
          hidden={pane !== "review"}
        >
          <PdfReviewPane
            key={document.id}
            document={document}
            data={data}
            annotations={annotations}
            places={places}
            config={config}
            ready={ready}
            onOpenSettings={onOpenSettings}
            onShowPage={(page) => jumpToAnchor(page, [])}
            onAsk={() => {
              setPane("ask");
              window.setTimeout(() => questionInputRef.current?.focus(), 0);
            }}
            onShowNote={(id) => {
              const annotation = annotations.find((item) => item.id === id);
              if (!annotation) return;
              setFocusedAnnotationId(id);
              jumpToAnchor(annotation.pageNumber, annotation.anchor.geometry);
            }}
          />
        </div>
      </aside>

      {toolbar ? (
        <div
          className="pdf-selection-toolbar"
          style={{ top: toolbar.top, left: toolbar.left }}
          role="toolbar"
          aria-label="PDF selection actions"
          onMouseDown={(event) => event.stopPropagation()}
          onMouseUp={(event) => event.stopPropagation()}
        >
          <button type="button" onClick={() => highlightSelection(toolbar.selection)}>
            <Highlighter size={15} aria-hidden="true" />
            Highlight
          </button>
          <button
            type="button"
            onClick={() => {
              setNoteAt(toolbar);
              setNoteDraft("");
              setToolbar(null);
            }}
          >
            <StickyNote size={15} aria-hidden="true" />
            Note
          </button>
          <button type="button" onClick={() => askSelection(toolbar.selection)}>
            <Sparkles size={15} aria-hidden="true" />
            Ask AI
          </button>
          <button
            type="button"
            title="Copy"
            aria-label="Copy"
            onClick={() => copySelection(toolbar.selection)}
          >
            <Copy size={15} aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {comments.bubble}

      {noteAt ? (
        <form
          className="reader-note"
          aria-label={`Note on page ${noteAt.selection.pageNumber}`}
          style={{
            left: Math.min(
              window.innerWidth - noteSize.width - 16,
              Math.max(16, noteAt.left - noteSize.width / 2),
            ),
            top: Math.max(
              16,
              Math.min(window.innerHeight - noteSize.height, noteAt.bottom + 8),
            ),
            width: noteSize.width,
          }}
          onMouseUp={(event) => event.stopPropagation()}
          onKeyUp={(event) => event.stopPropagation()}
          onSubmit={(event) => {
            event.preventDefault();
            saveNote();
          }}
        >
          <q>
            {noteAt.selection.text.slice(0, 90) ||
              `Page ${noteAt.selection.pageNumber}`}
          </q>
          <textarea
            value={noteDraft}
            onChange={(event) => setNoteDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") setNoteAt(null);
              if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) saveNote();
            }}
            placeholder="Your comment"
            aria-label="Your comment"
            rows={4}
            autoFocus
          />
          <div>
            <button type="button" onClick={() => setNoteAt(null)}>
              Cancel
            </button>
            <button type="submit" className="primary" disabled={!noteDraft.trim()}>
              Save
            </button>
          </div>
        </form>
      ) : null}
    </div>
  );
};
