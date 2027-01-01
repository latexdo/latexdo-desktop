/* Which extension the Tools environment shows instead of a built-in tool. */
import { useSyncExternalStore } from "react";

let shown = "";
const listeners = new Set<() => void>();

export function setToolExtension(id: string): void {
  if (shown === id) return;
  shown = id;
  for (const listener of listeners) listener();
}

const get = () => shown;

export function useToolExtension(): string {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    get,
    get,
  );
}
