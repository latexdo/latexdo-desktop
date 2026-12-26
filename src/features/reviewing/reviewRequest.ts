/* What the Review environment is asked to show from elsewhere in LatexDo. It
   may not be on screen yet, so the request waits until it is taken. */

export interface ReviewRequest {
  /** A PDF to add; the overview when there is none. */
  file?: File;
  /** A paper that is there already. */
  open?: string;
}

let waiting: ReviewRequest | null = null;
const listeners = new Set<() => void>();

export function requestReview(request: ReviewRequest): void {
  waiting = request;
  for (const listener of listeners) listener();
}

export function takeReviewRequest(): ReviewRequest | null {
  const request = waiting;
  waiting = null;
  return request;
}

export function onReviewRequest(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
