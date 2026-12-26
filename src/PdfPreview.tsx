import { StampLink } from "./features/pdf/StampLink";
import {
  GlobalWorkerOptions,
  TextLayer,
  getDocument,
  type PDFDocumentProxy,
  type RenderTask,
} from "pdfjs-dist";
import { MessageSquareText } from "lucide-react";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { useCallback, useEffect, useRef, useState } from "react";
import type { SyncTexBox, SyncTexPdfLocation } from "./types";
import {
  contextAt,
  contextScore,
  normalizeWord,
  textWords,
  wordSimilarity,
  type WordContext,
} from "./features/pdf/wordMatch";

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface PdfClickLocation {
  page: number;
  x: number;
  y: number;
  word?: string;
  /** The clicked word's neighbours, to find the exact occurrence in the source. */
  before?: string[];
  after?: string[];
}

export interface PdfPreviewRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PdfPreviewOverlay {
  id: string;
  pageNumber: number;
  rects: PdfPreviewRect[];
  className?: string;
  title?: string;
}

export interface PdfReviewMarker {
  id: string;
  pageNumber: number;
  /** Unrotated PDF points measured from the top-left corner. */
  x: number;
  y: number;
  title: string;
}

interface PdfPreviewProps {
  data: Uint8Array;
  scale: number;
  rotation?: number;
  target: SyncTexPdfLocation | null;
  onNavigate?: (location: PdfClickLocation) => void;
  overlays?: PdfPreviewOverlay[];
  reviewMarkers?: PdfReviewMarker[];
  onReviewMarkerClick?: (id: string) => void;
}

interface PdfPageProps {
  document: PDFDocumentProxy;
  pageNumber: number;
  scale: number;
  rotation: number;
  target: SyncTexPdfLocation | null;
  onNavigate?: (location: PdfClickLocation) => void;
  overlays: PdfPreviewOverlay[];
  reviewMarkers: PdfReviewMarker[];
  onReviewMarkerClick?: (id: string) => void;
}

/** Pages this far outside the visible area are drawn ahead of scrolling. */
const pagePreloadMargin = "1200px 0px";

function scrollParent(element: HTMLElement): HTMLElement | null {
  for (let node = element.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if (overflowY === "auto" || overflowY === "scroll") return node;
  }
  return null;
}

/** True once the page is on screen or about to be; drawing waits for it. */
function useNearViewport(ref: React.RefObject<HTMLElement | null>): boolean {
  const [near, setNear] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    if (typeof IntersectionObserver === "undefined") {
      setNear(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => setNear(entries.some((entry) => entry.isIntersecting)),
      { root: scrollParent(element), rootMargin: pagePreloadMargin },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return near;
}

interface HighlightRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface PageWordPart {
  node: Text;
  start: number;
  end: number;
}

interface PageWord {
  word: string;
  norm: string;
  parts: PageWordPart[];
}

/**
 * The words of a rendered page in reading order. A word broken by a hyphen at
 * the end of a PDF line ("vex-" / "ingly") is joined into one.
 */
function pageWords(textLayer: HTMLElement): PageWord[] {
  const words: PageWord[] = [];
  let hyphenPending = false;
  for (const span of textLayer.querySelectorAll("span")) {
    const node = Array.from(span.childNodes).find(
      (child): child is Text => child.nodeType === Node.TEXT_NODE,
    );
    const text = node?.textContent ?? "";
    if (!node || !text) continue;
    const found = textWords(text);
    found.forEach((item, index) => {
      const part = { node, start: item.start, end: item.end };
      const previous = words[words.length - 1];
      if (hyphenPending && index === 0 && previous) {
        previous.word += item.word;
        previous.norm = normalizeWord(previous.word);
        previous.parts.push(part);
      } else {
        words.push({ word: item.word, norm: normalizeWord(item.word), parts: [part] });
      }
      hyphenPending = false;
    });
    const last = found[found.length - 1];
    if (last && /^[-\u00ad\u2010]\s*$/.test(text.slice(last.end))) hyphenPending = true;
    else if (text.trim()) hyphenPending = false;
  }
  return words;
}

function partRect(part: PageWordPart, pageBounds: DOMRect): HighlightRect {
  const range = document.createRange();
  range.setStart(part.node, part.start);
  range.setEnd(part.node, part.end);
  const bounds = range.getBoundingClientRect();
  return {
    left: bounds.left - pageBounds.left,
    top: bounds.top - pageBounds.top,
    width: bounds.width,
    height: bounds.height,
  };
}

/** The word under a click, with its neighbours on the page. */
function wordAtPoint(
  event: React.MouseEvent,
  textLayer: HTMLElement | null,
): WordContext | undefined {
  const element = event.target instanceof Element ? event.target : null;
  const span = element?.closest(".textLayer span");
  if (!(span instanceof HTMLElement) || !textLayer) {
    return undefined;
  }
  const node = Array.from(span.childNodes).find(
    (child): child is Text => child.nodeType === Node.TEXT_NODE,
  );
  if (!node) return undefined;

  const pointDocument = document as Document & {
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
  };
  const range = pointDocument.caretRangeFromPoint?.(event.clientX, event.clientY);
  let offset = range?.startContainer === node ? range.startOffset : -1;
  if (offset < 0) {
    const bounds = span.getBoundingClientRect();
    const ratio =
      bounds.width > 0
        ? Math.min(1, Math.max(0, (event.clientX - bounds.left) / bounds.width))
        : 0;
    offset = Math.round((node.textContent ?? "").length * ratio);
  }

  const words = pageWords(textLayer);
  let best = -1;
  let bestDistance = Infinity;
  words.forEach((word, index) => {
    for (const part of word.parts) {
      if (part.node !== node) continue;
      const distance =
        offset < part.start
          ? part.start - offset
          : offset > part.end
            ? offset - part.end
            : 0;
      if (distance < bestDistance) {
        best = index;
        bestDistance = distance;
      }
    }
  });
  return best < 0 ? undefined : contextAt(words, best);
}

function boxRect(box: SyncTexBox, cssScale: number): HighlightRect {
  return {
    left: box.h * cssScale,
    top: (box.v - box.height) * cssScale,
    width: box.width * cssScale,
    height: box.height * cssScale,
  };
}

function distanceToRect(x: number, y: number, rect: HighlightRect): number {
  const dx = Math.max(rect.left - x, 0, x - (rect.left + rect.width));
  const dy = Math.max(rect.top - y, 0, y - (rect.top + rect.height));
  return Math.hypot(dx, dy);
}

/**
 * The exact occurrence of the source word on this page: same word, same
 * neighbours, closest to the lines SyncTeX named.
 */
/** Where a rectangle of the upright page is on the page as it is turned. */
function turnRect(
  rect: HighlightRect,
  rotation: number,
  page: { width: number; height: number },
): HighlightRect {
  const { left, top, width, height } = rect;
  switch (((rotation % 360) + 360) % 360) {
    case 90:
      return {
        left: page.height - top - height,
        top: left,
        width: height,
        height: width,
      };
    case 180:
      return {
        left: page.width - left - width,
        top: page.height - top - height,
        width,
        height,
      };
    case 270:
      return {
        left: top,
        top: page.width - left - width,
        width: height,
        height: width,
      };
    default:
      return rect;
  }
}

function findWordHighlight(
  textLayer: HTMLElement,
  pageElement: HTMLElement,
  target: SyncTexPdfLocation,
  cssScale: number,
  turn: (rect: HighlightRect) => HighlightRect,
): HighlightRect | null {
  if (!target.word) return null;
  const wanted = normalizeWord(target.word);
  const context: WordContext = {
    word: target.word,
    before: target.before ?? [],
    after: target.after ?? [],
  };
  const pageBounds = pageElement.getBoundingClientRect();
  const boxes = (
    target.boxes?.length
      ? target.boxes
      : [{ h: target.h, v: target.v, width: target.width, height: target.height }]
  ).map((box) => turn(boxRect(box, cssScale)));
  const lineHeight = Math.max(
    8,
    ...boxes.map((box) => Math.min(box.width, box.height)),
  );
  const words = pageWords(textLayer);
  let best: { score: number; rect: HighlightRect } | null = null;
  words.forEach((word, index) => {
    const similarity = wordSimilarity(word.norm, wanted);
    if (!similarity) return;
    const rect = partRect(word.parts[0]!, pageBounds);
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    const distance = Math.min(
      ...boxes.map((box) => distanceToRect(centerX, centerY, box)),
    );
    const score =
      similarity * 3 +
      contextScore(words, index, context) * 4 -
      (distance / lineHeight) * 0.5;
    if (!best || score > best.score) best = { score, rect };
  });
  return (best as { rect: HighlightRect } | null)?.rect ?? null;
}

function PdfPage({
  document: pdfDocument,
  pageNumber,
  scale,
  rotation,
  target,
  onNavigate,
  overlays,
  reviewMarkers,
  onReviewMarkerClick,
}: PdfPageProps) {
  const pageRef = useRef<HTMLDivElement | null>(null);
  const pictureRef = useRef<HTMLDivElement | null>(null);
  const textLayerRef = useRef<HTMLDivElement | null>(null);
  const [rendered, setRendered] = useState(false);
  /** In the units of the page, so that it grows with it. */
  const [highlight, setHighlight] = useState<HighlightRect | null>(null);
  const [pageSize, setPageSize] = useState({ width: 0, height: 0 });
  const cssScale = scale / 100;
  const cssScaleRef = useRef(cssScale);
  cssScaleRef.current = cssScale;
  // Only pages near the visible area are drawn. Every page still gets its
  // size up front, so scrolling and the scrollbar behave as before.
  const nearViewport = useNearViewport(pageRef);
  const sideways = rotation % 180 !== 0;
  const width = (sideways ? pageSize.height : pageSize.width) * cssScale;
  const height = (sideways ? pageSize.width : pageSize.height) * cssScale;

  const failed = useCallback(
    (error: unknown) => {
      if ((error as { name?: string }).name !== "RenderingCancelledException")
        console.error(`Could not render PDF page ${pageNumber}`, error);
    },
    [pageNumber],
  );

  // The picture. While the size changes, the old one is stretched: the page is
  // never empty, and a sharp picture takes its place once the zoom rests.
  const drawnFor = useRef<{ document: PDFDocumentProxy; rotation: number } | null>(
    null,
  );
  useEffect(() => {
    const picture = pictureRef.current;
    if (!picture) return;
    let cancelled = false;
    let renderTask: RenderTask | undefined;
    const draw = async () => {
      const page = await pdfDocument.getPage(pageNumber);
      if (cancelled) return;
      const base = page.getViewport({ scale: 1, rotation: 0 });
      setPageSize((size) =>
        size.width === base.width && size.height === base.height
          ? size
          : { width: base.width, height: base.height },
      );
      if (!nearViewport) {
        // Free the drawing of a page far away; it is drawn again when needed.
        for (const old of picture.querySelectorAll("canvas")) {
          old.width = 0;
          old.height = 0;
          old.remove();
        }
        drawnFor.current = null;
        return;
      }
      const viewport = page.getViewport({ scale: cssScale, rotation });
      const outputScale = window.devicePixelRatio || 1;
      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(viewport.width * outputScale);
      canvas.height = Math.floor(viewport.height * outputScale);
      const canvasContext = canvas.getContext("2d");
      if (!canvasContext) {
        throw new Error("Could not create the PDF canvas context.");
      }
      const first = !drawnFor.current;
      // The first time it may be seen being drawn; later it is swapped in.
      if (first) picture.replaceChildren(canvas);
      renderTask = page.render({
        canvasContext,
        viewport,
        transform:
          outputScale === 1 ? undefined : [outputScale, 0, 0, outputScale, 0, 0],
      });
      await renderTask.promise;
      if (cancelled) return;
      if (!first) picture.replaceChildren(canvas);
      drawnFor.current = { document: pdfDocument, rotation };
    };
    const known = drawnFor.current;
    const onlyZoomed = known?.document === pdfDocument && known.rotation === rotation;
    if (known && known.rotation !== rotation) {
      drawnFor.current = null;
      picture.replaceChildren();
    }
    const timer = window.setTimeout(
      () => void draw().catch((error: unknown) => cancelled || failed(error)),
      onlyZoomed && nearViewport ? 140 : 0,
    );
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      renderTask?.cancel();
    };
  }, [cssScale, failed, nearViewport, pageNumber, pdfDocument, rotation]);

  // The text over it. PDF.js sizes it by --scale-factor, so it follows a zoom
  // by itself, and a selection stays.
  useEffect(() => {
    const container = textLayerRef.current;
    if (!container) return;
    let cancelled = false;
    let textLayer: TextLayer | undefined;
    setRendered(false);
    setHighlight(null);
    container.replaceChildren();
    if (!nearViewport) return;
    const write = async () => {
      const page = await pdfDocument.getPage(pageNumber);
      const textContentSource = await page.getTextContent();
      if (cancelled) return;
      textLayer = new TextLayer({
        textContentSource,
        container,
        viewport: page.getViewport({ scale: cssScaleRef.current, rotation }),
      });
      await textLayer.render();
      if (!cancelled) setRendered(true);
    };
    write().catch((error: unknown) => cancelled || failed(error));
    return () => {
      cancelled = true;
      textLayer?.cancel();
    };
  }, [failed, nearViewport, pageNumber, pdfDocument, rotation]);

  useEffect(() => {
    if (!rendered || target?.page !== pageNumber || !pageRef.current) {
      if (target?.page !== pageNumber) {
        setHighlight(null);
      }
      return;
    }

    const cssScale = cssScaleRef.current;
    const targetX = target.x * cssScale;
    const targetY = target.y * cssScale;
    const turn = (rect: HighlightRect) =>
      turnRect(rect, rotation, {
        width: pageSize.width * cssScale,
        height: pageSize.height * cssScale,
      });
    const exactHighlight = textLayerRef.current
      ? findWordHighlight(textLayerRef.current, pageRef.current, target, cssScale, turn)
      : null;
    const place =
      exactHighlight ??
      turn({
        left: Math.max(0, targetX - 4),
        top: Math.max(0, targetY - Math.max(10, target.height * cssScale)),
        width: Math.max(8, Math.min(120, target.width * cssScale)),
        height: Math.max(12, target.height * cssScale),
      });
    setHighlight({
      left: place.left / cssScale,
      top: place.top / cssScale,
      width: place.width / cssScale,
      height: place.height / cssScale,
    });
    pageRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [pageNumber, pageSize, rendered, rotation, target]);

  const mouseDownRef = useRef<{ x: number; y: number } | null>(null);
  const handleClick = (event: React.MouseEvent<HTMLDivElement>) => {
    const start = mouseDownRef.current;
    mouseDownRef.current = null;
    const selection = window.getSelection();
    const dragged =
      start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 5;
    const selectedText =
      selection &&
      !selection.isCollapsed &&
      event.currentTarget.contains(selection.anchorNode);
    if (!onNavigate || event.detail > 1 || dragged || selectedText) {
      return;
    }
    event.preventDefault();
    const bounds = event.currentTarget.getBoundingClientRect();
    const context = wordAtPoint(event, textLayerRef.current);
    const screenX = (event.clientX - bounds.left) / cssScale;
    const screenY = (event.clientY - bounds.top) / cssScale;
    const turn = ((rotation % 360) + 360) % 360;
    const point =
      turn === 90
        ? { x: screenY, y: pageSize.height - screenX }
        : turn === 180
          ? { x: pageSize.width - screenX, y: pageSize.height - screenY }
          : turn === 270
            ? { x: pageSize.width - screenY, y: screenX }
            : { x: screenX, y: screenY };
    onNavigate({
      page: pageNumber,
      ...point,
      ...(context
        ? { word: context.word, before: context.before, after: context.after }
        : {}),
    });
  };

  return (
    <div
      ref={pageRef}
      className={`pdf-page ${onNavigate ? "pdf-page-interactive" : ""}`}
      data-page-number={pageNumber}
      style={
        {
          "--scale-factor": cssScale,
          "--total-scale-factor": cssScale,
          ...(pageSize.width ? { width, height } : {}),
        } as React.CSSProperties
      }
      title={onNavigate ? "Click a word to jump to its TeX source" : undefined}
      onMouseDown={
        onNavigate
          ? (event) => {
              mouseDownRef.current = { x: event.clientX, y: event.clientY };
            }
          : undefined
      }
      onClick={onNavigate ? handleClick : undefined}
    >
      <div ref={pictureRef} className="pdf-page-picture" />
      <div ref={textLayerRef} className="textLayer" />
      {pageNumber === 1 ? (
        <StampLink document={pdfDocument} rotation={rotation} />
      ) : null}
      {overlays.length ? (
        <div className="pdf-user-annotation-layer" aria-hidden="true">
          {overlays.flatMap((overlay) =>
            overlay.rects.map((rect, rectIndex) => (
              <div
                key={`${overlay.id}:${rectIndex}`}
                className={`pdf-user-annotation ${overlay.className ?? ""}`}
                title={overlay.title}
                style={{
                  left: `${rect.x * 100}%`,
                  top: `${rect.y * 100}%`,
                  width: `${rect.width * 100}%`,
                  height: `${rect.height * 100}%`,
                }}
              />
            )),
          )}
        </div>
      ) : null}
      {pageSize.width > 0 && pageSize.height > 0 && onReviewMarkerClick ? (
        <div className="pdf-review-marker-layer">
          {reviewMarkers.map((marker, index) => {
            const x = marker.x / pageSize.width;
            const y = marker.y / pageSize.height;
            const turn = ((rotation % 360) + 360) % 360;
            const point =
              turn === 90
                ? { x: 1 - y, y: x }
                : turn === 180
                  ? { x: 1 - x, y: 1 - y }
                  : turn === 270
                    ? { x: y, y: 1 - x }
                    : { x, y };
            const displayWidth =
              (turn === 90 || turn === 270 ? pageSize.height : pageSize.width) *
              cssScale;
            const displayHeight =
              (turn === 90 || turn === 270 ? pageSize.width : pageSize.height) *
              cssScale;
            // Separate markers for threads that start at the same passage.
            const offset = reviewMarkers
              .slice(0, index)
              .filter(
                (other) =>
                  Math.abs(other.x - marker.x) < 16 &&
                  Math.abs(other.y - marker.y) < 16,
              ).length;
            return (
              <button
                key={marker.id}
                type="button"
                className="pdf-review-marker"
                aria-label={`Open review: ${marker.title}`}
                title={marker.title}
                style={{
                  left: Math.max(
                    12,
                    Math.min(displayWidth - 12, point.x * displayWidth),
                  ),
                  top: Math.max(
                    12,
                    Math.min(displayHeight - 12, point.y * displayHeight + offset * 24),
                  ),
                }}
                onMouseDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation();
                  onReviewMarkerClick(marker.id);
                }}
              >
                <MessageSquareText size={14} aria-hidden="true" />
              </button>
            );
          })}
        </div>
      ) : null}
      {highlight ? (
        <div
          className="pdf-sync-highlight"
          style={{
            left: highlight.left * cssScale,
            top: highlight.top * cssScale,
            width: highlight.width * cssScale,
            height: highlight.height * cssScale,
          }}
        />
      ) : null}
      <span className="pdf-page-number">{pageNumber}</span>
    </div>
  );
}

export default function PdfPreview({
  data,
  scale,
  rotation = 0,
  target,
  onNavigate,
  overlays = [],
  reviewMarkers = [],
  onReviewMarkerClick,
}: PdfPreviewProps) {
  const [pdfDocument, setPdfDocument] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState("");
  // Set while a protected PDF waits for its password, which is never saved.
  const [locked, setLocked] = useState<{
    wrong: boolean;
    open: (password: string) => void;
  } | null>(null);
  const [password, setPassword] = useState("");
  const pdfDocumentRef = useRef<PDFDocumentProxy | null>(null);

  useEffect(() => {
    const loadingTask = getDocument({ data: data.slice() });
    let active = true;
    let loadedDocument: PDFDocumentProxy | null = null;
    setError("");
    setLocked(null);
    // Reason 2 is pdf.js's INCORRECT_PASSWORD.
    loadingTask.onPassword = (open: (password: string) => void, reason: number) => {
      if (active) setLocked({ wrong: reason === 2, open });
    };

    void loadingTask.promise
      .then((document) => {
        loadedDocument = document;
        if (active) {
          const previousDocument = pdfDocumentRef.current;
          if (previousDocument && previousDocument !== document) {
            void previousDocument.destroy();
          }
          pdfDocumentRef.current = document;
          setLocked(null);
          setPassword("");
          setPdfDocument(document);
        } else {
          void document.destroy();
        }
      })
      .catch((loadError: unknown) => {
        if (active) {
          setLocked(null);
          setError(
            loadError instanceof Error ? loadError.message : "Could not load PDF",
          );
        }
      });

    return () => {
      active = false;
      if (!loadedDocument) {
        void loadingTask.destroy();
      }
    };
  }, [data]);

  useEffect(
    () => () => {
      const currentDocument = pdfDocumentRef.current;
      pdfDocumentRef.current = null;
      if (currentDocument) {
        void currentDocument.destroy();
      }
    },
    [],
  );

  if (error) {
    return <div className="pdf-error">{error}</div>;
  }
  if (locked) {
    return (
      <form
        className="pdf-password"
        onSubmit={(event) => {
          event.preventDefault();
          if (password) locked.open(password);
        }}
      >
        <label>
          This PDF is protected. Enter its password to read it.
          <input
            type="password"
            autoComplete="off"
            autoFocus
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </label>
        <button type="submit" disabled={!password}>
          Open
        </button>
        {locked.wrong ? <p role="alert">That password is not right.</p> : null}
      </form>
    );
  }
  if (!pdfDocument) {
    return <div className="pdf-loading">Loading PDF…</div>;
  }

  return (
    <div className="pdf-document">
      {Array.from({ length: pdfDocument.numPages }, (_, index) => (
        <PdfPage
          key={index + 1}
          document={pdfDocument}
          pageNumber={index + 1}
          scale={scale}
          rotation={rotation}
          target={target}
          onNavigate={onNavigate}
          reviewMarkers={reviewMarkers.filter(
            (marker) => marker.pageNumber === index + 1,
          )}
          onReviewMarkerClick={onReviewMarkerClick}
          overlays={overlays.filter((overlay) => overlay.pageNumber === index + 1)}
        />
      ))}
    </div>
  );
}
