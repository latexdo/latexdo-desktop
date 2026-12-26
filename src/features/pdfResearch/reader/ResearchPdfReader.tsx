import { PdfThemePicker } from "../../../components/PdfThemePicker";
import type { PdfReadingTheme } from "../../pdf/readingThemes";
import React from "react";
import { PdfWheelZoom } from "../../../components/PdfWheelZoom";
import { toggleFullScreen, useFullScreen } from "../../layout/fullScreen";
import { PdfReviewPane } from "../review/PdfReviewPane";
import "./readerWorkspace.css";
import {
  ArrowUp,
  BookOpenText,
  Bot,
  ClipboardCheck,
  Copy,
  Download,
  Highlighter,
  type LucideIcon,
  Maximize2,
  MessageSquareText,
  Minimize2,
  PanelLeft,
  RotateCcw,
  Sparkles,
  Square,
  StickyNote,
  TextSelect,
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
  resolvePdfSelectionContext,
} from "../context/ResearchContextService";
import {
  createPdfSelection,
  elementFromNode,
  jumpToAnchor,
  normalizedText,
} from "./pdfSelection";
import {
  createAnnotationFromSelection,
  deletePdfAnnotation,
  loadPdfAnnotations,
  savePdfAnnotation,
} from "../annotations/AnnotationStore";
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
}

type ReaderPane = "notes" | "ask" | "review";
const panes: { id: ReaderPane; label: string; icon: LucideIcon }[] = [
  { id: "notes", label: "Notes", icon: StickyNote },
  { id: "ask", label: "Ask AI", icon: MessageSquareText },
  { id: "review", label: "Review", icon: ClipboardCheck },
];
const clampScale = (scale: number) => Math.min(400, Math.max(30, Math.round(scale)));

interface ToolbarState {
  selection: PdfSelection;
  top: number;
  left: number;
}

function annotationOverlays(
  annotations: PdfAnnotation[],
  focusedAnnotationId: string | null,
): PdfPreviewOverlay[] {
  return annotations.flatMap((annotation) => [
    {
      id: annotation.id,
      pageNumber: annotation.pageNumber,
      rects: annotation.anchor.geometry,
      className: [
        `pdf-annotation-${annotation.type}`,
        `pdf-annotation-${annotation.color ?? "yellow"}`,
        focusedAnnotationId === annotation.id ? "pdf-annotation-focus" : "",
      ]
        .filter(Boolean)
        .join(" "),
      title:
        annotation.type === "note"
          ? annotation.comment || "Research note"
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
      rects: context.primarySource.boundingRects,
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
  const [noteSelection, setNoteSelection] = React.useState<PdfSelection | null>(null);
  const [focusedAnnotationId, setFocusedAnnotationId] = React.useState<string | null>(
    null,
  );
  const [reviewExportStatus, setReviewExportStatus] = React.useState("");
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
  const [pane, setPane] = React.useState<ReaderPane>("notes");
  const [outlineOpen, setOutlineOpen] = React.useState(true);
  const fullScreen = useFullScreen();

  // The zoom belongs to this paper; the compiled PDF beside it keeps its own.
  const [scale, setScale] = React.useState(startScale);
  const placeRef = React.useRef<number | null>(null);
  const zoomTo = React.useCallback((next: (scale: number) => number) => {
    const surface = scrollRef.current;
    if (surface?.scrollHeight)
      placeRef.current =
        (surface.scrollTop + surface.clientHeight / 2) / surface.scrollHeight;
    setToolbar(null);
    setScale((current) => clampScale(next(current)));
  }, []);
  // The pages are drawn again at the new size: stay at the same line.
  React.useEffect(() => {
    const surface = scrollRef.current;
    const pages = surface?.firstElementChild;
    const place = placeRef.current;
    if (!surface || !pages || place === null || typeof ResizeObserver === "undefined")
      return;
    const observer = new ResizeObserver(() => {
      surface.scrollTop = place * surface.scrollHeight - surface.clientHeight / 2;
    });
    observer.observe(pages);
    const timer = window.setTimeout(() => {
      observer.disconnect();
      placeRef.current = null;
    }, 1200);
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, [scale]);
  // Opened no wider than the room there is; from then on the size is the reader's.
  React.useEffect(() => {
    const surface = scrollRef.current;
    if (!surface) return;
    let tries = 0;
    const timer = window.setInterval(() => {
      const width = surface
        .querySelector<HTMLElement>(".pdf-page")
        ?.getBoundingClientRect().width;
      if (!width && (tries += 1) < 100) return;
      window.clearInterval(timer);
      const room = surface.clientWidth - 48;
      if (width && room > 0 && width > room)
        setScale((current) => clampScale((current * room) / width));
    }, 100);
    return () => window.clearInterval(timer);
  }, [data]);
  const fitWidth = () => {
    const surface = scrollRef.current;
    const width = surface
      ?.querySelector<HTMLElement>(".pdf-page")
      ?.getBoundingClientRect().width;
    if (surface && width)
      zoomTo((current) => (current * (surface.clientWidth - 48)) / width);
  };
  const questionInputRef = React.useRef<HTMLTextAreaElement | null>(null);
  const ready = isResearchAiReady(config, isDesktop);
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
    setNoteSelection(null);
    setReviewExportStatus("");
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
      const firstRect = Array.from(range.getClientRects()).find(
        (rect) => rect.width > 1 && rect.height > 1,
      );
      setToolbar({
        selection: pdfSelection,
        left: Math.min(
          window.innerWidth - 360,
          Math.max(16, (firstRect?.left ?? 24) + (firstRect?.width ?? 0) / 2),
        ),
        top: Math.max(16, (firstRect?.top ?? 80) - 48),
      });
    }, 0);
  }, [document]);

  const attachSelection = React.useCallback(
    (selection: PdfSelection) => {
      const context = resolveSelection(selection);
      setActiveContext(context);
      setToolbar(null);
      setPane("ask");
      return context;
    },
    [resolveSelection],
  );

  const explainSelection = React.useCallback(
    (selection: PdfSelection) => {
      const context = attachSelection(selection);
      if (!ready) return;
      void send(buildResearchPrompt(context, "explain"), {
        displayText: "Explain this passage",
      });
    },
    [attachSelection, ready, send],
  );

  const askSelection = React.useCallback(
    (selection: PdfSelection) => {
      attachSelection(selection);
      setQuestion("");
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
      setFocusedAnnotationId(annotation.id);
      setToolbar(null);
      setPane("notes");
      window.getSelection()?.removeAllRanges();
    },
    [saveAnnotation],
  );

  const startNote = React.useCallback(
    (selection: PdfSelection) => {
      setNoteSelection(selection);
      setNoteDraft("");
      setPane("notes");
      setActiveContext(resolvePdfSelectionContext(document, selection));
      setToolbar(null);
    },
    [document],
  );

  const saveNote = React.useCallback(() => {
    if (!noteSelection) return;
    const annotation = createAnnotationFromSelection(noteSelection, {
      type: "note",
      color: "blue",
      comment: noteDraft.trim() || "Research note",
    });
    saveAnnotation(annotation);
    setFocusedAnnotationId(annotation.id);
    setNoteSelection(null);
    setNoteDraft("");
    window.getSelection()?.removeAllRanges();
  }, [noteDraft, noteSelection, saveAnnotation]);

  const submitQuestion = React.useCallback(() => {
    if (!activeContext || !ready || isRunning) return;
    const prompt = buildResearchPrompt(
      activeContext,
      "ask",
      question.trim() || "Explain why this matters.",
    );
    const displayText = question.trim() || "Why does this matter?";
    setQuestion("");
    void send(prompt, { displayText });
  }, [activeContext, isRunning, question, ready, send]);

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

  const generateReview = React.useCallback(() => {
    const fileName = pdfReviewFileName(document);
    downloadTextFile(fileName, buildPdfReviewText(document, annotations));
    setReviewExportStatus(`Generated ${fileName}`);
  }, [annotations, document]);

  const overlays = React.useMemo(
    () => [
      ...annotationOverlays(annotations, focusedAnnotationId),
      ...contextOverlays(activeContext),
    ],
    [activeContext, annotations, focusedAnnotationId],
  );

  const notes = annotations.filter((annotation) => annotation.type === "note");
  const highlights = annotations.filter(
    (annotation) => annotation.type === "highlight",
  );

  const showOutline = outline.length > 0 && outlineOpen;
  return (
    <div
      ref={readerRef}
      className={`research-reader ${showOutline ? "has-outline" : ""}`}
      onMouseUp={handleSelectionCapture}
      onKeyUp={handleSelectionCapture}
    >
      <div className="research-review-command-strip">
        <div className="research-review-mode">
          {outline.length ? (
            <button
              type="button"
              className="small-icon"
              aria-pressed={outlineOpen}
              title={outlineOpen ? "Hide the outline" : "Show the outline"}
              aria-label="Outline"
              onClick={() => setOutlineOpen((open) => !open)}
            >
              <PanelLeft size={15} />
            </button>
          ) : (
            <BookOpenText size={15} />
          )}
          <strong>{document.metadata.title || document.name}</strong>
          <small>
            {highlights.length} highlights · {notes.length} notes
          </small>
        </div>
        <div className="research-review-actions" aria-label="Review tools">
          {onPdfReadingThemeChange ? (
            <PdfThemePicker
              value={pdfReadingTheme}
              onChange={onPdfReadingThemeChange}
            />
          ) : null}
          <div className="reader-zoom" role="group" aria-label="Zoom">
            <button
              type="button"
              onClick={() => zoomTo((current) => current - 10)}
              title="Zoom out"
              aria-label="Zoom out"
            >
              <ZoomOut size={15} />
            </button>
            <button
              type="button"
              className="reader-zoom-value"
              onClick={fitWidth}
              title="Fit the page to the width"
              aria-label={`Zoom ${scale}%. Fit the page to the width`}
            >
              {scale}%
            </button>
            <button
              type="button"
              onClick={() => zoomTo((current) => current + 10)}
              title="Zoom in"
              aria-label="Zoom in"
            >
              <ZoomIn size={15} />
            </button>
          </div>
          <button
            type="button"
            disabled={!toolbar}
            onClick={() => toolbar && highlightSelection(toolbar.selection)}
            title="Highlight the selection"
            aria-label="Highlight"
          >
            <Highlighter size={15} />
          </button>
          <button
            type="button"
            disabled={!toolbar}
            onClick={() => toolbar && startNote(toolbar.selection)}
            title="Add a note to the selection"
            aria-label="Note"
          >
            <StickyNote size={15} />
          </button>
          <button
            type="button"
            disabled={annotations.length === 0}
            onClick={generateReview}
            title="Save your notes and highlights as a text file"
            aria-label="Generate review"
          >
            <Download size={15} />
          </button>
          <button
            type="button"
            onClick={() => void toggleFullScreen(readerRef.current)}
            title={fullScreen ? "Leave full screen" : "Full screen"}
            aria-label={fullScreen ? "Leave full screen" : "Full screen"}
          >
            {fullScreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </button>
        </div>
      </div>
      {showOutline ? (
        <aside className="research-outline" aria-label="Reader navigation">
          <div className="research-outline-section">
            <span>Outline</span>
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

      <main className="research-pdf-stage" aria-label={`${document.name} reader`}>
        <div className="research-pdf-scroll" ref={scrollRef}>
          <PdfPreview
            data={data}
            scale={scale}
            rotation={rotation}
            target={null}
            overlays={overlays}
          />
        </div>
        <PdfWheelZoom
          surface={scrollRef}
          onStep={(direction) => zoomTo((current) => current + direction * 10)}
        />
      </main>

      <aside className="research-assistant" aria-label="Review workspace">
        <div className="reader-tabs" role="tablist" aria-label="Review workspace">
          {panes.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`reader-tab-${id}`}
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

        <div
          id="reader-pane-notes"
          className="reader-pane"
          role="tabpanel"
          aria-labelledby="reader-tab-notes"
          hidden={pane !== "notes"}
        >
          {noteSelection ? (
            <div className="research-note-editor">
              <span>Note on p.{noteSelection.pageNumber}</span>
              <q>{noteSelection.text.slice(0, 120)}</q>
              <textarea
                value={noteDraft}
                onChange={(event) => setNoteDraft(event.target.value)}
                placeholder="Write your interpretation, question, or link to your own work..."
                rows={4}
                autoFocus
              />
              <div>
                <button type="button" onClick={() => setNoteSelection(null)}>
                  Cancel
                </button>
                <button type="button" className="primary" onClick={saveNote}>
                  Save note
                </button>
              </div>
            </div>
          ) : null}

          <section className="research-annotation-list" aria-label="Annotations">
            <h3>Your notes and highlights</h3>
            {reviewExportStatus ? (
              <p className="research-review-export-status">{reviewExportStatus}</p>
            ) : null}
            {annotations.length === 0 ? (
              <p>Select text in the paper to highlight it or write a note.</p>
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
                    <span>
                      {annotation.type === "note" ? "Note" : "Highlight"} · p.
                      {annotation.pageNumber}
                    </span>
                    <q>{annotation.anchor.quote.exact.slice(0, 120)}</q>
                    {annotation.comment ? <em>{annotation.comment}</em> : null}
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
                <span>
                  {document.name} · p.{activeContext.primarySource.pageNumber}
                </span>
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
          {!ready || (!activeContext && !messages.length) ? (
            <div className="research-assistant-empty">
              {ready ? (
                <>
                  <TextSelect size={34} strokeWidth={1.4} aria-hidden="true" />
                  <p>Select text to ask about it</p>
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
                <p>{message.text || (message.pending ? "…" : "")}</p>
                {message.role === "assistant" && activeContext ? (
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
            {isRunning && status ? (
              <div className="research-ai-status">{status}</div>
            ) : null}
          </div>

          <div
            className="research-question-box"
            hidden={!ready || (!activeContext && !isRunning)}
          >
            <textarea
              ref={questionInputRef}
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              placeholder="Ask about this passage"
              disabled={!activeContext || !ready}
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
                onClick={submitQuestion}
                disabled={!activeContext || !ready}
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
            config={config}
            ready={ready}
            onOpenSettings={onOpenSettings}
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
          <button type="button" onClick={() => askSelection(toolbar.selection)}>
            <MessageSquareText size={14} />
            Ask
          </button>
          <button type="button" onClick={() => explainSelection(toolbar.selection)}>
            <Bot size={14} />
            Explain
          </button>
          <button type="button" onClick={() => highlightSelection(toolbar.selection)}>
            <Highlighter size={14} />
            Highlight
          </button>
          <button type="button" onClick={() => startNote(toolbar.selection)}>
            <StickyNote size={14} />
            Note
          </button>
          <button type="button" onClick={() => copySelection(toolbar.selection)}>
            <Copy size={14} />
            Copy
          </button>
          <button
            type="button"
            aria-label="Close selection toolbar"
            onClick={() => setToolbar(null)}
          >
            <X size={14} />
          </button>
        </div>
      ) : null}
    </div>
  );
};
