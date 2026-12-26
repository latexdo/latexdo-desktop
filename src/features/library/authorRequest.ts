/*
 * "Find my papers", asked from outside the library (the account window, or the
 * offer after setup). The library tab may not be open yet, so the request waits
 * here until it is.
 */
import { Library } from "lucide-react";
import { loadNotificationMode, notify } from "../notifications/notifications";

let waiting: string | null = null;
const listeners = new Set<() => void>();

export function requestAuthorPapers(name: string): void {
  waiting = name.trim() || null;
  for (const listener of listeners) listener();
}

/** Hands out the request once. */
export function takeAuthorRequest(): string | null {
  const name = waiting;
  waiting = null;
  return name;
}

export function onAuthorRequest(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

const offerCheckMs = 2_000;

/**
 * Offers to fetch the papers of someone who just gave their name. The name goes
 * nowhere until they accept. It waits for the guided tour and any window to be
 * closed, so that it is seen and never in the way.
 */
export function offerAuthorPapers(
  name: string,
  find: (name: string) => void,
): () => void {
  const author = name.trim();
  // One word is a nickname more often than an author.
  if (author.split(/\s+/).length < 2) return () => undefined;
  const timer = window.setInterval(() => {
    if (document.querySelector('[aria-modal="true"], .tour-coachmark')) return;
    window.clearInterval(timer);
    notify("Your published papers", {
      severity: "info",
      source: "Reference Library",
      popup: loadNotificationMode() === "reviewing",
      icon: Library,
      detail: "Bring them into your library.",
      action: { label: "Find", run: () => find(author) },
    });
  }, offerCheckMs);
  return () => window.clearInterval(timer);
}
