/*
 * "Show this library", asked from outside the library (the account window). The
 * library tab may not be open yet, so the request waits here until it is.
 */
let waiting: string | null = null;
const listeners = new Set<() => void>();

export function requestLibrary(id: string): void {
  waiting = id;
  for (const listener of listeners) listener();
}

/** Hands out the request once. */
export function takeLibraryRequest(): string | null {
  const id = waiting;
  waiting = null;
  return id;
}

export function onLibraryRequest(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
