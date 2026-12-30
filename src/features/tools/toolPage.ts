/*
 * Which tool the Tools environment shows. A tool that was opened stays open
 * behind the others: a half-finished drawing is still there later.
 */
import { useSyncExternalStore } from "react";
import type { ToolTabKey } from "../workspace/toolTabs";

/** The tools that make something for the paper. Its citations are elsewhere. */
export type ToolPageId = Exclude<ToolTabKey, "citationManager">;

let page: ToolPageId = "tikzCanvas";
const listeners = new Set<() => void>();

export const getToolPage = () => page;

export function setToolPage(next: ToolPageId): void {
  if (page === next) return;
  page = next;
  for (const listener of listeners) listener();
}

export function useToolPage(): ToolPageId {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    getToolPage,
    getToolPage,
  );
}
