// App-wide notification log (#260). Every status message and uncaught renderer
// error is recorded here so the user can see what happened, and errors and
// warnings also surface as toasts. Kept in memory for the session only.

import type { LucideIcon } from "lucide-react";
import { useSyncExternalStore } from "react";

export type NotificationSeverity = "error" | "warning" | "info";

/** How much the app may interrupt, chosen in the notification center. */
export type NotificationMode = "do-not-disturb" | "writing" | "reviewing" | "reading";

export const notificationModeStorageKey = "latexdo.notificationMode";

const notificationModeValues: readonly NotificationMode[] = [
  "do-not-disturb",
  "writing",
  "reviewing",
  "reading",
];

export function loadNotificationMode(): NotificationMode {
  if (sessionMode) return sessionMode;
  try {
    const saved = localStorage.getItem(notificationModeStorageKey);
    if (saved && (notificationModeValues as readonly string[]).includes(saved)) {
      return saved as NotificationMode;
    }
  } catch {
    /* Storage may be unavailable. */
  }
  return "reviewing";
}

const modeListeners = new Set<() => void>();
/** Used when the choice cannot be stored: it still holds for this session. */
let sessionMode: NotificationMode | null = null;

export function saveNotificationMode(mode: NotificationMode): void {
  try {
    localStorage.setItem(notificationModeStorageKey, mode);
    sessionMode = null;
  } catch {
    sessionMode = mode;
  }
  for (const listener of modeListeners) listener();
}

function subscribeNotificationMode(listener: () => void): () => void {
  modeListeners.add(listener);
  return () => {
    modeListeners.delete(listener);
  };
}

/** The current mode; the component updates as soon as it is changed. */
export function useNotificationMode(): NotificationMode {
  return useSyncExternalStore(
    subscribeNotificationMode,
    loadNotificationMode,
    loadNotificationMode,
  );
}

export interface AppNotification {
  id: number;
  severity: NotificationSeverity;
  message: string;
  source: string;
  at: number;
  read: boolean;
  /** Only listed: no popup, and not counted on the bell. */
  quiet?: boolean;
  /** An answer the person asked for: shown whatever its severity. */
  popup?: boolean;
  /** Something the person can do about it, offered on the notification. */
  action?: { label: string; run: () => void };
  /** The person sent the popup away; not when it left by itself. */
  onDismiss?: () => void;
  /** A second, quieter line. */
  detail?: string;
  /** Says what it is about, in place of the sign for its severity. */
  icon?: LucideIcon;
  /** Only the popup: the center shows the same in its own way. */
  unlisted?: boolean;
}

const openers = new Set<() => void>();
/** Shows the notification center, wherever it is. */
export const openNotificationCenter = () => openers.forEach((open) => open());
export function onOpenNotificationCenter(open: () => void): () => void {
  openers.add(open);
  return () => {
    openers.delete(open);
  };
}

const maxNotifications = 200;
/** The same message repeated this quickly is one event, not several. */
const duplicateWindowMs = 2_000;

let notifications: readonly AppNotification[] = [];
let nextId = 1;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

/** "0 warnings" is good news, but says nothing about the rest of the line. */
const noProblems = /\b(?:no|0|zero) (?:errors?|problems?|warnings?)\b/gi;
/** A file can be called "error-analysis.tex" without anything being wrong. */
const fileNames = /[^\s"“”'‘’]*[^\s"“”'‘’.]\.[a-z][a-z0-9]{1,7}\b(?::\d+)*/gi;
/** What was done, and to what: only what follows can be a problem. */
const doneWork =
  /^(?:applied (?:fix|suggestion): .*|(?:added|copied|created|deleted|downloaded|inserted|moved|opened|removed|renamed|revealed|saved|staged|unstaged|went to|using) [^.,;:(—]*)/i;
const errorPattern =
  /\b(fail(ed|s|ure)?|errors?|could ?n[o’']t|cannot|can[’']t|unable|denied|refused|crash(ed)?|timed out|invalid|corrupt(ed)?)\b/i;
const warningPattern =
  /\b(warnings?|not (configured|supported|available|found|installed|ready)|unavailable|offline|missing|skipped)\b/i;

/**
 * Why a button could not do its work, and what to do first. Shown like a
 * warning: in the list alone, the button would seem dead.
 */
const hintPattern =
  /^(?:(?:add|open|place|select|choose|enter|save|show|compile|create or open|paste|write|drop|turn on|restart) .*[^.…]\.?$|no (?!visual change).* )/i;
const blockedPattern =
  /\b(?:is no longer in (?:this|the) project|does ?n[o’']t have a file open|(?:is )?already cited|nothing to merge|is already a folder|found no layout changes|please select it again|select a shorter passage|did not complete|is still answering|already in progress|source (?:file )?changed|are not being saved)\b/i;

/** Best-effort severity for a free-text status message. */
export function classifyMessage(message: string): NotificationSeverity {
  const text = message
    .replace(fileNames, "file")
    .replace(noProblems, "")
    .replace(doneWork, "")
    .trim();
  if (errorPattern.test(text)) return "error";
  if (warningPattern.test(text)) return "warning";
  if (hintPattern.test(text) || blockedPattern.test(text)) return "warning";
  return "info";
}

export function notify(
  message: string,
  options: {
    severity?: NotificationSeverity;
    source?: string;
    now?: number;
    quiet?: boolean;
    popup?: boolean;
    action?: AppNotification["action"];
    onDismiss?: () => void;
    detail?: string;
    icon?: LucideIcon;
    unlisted?: boolean;
  } = {},
): AppNotification | null {
  // Electron puts the name of its channel before the reason.
  const text = message
    .replace(/Error invoking remote method '[^']+': (?:Error: )?/, "")
    .trim();
  if (!text) return null;
  const at = options.now ?? Date.now();
  const latest = notifications[0];
  if (latest && latest.message === text && at - latest.at < duplicateWindowMs) {
    return null;
  }
  const entry: AppNotification = {
    id: nextId++,
    severity: options.severity ?? classifyMessage(text),
    message: text,
    source: options.source ?? "LatexDo",
    at,
    read: Boolean(options.quiet),
    ...(options.quiet ? { quiet: true } : {}),
    ...(options.popup ? { popup: true } : {}),
    ...(options.action ? { action: options.action } : {}),
    ...(options.onDismiss ? { onDismiss: options.onDismiss } : {}),
    ...(options.detail ? { detail: options.detail } : {}),
    ...(options.icon ? { icon: options.icon } : {}),
    ...(options.unlisted ? { unlisted: true } : {}),
  };
  notifications = [entry, ...notifications].slice(0, maxNotifications);
  emit();
  return entry;
}

export function getNotifications(): readonly AppNotification[] {
  return notifications;
}

export function markAllNotificationsRead(): void {
  if (notifications.every((entry) => entry.read)) return;
  notifications = notifications.map((entry) =>
    entry.read ? entry : { ...entry, read: true },
  );
  emit();
}

export function deleteNotification(id: number): void {
  const remaining = notifications.filter((entry) => entry.id !== id);
  if (remaining.length === notifications.length) return;
  notifications = remaining;
  emit();
}

export function clearNotifications(): void {
  if (!notifications.length) return;
  notifications = [];
  emit();
}

export function subscribeNotifications(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useNotifications(): readonly AppNotification[] {
  return useSyncExternalStore(
    subscribeNotifications,
    getNotifications,
    getNotifications,
  );
}
