// Reviews that earlier versions of LatexDo wrote as one text. Nothing writes
// them any more; they are kept, and a new review can go on from one.

export interface PdfPaperReview {
  text: string;
  at: number;
  /** Mark of the pages it was written from, to notice a new version. */
  paper: string;
  /** The paper's name, to recognise a newer version of its PDF. */
  title?: string;
}

const maxReviews = 12;
const keyFor = (documentId: string) => `latexdo.pdf-review.v1.${documentId}`;

/** The reviews of a paper, newest first. */
export function loadPdfReviews(documentId: string): PdfPaperReview[] {
  try {
    const stored: unknown = JSON.parse(
      window.localStorage.getItem(keyFor(documentId)) ?? "[]",
    );
    return Array.isArray(stored)
      ? stored.filter(
          (item): item is PdfPaperReview =>
            typeof item === "object" &&
            item !== null &&
            typeof item.text === "string" &&
            typeof item.at === "number" &&
            typeof item.paper === "string",
        )
      : [];
  } catch {
    return [];
  }
}

export function savePdfReviews(documentId: string, reviews: PdfPaperReview[]): void {
  try {
    window.localStorage.setItem(
      keyFor(documentId),
      JSON.stringify(reviews.slice(0, maxReviews)),
    );
  } catch {
    // Storage is full or off: the review stays on screen for now.
  }
}

/** Other papers with reviews, newest first: this one may be a new version of one. */
export function reviewedPapers(
  exceptId: string,
): { id: string; title: string; at: number }[] {
  const prefix = keyFor("");
  try {
    return Object.keys(window.localStorage)
      .filter((key) => key.startsWith(prefix) && key !== keyFor(exceptId))
      .flatMap((key) => {
        const id = key.slice(prefix.length);
        const latest = loadPdfReviews(id)[0];
        return latest ? [{ id, title: latest.title || "Untitled", at: latest.at }] : [];
      })
      .sort((left, right) => right.at - left.at);
  } catch {
    return [];
  }
}
