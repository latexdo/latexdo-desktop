/*
 * The environments of LatexDo: the library to read, the papers to review, the
 * paper to write, the tools that make something for it, the numbers behind it
 * all, and the assistant. Each fills the window; nothing in the others is closed.
 */
import { useSyncExternalStore } from "react";
import { emitProductEvent } from "../onboarding/core/ProductEvents";

export const environmentIds = [
  "library",
  "review",
  "write",
  "tools",
  "statistics",
  "ai",
] as const;
export type Environment = (typeof environmentIds)[number];

export const environmentStorageKey = "latexdo.environment";

const listeners = new Set<() => void>();
let current: Environment | null = null;

/** The browser version keeps no library: there is no computer to keep it on. */
export function hasEnvironment(id: Environment): boolean {
  return id !== "library" || window.latexdo?.runtime !== "browser";
}

export function getEnvironment(): Environment {
  if (current) return current;
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(environmentStorageKey);
  } catch {
    /* Storage may be unavailable. */
  }
  const known = environmentIds.find((id) => id === saved);
  current = known && hasEnvironment(known) ? known : "write";
  return current;
}

export function setEnvironment(next: Environment): void {
  if (!hasEnvironment(next) || getEnvironment() === next) return;
  current = next;
  try {
    localStorage.setItem(environmentStorageKey, next);
  } catch {
    /* It still holds for this session. */
  }
  for (const listener of listeners) listener();
  emitProductEvent({ type: "environment:opened", environment: next });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useEnvironment(): Environment {
  return useSyncExternalStore(subscribe, getEnvironment, getEnvironment);
}

/** For tests: forgets what was chosen in this session. */
export function forgetEnvironment(): void {
  current = null;
}
