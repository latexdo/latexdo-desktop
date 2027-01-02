/*
 * What the library shows of the paper being written: its citations or its
 * graph, beside the person's own papers. A browser has no library, so there
 * both stay tabs next to the text.
 */
import { useSyncExternalStore } from "react";
import { hasEnvironment, setEnvironment } from "../environments/environment";

export type PaperPageId = "citations" | "graph";

let page: PaperPageId | null = null;
const listeners = new Set<() => void>();

/** Whether these pages are in the library at all. */
export const paperIsInLibrary = () => hasEnvironment("library");

export const getPaperPage = () => page;

/** None is the library itself. */
export function setPaperPage(next: PaperPageId | null): void {
  if (page === next) return;
  page = next;
  for (const listener of listeners) listener();
}

export function showPaperPage(next: PaperPageId): void {
  setPaperPage(next);
  setEnvironment("library");
}

export function usePaperPage(): PaperPageId | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    getPaperPage,
    getPaperPage,
  );
}
