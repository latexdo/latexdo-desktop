// The text a person selected on a PDF page, with where it is on that page.
import type { PdfRect } from "../domain/PdfAnchor";
import type { PdfSelection } from "../domain/PdfSelection";

/** Enough to find the words again. */
const textContextWindow = 220;
/** Enough to understand them. */
const readingWindow = 1_800;

function makeSelectionId(): string {
  return `pdfsel_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function normalizedText(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

export function elementFromNode(node: Node | null): Element | null {
  if (!node) return null;
  return node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
}

function pageElementFromRange(range: Range): HTMLElement | null {
  const fromAncestor = elementFromNode(range.commonAncestorContainer)?.closest(
    ".pdf-page",
  );
  if (fromAncestor instanceof HTMLElement) return fromAncestor;

  const firstRect = Array.from(range.getClientRects()).find(
    (rect) => rect.width > 1 && rect.height > 1,
  );
  if (!firstRect) return null;
  const element = window.document.elementFromPoint(
    firstRect.left + firstRect.width / 2,
    firstRect.top + firstRect.height / 2,
  );
  const fromPoint = element?.closest(".pdf-page");
  return fromPoint instanceof HTMLElement ? fromPoint : null;
}

function rectsForRange(range: Range, pageElement: HTMLElement): PdfRect[] {
  const pageBounds = pageElement.getBoundingClientRect();
  if (pageBounds.width <= 0 || pageBounds.height <= 0) return [];

  return Array.from(range.getClientRects())
    .map((rect) => {
      const left = Math.max(rect.left, pageBounds.left);
      const top = Math.max(rect.top, pageBounds.top);
      const right = Math.min(rect.right, pageBounds.right);
      const bottom = Math.min(rect.bottom, pageBounds.bottom);
      return {
        x: (left - pageBounds.left) / pageBounds.width,
        y: (top - pageBounds.top) / pageBounds.height,
        width: Math.max(0, right - left) / pageBounds.width,
        height: Math.max(0, bottom - top) / pageBounds.height,
      };
    })
    .filter((rect) => rect.width > 0.001 && rect.height > 0.001);
}

export function createPdfSelection(
  documentId: string,
  range: Range,
  selectedText: string,
): PdfSelection | null {
  const pageElement = pageElementFromRange(range);
  if (!pageElement) return null;
  const pageNumber = Number(pageElement.dataset.pageNumber);
  if (!Number.isFinite(pageNumber) || pageNumber <= 0) return null;

  const rects = rectsForRange(range, pageElement);
  if (!rects.length) return null;

  const pageText = normalizedText(
    pageElement.querySelector(".textLayer")?.textContent ??
      pageElement.textContent ??
      "",
  );
  const exact = normalizedText(selectedText);
  const textStart = pageText.indexOf(exact);
  const textEnd = textStart >= 0 ? textStart + exact.length : -1;

  return {
    id: makeSelectionId(),
    documentId,
    pageNumber,
    text: exact,
    ranges:
      textStart >= 0
        ? [{ pageNumber, start: textStart, end: textEnd }]
        : [{ pageNumber, start: 0, end: exact.length }],
    boundingRects: rects,
    anchor: {
      pageNumber,
      quote: {
        exact,
        prefix:
          textStart > 0
            ? pageText.slice(Math.max(0, textStart - textContextWindow), textStart)
            : undefined,
        suffix:
          textEnd >= 0
            ? pageText.slice(
                textEnd,
                Math.min(pageText.length, textEnd + textContextWindow),
              )
            : undefined,
      },
      textPosition:
        textStart >= 0
          ? { start: textStart, end: Math.max(textStart, textEnd) }
          : undefined,
      geometry: rects,
    },
    contextBefore:
      textStart > 0
        ? pageText.slice(Math.max(0, textStart - readingWindow), textStart)
        : undefined,
    contextAfter:
      textEnd >= 0
        ? pageText.slice(textEnd, Math.min(pageText.length, textEnd + readingWindow))
        : undefined,
    createdAt: Date.now(),
  };
}

/** The page in the middle of what is seen. */
export function pageInView(surface: HTMLElement): number {
  const bounds = surface.getBoundingClientRect();
  const middle = bounds.top + bounds.height / 2;
  let seen = 1;
  for (const page of surface.querySelectorAll<HTMLElement>(
    ".pdf-page[data-page-number]",
  )) {
    if (page.getBoundingClientRect().top > middle) break;
    seen = Number(page.dataset.pageNumber) || seen;
  }
  return seen;
}

/** A whole page, for who cannot drag over its words. */
export function wholePage(documentId: string, pageNumber: number): PdfSelection {
  return {
    id: makeSelectionId(),
    documentId,
    pageNumber,
    text: "",
    ranges: [],
    boundingRects: [],
    anchor: { pageNumber, quote: { exact: "" }, geometry: [] },
    createdAt: Date.now(),
  };
}

export function jumpToAnchor(pageNumber: number, rects: PdfRect[]) {
  const page = window.document.querySelector<HTMLElement>(
    `.pdf-page[data-page-number="${pageNumber}"]`,
  );
  page?.scrollIntoView({ behavior: "smooth", block: "center" });
  if (!page || rects.length === 0) return;
  page.classList.remove("pdf-page-evidence-pulse");
  window.setTimeout(() => page.classList.add("pdf-page-evidence-pulse"), 20);
}
