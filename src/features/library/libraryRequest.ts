/*
 * "Show this in the library", asked from outside it (the account window, the
 * graph of the paper). The library tab may not be open yet, so the request
 * waits here until it is.
 */
export type LibraryRequest =
  | { show: "library"; id: string }
  /** One paper: in the list, or its PDF. */
  | { show: "item" | "pdf"; id: string }
  | { show: "graph" };

let waiting: LibraryRequest | null = null;
const listeners = new Set<() => void>();

export function requestInLibrary(request: LibraryRequest): void {
  waiting = request;
  for (const listener of listeners) listener();
}

export const requestLibrary = (id: string) => requestInLibrary({ show: "library", id });

/** Hands out the request once. */
export function takeLibraryRequest(): LibraryRequest | null {
  const request = waiting;
  waiting = null;
  return request;
}

export function onLibraryRequest(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
