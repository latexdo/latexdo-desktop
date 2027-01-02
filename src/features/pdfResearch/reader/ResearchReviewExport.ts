import type { PdfAnnotation } from "../domain/PdfAnnotation";
import type { ResearchDocument } from "../domain/ResearchDocument";
import { placeText, type NotePlace } from "./notePlaces";

function reviewFileStem(value: string): string {
  return (
    value
      .replace(/\.[^.]+$/, "")
      .replace(/[^a-z0-9_-]+/gi, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80) || "paper"
  );
}

export function pdfReviewFileName(document: ResearchDocument): string {
  return `${reviewFileStem(document.metadata.title || document.name)}-review.txt`;
}

/** Every note with its exact place, in the order of the paper. */
export function buildPdfReviewText(
  document: ResearchDocument,
  annotations: readonly PdfAnnotation[],
  places: Readonly<Record<string, NotePlace>> = {},
): string {
  const top = ({ anchor }: PdfAnnotation) => anchor.geometry?.[0]?.y ?? 0;
  const left = ({ anchor }: PdfAnnotation) =>
    (anchor.geometry?.[0]?.x ?? 0) < 0.48 ? 0 : 1;
  const sorted = [...annotations].sort(
    (a, b) =>
      a.pageNumber - b.pageNumber ||
      left(a) - left(b) ||
      top(a) - top(b) ||
      a.createdAt - b.createdAt,
  );
  const items = sorted.map((annotation, index) => {
    const { id, pageNumber, anchor, comment } = annotation;
    const place = places[id];
    const where = placeText(pageNumber, place);
    return [
      `${index + 1}. ${where[0].toUpperCase()}${where.slice(1)}`,
      place?.section ? `   Section: ${place.section}` : "",
      anchor.quote.exact ? `   Text: "${anchor.quote.exact}"` : "",
      comment?.trim()
        ? `   Comment: ${comment.trim().replace(/\n/g, "\n   ")}`
        : "   (highlighted)",
    ]
      .filter(Boolean)
      .join("\n");
  });
  return `${[
    `Review of "${document.metadata.title || document.name}"`,
    ...(items.length ? items : ["No notes yet."]),
  ].join("\n\n")}\n`;
}

export function downloadTextFile(fileName: string, text: string): void {
  const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
  const url = window.URL.createObjectURL(blob);
  const link = window.document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.rel = "noopener";
  window.document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => window.URL.revokeObjectURL(url), 0);
}
