/*
 * Reads a PDF of the library: it opens where the person stopped, fills in the
 * trail of pages as they are read, and keeps highlights and comments. All of
 * that is saved with the item in the library; the PDF itself is not changed.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Check,
  Copy,
  MessageSquarePlus,
  MessageSquareText,
  Pencil,
  RotateCcw,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  annotationColors,
  shareRead,
  type Annotation,
  type AnnotationColor,
  type Item,
} from "../../../electron/library/types";
import { sortedAnnotations } from "../../../electron/library/comments";
import PdfPreview, { type PdfPreviewOverlay } from "../../PdfPreview";
import { PdfThemePicker } from "../../components/PdfThemePicker";
import type { PdfReadingTheme } from "../pdf/readingThemes";
import { usePdfZoom } from "../pdf/usePdfZoom";
import {
  createPdfSelection,
  elementFromNode,
  normalizedText,
} from "../pdfResearch/reader/pdfSelection";
import { CommentsMenu } from "./CommentsMenu";
import { PageTrail } from "./ReadingProgress";
import { errorText, IconButton, LoadingLine, Notice } from "./ui";
import { idleAfterMs, lastBodyPage, secondsToRead } from "./readingSignals";
import type { Report } from "./useLibraryDrag";
import { creatorSummary, year } from "./view";

/** The line of the window a person reads at: a third of the way down. */
const readingLine = 0.35;
const saveDelay = 1000;
/** The space around a page, and how far a wide window enlarges it (percent). */
const pageMargins = 64;
const largestFit = 140;

const colorNames: Record<AnnotationColor, string> = {
  yellow: "Yellow",
  green: "Green",
  blue: "Blue",
  pink: "Pink",
  orange: "Orange",
};

type Draft = Pick<Annotation, "page" | "color" | "quote" | "comment" | "rects"> & {
  id?: string;
};

interface Place {
  page: number;
  offset: number;
}

const pageElements = (container: HTMLElement) => [
  ...container.querySelectorAll<HTMLElement>(".pdf-page[data-page-number]"),
];

/** Where the reading line is; between two pages, the one above it. */
function placeIn(container: HTMLElement): Place | null {
  const bounds = container.getBoundingClientRect();
  if (!bounds.height) return null;
  const line = bounds.top + bounds.height * readingLine;
  let place: Place | null = null;
  for (const element of pageElements(container)) {
    const page = element.getBoundingClientRect();
    if (!page.height || (place && page.top > line)) break;
    place = {
      page: Number(element.dataset.pageNumber),
      offset: Math.min(1, Math.max(0, (line - page.top) / page.height)),
    };
  }
  return place;
}

/** Pages mostly on the screen, or that fill most of it. */
function pagesOnScreen(container: HTMLElement): number[] {
  const bounds = container.getBoundingClientRect();
  if (!bounds.height) return [];
  return pageElements(container)
    .filter((element) => {
      const page = element.getBoundingClientRect();
      const shown =
        Math.min(page.bottom, bounds.bottom) - Math.max(page.top, bounds.top);
      return shown > 0 && shown >= 0.5 * Math.min(page.height, bounds.height);
    })
    .map((element) => Number(element.dataset.pageNumber));
}

export function PaperReader({
  item,
  attachmentId,
  active,
  theme,
  onThemeChange,
  onClose,
  onToast,
}: {
  item: Item;
  attachmentId: string;
  /** Whether the reader is on the screen: time counts only then. */
  active: boolean;
  theme: PdfReadingTheme;
  onThemeChange?: (theme: PdfReadingTheme) => void;
  onClose: () => void;
  onToast: Report;
}) {
  const start = useRef(
    item.attachments.find((entry) => entry.id === attachmentId)?.reading,
  ).current;
  const [data, setData] = useState<Uint8Array | null>(null);
  const [problem, setProblem] = useState("");
  const [scale, setScale] = useState(110);
  const [pages, setPages] = useState(start?.pages ?? 0);
  const [place, setPlace] = useState<Place>({
    page: start?.page ?? 1,
    offset: start?.offset ?? 0,
  });
  const [seen, setSeen] = useState<ReadonlySet<number>>(() => new Set(start?.seen));
  /** The page the references start on; null until it is found. */
  const [body, setBody] = useState<number | null>(start?.body ?? null);
  const [selection, setSelection] = useState<{
    draft: Draft;
    top: number;
    left: number;
  } | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const [panel, setPanel] = useState(true);
  const [pageText, setPageText] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  /** Where to go once the pages have their size; null when there. */
  const goingRef = useRef<Place | null>({
    page: start?.page ?? 1,
    offset: start?.offset ?? 0,
  });
  const fittedRef = useRef(false);
  const finished = Boolean(item.finishedAt);
  const library = () => window.latexdo.library;

  useEffect(() => {
    let current = true;
    void library()
      .readPdf(item.id, attachmentId)
      .then((bytes) => {
        if (current) setData(bytes);
      })
      .catch((reason: unknown) => {
        if (current) setProblem(errorText(reason));
      });
    return () => {
      current = false;
    };
  }, [item.id, attachmentId]);

  // Pages get their size one after another: wait for all of them, then go to
  // the saved place.
  useEffect(() => {
    if (!data) return;
    const wanted = String(scale / 100);
    const timer = setInterval(() => {
      const container = scrollRef.current;
      if (!container?.clientHeight) return;
      const elements = pageElements(container);
      const sized = elements.every(
        (element) =>
          element.style.height &&
          element.style.getPropertyValue("--scale-factor") === wanted,
      );
      if (!elements.length || !sized) return;
      setPages(elements.length);
      const going = goingRef.current;
      if (!going) return;
      const target = elements[Math.min(going.page, elements.length) - 1];
      const bounds = target.getBoundingClientRect();
      if (!fittedRef.current) {
        // Opened as wide as the window has room for.
        fittedRef.current = true;
        const room = container.clientWidth - pageMargins;
        const fit = Math.floor(((room / bounds.width) * scale) / 5) * 5;
        if (room > 0 && fit !== scale)
          return setScale(Math.min(largestFit, Math.max(50, fit)));
      }
      container.scrollTop +=
        bounds.top +
        going.offset * bounds.height -
        container.getBoundingClientRect().top -
        container.clientHeight * readingLine;
      goingRef.current = null;
    }, 80);
    return () => clearInterval(timer);
  }, [data, scale]);

  const track = useCallback(() => {
    setSelection(null);
    if (goingRef.current || !scrollRef.current) return;
    const next = placeIn(scrollRef.current);
    if (next) setPlace(next);
  }, []);

  // Which pages have been on the screen long enough.
  useEffect(() => {
    if (!active || !data) return;
    const time = new Map<number, number>();
    // A paper left open over lunch was not read over lunch.
    let lastSign = Date.now();
    const sign = () => {
      lastSign = Date.now();
    };
    const signs = ["pointermove", "pointerdown", "wheel", "keydown"] as const;
    for (const name of signs) window.addEventListener(name, sign, { passive: true });
    const timer = setInterval(() => {
      const container = scrollRef.current;
      if (
        !container ||
        goingRef.current ||
        document.visibilityState === "hidden" ||
        Date.now() - lastSign > idleAfterMs
      )
        return;
      const elements = pageElements(container);
      const end = lastBodyPage(elements);
      if (end) setBody(end);
      const read = pagesOnScreen(container).filter((page) => {
        time.set(page, (time.get(page) ?? 0) + 1);
        return time.get(page)! >= secondsToRead(elements[page - 1]);
      });
      setSeen((current) =>
        read.every((page) => current.has(page))
          ? current
          : new Set([...current, ...read]),
      );
    }, 1000);
    return () => {
      clearInterval(timer);
      for (const name of signs) window.removeEventListener(name, sign);
    };
  }, [active, data]);

  // Reaching the end marks the paper as read, and says so.
  const wasFinishedRef = useRef(finished);
  const askedRef = useRef(false);
  useEffect(() => {
    const byItself = finished && !wasFinishedRef.current && !askedRef.current;
    wasFinishedRef.current = finished;
    askedRef.current = false;
    if (byItself)
      onToast("You read this paper to the end, so it is marked as read.", () => {
        askedRef.current = true;
        setSeen(new Set());
        return window.latexdo.library.setFinished([item.id], false);
      });
  }, [finished, item.id, onToast]);

  // Saved a moment after the last move, and when the reader closes.
  const unsavedRef = useRef<(() => void) | null>(null);
  const firstRef = useRef(true);
  useEffect(() => {
    if (!pages || goingRef.current) return;
    const reading = {
      ...place,
      pages,
      seen: [...seen],
      ...(body && body < pages ? { body } : {}),
    };
    const save = () => {
      unsavedRef.current = null;
      void window.latexdo.library
        .saveReading(item.id, attachmentId, reading)
        .catch((reason: unknown) => setProblem(errorText(reason)));
    };
    unsavedRef.current = save;
    // Opening it is already worth remembering: "last read" is now.
    const timer = setTimeout(save, firstRef.current ? 0 : saveDelay);
    firstRef.current = false;
    return () => clearTimeout(timer);
  }, [place, pages, seen, body, item.id, attachmentId]);
  useEffect(() => {
    const flush = () => unsavedRef.current?.();
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, []);

  /** To the top of a page, or to a highlight at that height on it. */
  const goTo = (page: number, y?: number) => {
    const container = scrollRef.current;
    const target = container && pageElements(container)[page - 1];
    if (!target) return;
    const bounds = target.getBoundingClientRect();
    container.scrollTop +=
      bounds.top -
      container.getBoundingClientRect().top +
      (y === undefined
        ? -12
        : y * bounds.height - container.clientHeight * readingLine);
  };
  const zoom = usePdfZoom({ surface: scrollRef, scale, onScale: setScale });

  const annotations = useMemo(
    () =>
      sortedAnnotations(item).filter((entry) => entry.attachmentId === attachmentId),
    [item, attachmentId],
  );
  const overlays = useMemo(
    () =>
      annotations.map(
        (entry): PdfPreviewOverlay => ({
          id: entry.id,
          pageNumber: entry.page,
          rects: entry.rects,
          className: [
            "pdf-annotation-highlight",
            `pdf-annotation-${entry.color}`,
            focused === entry.id ? "pdf-annotation-focus" : "",
          ]
            .filter(Boolean)
            .join(" "),
        }),
      ),
    [annotations, focused],
  );
  const commented = useMemo(
    () => new Set(annotations.map((entry) => entry.page)),
    [annotations],
  );

  const attempt = (work: Promise<unknown>) =>
    void work.catch((reason: unknown) => setProblem(errorText(reason)));
  const save = async (value: Draft) => {
    const saved = await library().saveAnnotation(item.id, { ...value, attachmentId });
    // Nobody comments on a page they did not read.
    setSeen((current) => new Set([...current, value.page]));
    setFocused(saved.id);
    setDraft(null);
    setSelection(null);
    window.getSelection()?.removeAllRanges();
  };
  const remove = (entry: Annotation) =>
    attempt(
      library()
        .deleteAnnotation(item.id, entry.id)
        .then(() =>
          onToast(entry.comment ? "Comment deleted." : "Highlight deleted.", () =>
            library().saveAnnotation(item.id, entry),
          ),
        ),
    );

  const capture = () =>
    // The browser finishes the selection after the mouse is released.
    setTimeout(() => {
      const chosen = window.getSelection();
      if (!chosen?.rangeCount || chosen.isCollapsed) return setSelection(null);
      const range = chosen.getRangeAt(0);
      if (!scrollRef.current?.contains(elementFromNode(range.commonAncestorContainer)))
        return;
      const text = normalizedText(chosen.toString());
      const found = text && createPdfSelection(attachmentId, range, text);
      if (!found) return;
      const first = [...range.getClientRects()].find(
        (rect) => rect.width > 1 && rect.height > 1,
      );
      const reader = scrollRef.current
        .closest(".reflib-reader")!
        .getBoundingClientRect();
      const middle = (first?.left ?? 0) + (first?.width ?? 0) / 2 - reader.left;
      setSelection({
        draft: {
          page: found.pageNumber,
          quote: found.text.slice(0, 5000),
          rects: found.boundingRects.slice(0, 500),
          color: "yellow",
          comment: "",
        },
        left: Math.min(reader.width - 170, Math.max(170, middle)),
        top: Math.max(8, (first?.top ?? 60) - reader.top - 46),
      });
    }, 0);

  /** A click on a highlight shows it in the list. */
  const pick = (event: React.MouseEvent) => {
    const page = (event.target as Element).closest<HTMLElement>(".pdf-page");
    if (!page || !window.getSelection()?.isCollapsed) return;
    const bounds = page.getBoundingClientRect();
    const x = (event.clientX - bounds.left) / bounds.width;
    const y = (event.clientY - bounds.top) / bounds.height;
    const hit = annotations.find(
      (entry) =>
        entry.page === Number(page.dataset.pageNumber) &&
        entry.rects.some(
          (rect) =>
            x >= rect.x &&
            x <= rect.x + rect.width &&
            y >= rect.y &&
            y <= rect.y + rect.height,
        ),
    );
    setFocused(hit?.id ?? null);
    if (hit) setPanel(true);
  };
  useEffect(() => {
    if (focused)
      document
        .getElementById(`reflib-comment-${focused}`)
        ?.scrollIntoView?.({ block: "nearest" });
  }, [focused]);

  const byline = [creatorSummary(item), year(item)].filter(Boolean).join(", ");
  return (
    <section className="reflib-reader" aria-label={`Reading ${item.title}`}>
      <header className="reflib-reader-bar">
        <IconButton icon={ArrowLeft} label="Back to the library" onClick={onClose} />
        <div className="reflib-reader-title">
          <strong title={item.title}>{item.title}</strong>
          <span className="reflib-muted">{byline}</span>
        </div>
        {onThemeChange ? (
          <PdfThemePicker value={theme} onChange={onThemeChange} />
        ) : null}
        <span className="reflib-reader-zoom">
          <IconButton icon={ZoomOut} label="Smaller" onClick={() => zoom.step(-1)} />
          <IconButton icon={ZoomIn} label="Larger" onClick={() => zoom.step(1)} />
        </span>
        <CommentsMenu items={[item]} name={item.title} onToast={onToast} />
        <IconButton
          icon={MessageSquareText}
          label="Comments"
          data-tour-id="reader-comments"
          hint={panel ? "Hides them" : "Shows your highlights and comments"}
          badge={annotations.length}
          aria-pressed={panel}
          onClick={() => setPanel((shown) => !shown)}
        />
      </header>

      {pages ? (
        <div className="reflib-reader-progress" data-tour-id="reader-progress">
          <PageTrail
            pages={pages}
            page={place.page}
            seen={seen}
            commented={commented}
            finished={finished}
            onGo={(page) => goTo(page)}
          />
          <form
            className="reflib-page-field"
            onSubmit={(event) => {
              event.preventDefault();
              const page = Math.round(Number(pageText));
              if (page >= 1 && page <= pages) goTo(page);
              setPageText(null);
            }}
          >
            <input
              className="reflib-input"
              aria-label="Page"
              inputMode="numeric"
              value={pageText ?? place.page}
              onChange={(event) => setPageText(event.target.value)}
              onBlur={() => setPageText(null)}
            />
            <span>of {pages}</span>
          </form>
          <span className="reflib-reader-percent">
            {finished
              ? "Read"
              : `${Math.round(shareRead({ ...place, pages, seen: [...seen], body: body ?? undefined, openedAt: "" }) * 100)}% read`}
          </span>
          <IconButton
            icon={finished ? RotateCcw : Check}
            label={finished ? "Read again" : "Mark as read"}
            hint={finished ? "Starts over: no page counts as read" : undefined}
            onClick={() => {
              askedRef.current = true;
              if (finished) setSeen(new Set());
              attempt(library().setFinished([item.id], !finished));
            }}
          />
        </div>
      ) : null}

      {problem ? (
        <Notice
          tone="error"
          title="That did not work"
          action={
            <button
              type="button"
              className="reflib-link-button"
              onClick={() => setProblem("")}
            >
              Dismiss
            </button>
          }
        >
          {problem}
        </Notice>
      ) : null}
      <LoadingLine active={!data && !problem} />

      <div className="reflib-reader-body" data-panel={panel || undefined}>
        <div
          ref={scrollRef}
          className="reflib-reader-pages"
          data-tour-id="reader-pages"
          data-detail-tour={data ? "library-reader" : undefined}
          tabIndex={0}
          aria-label="PDF"
          onScroll={track}
          onMouseUp={capture}
          onKeyUp={(event) => {
            if (event.shiftKey || event.key === "Shift") capture();
          }}
          onClick={pick}
        >
          {data ? (
            <PdfPreview data={data} scale={scale} target={null} overlays={overlays} />
          ) : null}
        </div>
        {panel ? (
          <aside className="reflib-comments" aria-label="Comments">
            <div className="reflib-comments-head">
              <h2>Comments</h2>
              <IconButton
                icon={MessageSquarePlus}
                label={`Comment on page ${place.page}`}
                onClick={() =>
                  setDraft({
                    page: place.page,
                    quote: "",
                    rects: [],
                    color: "yellow",
                    comment: "",
                  })
                }
              />
            </div>
            {draft && !draft.id ? (
              <CommentForm
                draft={draft}
                onCancel={() => setDraft(null)}
                onSave={(value) => attempt(save(value))}
              />
            ) : null}
            {!annotations.length && !draft ? (
              <p className="reflib-muted">
                Select text in the paper to highlight it or to comment on it.
              </p>
            ) : null}
            <ul>
              {annotations.map((entry) => (
                <li
                  key={entry.id}
                  id={`reflib-comment-${entry.id}`}
                  data-color={entry.color}
                  data-focused={focused === entry.id || undefined}
                >
                  {draft?.id === entry.id ? (
                    <CommentForm
                      draft={draft}
                      onCancel={() => setDraft(null)}
                      onSave={(value) => attempt(save(value))}
                    />
                  ) : (
                    <>
                      <button
                        type="button"
                        className="reflib-comment-main"
                        aria-label={`Go to page ${entry.page}: ${entry.comment || entry.quote}`}
                        onClick={() => {
                          setFocused(entry.id);
                          goTo(entry.page, entry.rects[0]?.y);
                        }}
                      >
                        <span className="reflib-muted">Page {entry.page}</span>
                        {entry.quote ? <q>{entry.quote}</q> : null}
                        {entry.comment ? <span>{entry.comment}</span> : null}
                      </button>
                      <span className="reflib-comment-actions">
                        <button
                          type="button"
                          className="reflib-icon-button reflib-small"
                          aria-label={entry.comment ? "Edit comment" : "Add a comment"}
                          title={entry.comment ? "Edit" : "Add a comment"}
                          onClick={() => setDraft(entry)}
                        >
                          <Pencil size={12} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="reflib-icon-button reflib-small"
                          aria-label="Delete"
                          title="Delete"
                          onClick={() => remove(entry)}
                        >
                          <Trash2 size={12} aria-hidden="true" />
                        </button>
                      </span>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </aside>
        ) : null}
      </div>

      {selection ? (
        <div
          className="pdf-selection-toolbar"
          role="toolbar"
          aria-label="Selected text"
          style={{ top: selection.top, left: selection.left }}
          // Pressing a button must not drop the selection first.
          onMouseDown={(event) => event.preventDefault()}
        >
          {annotationColors.map((color) => (
            <button
              key={color}
              type="button"
              className="reflib-color"
              data-color={color}
              aria-label={`Highlight in ${colorNames[color].toLowerCase()}`}
              title={`Highlight in ${colorNames[color].toLowerCase()}`}
              onClick={() => attempt(save({ ...selection.draft, color }))}
            />
          ))}
          <button
            type="button"
            onClick={() => {
              setPanel(true);
              setDraft(selection.draft);
              setSelection(null);
            }}
          >
            <MessageSquarePlus size={14} aria-hidden="true" /> Comment
          </button>
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard
                .writeText(selection.draft.quote)
                .then(() => onToast("Copied."));
              setSelection(null);
            }}
          >
            <Copy size={14} aria-hidden="true" /> Copy
          </button>
        </div>
      ) : null}
    </section>
  );
}

function CommentForm({
  draft,
  onSave,
  onCancel,
}: {
  draft: Draft;
  onSave: (draft: Draft) => void;
  onCancel: () => void;
}) {
  const [comment, setComment] = useState(draft.comment);
  const [color, setColor] = useState(draft.color);
  const usable = Boolean(comment.trim() || draft.quote);
  const submit = () => {
    if (usable) onSave({ ...draft, comment: comment.trim(), color });
  };
  return (
    <form
      className="reflib-comment-form"
      data-color={color}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <span className="reflib-muted">Page {draft.page}</span>
      {draft.quote ? <q>{draft.quote}</q> : null}
      <textarea
        className="reflib-input"
        aria-label="Comment"
        placeholder="What do you think of this?"
        autoFocus
        rows={4}
        maxLength={20_000}
        value={comment}
        onChange={(event) => setComment(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            submit();
          }
          if (event.key === "Escape") onCancel();
        }}
      />
      <div className="reflib-add-actions">
        {draft.quote ? (
          <span role="group" aria-label="Color" className="reflib-colors">
            {annotationColors.map((entry) => (
              <button
                key={entry}
                type="button"
                className="reflib-color"
                data-color={entry}
                aria-label={colorNames[entry]}
                aria-pressed={entry === color}
                onClick={() => setColor(entry)}
              />
            ))}
          </span>
        ) : null}
        <button
          type="submit"
          className="reflib-button reflib-primary"
          disabled={!usable}
        >
          Save
        </button>
        <button
          type="button"
          className="reflib-icon-button"
          aria-label="Cancel"
          onClick={onCancel}
        >
          <X size={14} aria-hidden="true" />
        </button>
      </div>
    </form>
  );
}
