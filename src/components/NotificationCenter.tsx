/*
 * Notification center (#260): a status-bar bell with an unread count, a panel
 * listing everything LatexDo reported this session, and short-lived toasts
 * for errors and warnings. Uncaught renderer errors are recorded too.
 */

import { useEscape } from "../useEscape";
import { uiLocale } from "../uiLocale";
import { messageClues } from "../features/needs/clues";
import { checkGuess, learnFrom } from "../features/needs/learner";
import { isQuiet, mayPopUpAgain, poppedUp } from "../features/needs/quiet";
import { news, readAllNews } from "../features/wellbeing/news";
import { NewsList } from "../features/wellbeing/NewsList";
import { useWaiting } from "../features/waiting/waiting";
import { WaitingCard, WaitingTime } from "../features/waiting/WaitingCard";
import "../features/wellbeing/wellbeing.css";
import "./NotificationCenter.css";
import { isCancellation } from "../rendererDiagnostics";
import React from "react";
import {
  AlertTriangle,
  Bell,
  BellOff,
  BookOpenCheck,
  Check,
  CircleAlert,
  FileCode2,
  FileText,
  LibraryBig,
  MessageCircle,
  Moon,
  Quote,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  clearNotifications,
  deleteNotification,
  markAllNotificationsRead,
  notify,
  onOpenNotificationCenter,
  useNotifications,
  saveNotificationMode,
  useNotificationMode,
  type AppNotification,
  type NotificationMode,
  type NotificationSeverity,
} from "../features/notifications/notifications";

const notificationModes: Record<
  NotificationMode,
  { label: string; description: string }
> = {
  "do-not-disturb": {
    label: "Do Not Disturb",
    description: "No popups or unread badge. Notifications stay in history.",
  },
  writing: { label: "Writing", description: "Only errors appear as popups." },
  reviewing: {
    label: "Reviewing",
    description: "Errors and warnings appear as popups.",
  },
  reading: { label: "Reading", description: "Unread badge only. No popups." },
};
function allowsToast(mode: NotificationMode, severity: NotificationSeverity) {
  return severity === "error"
    ? mode === "writing" || mode === "reviewing"
    : severity === "warning" && mode === "reviewing";
}

/**
 * Warnings someone keeps sending away stop popping up, but for a try once a
 * week; they are still listed.
 * Errors, and answers to what someone asked for, always come.
 */
const isWanted = (entry: AppNotification) =>
  entry.severity === "error" ||
  Boolean(entry.popup || entry.action) ||
  mayPopUpAgain(entry);

const learnFromMessage = (entry: AppNotification, liked: boolean) => {
  if (entry.severity === "error" || entry.popup) return;
  const clues = messageClues(entry);
  // Going to what had gone quiet says more than one more click.
  const weight = liked && isQuiet(entry) ? 3 : 1;
  checkGuess(clues, liked);
  learnFrom(clues, liked, weight);
};

const toastLifetimeMs = 8_000;
/** Long enough to read it and decide. */
const actionToastLifetimeMs = 20_000;
const maxToasts = 3;
/** How soon to look again whether a popup held on the screen may go. */
const heldToastMs = 2_000;

const severityLabel: Record<NotificationSeverity, string> = {
  error: "Error",
  warning: "Warning",
  info: "Info",
};

const sourceIcons: Record<string, LucideIcon> = {
  Citations: Quote,
  Discussion: MessageCircle,
  Library: LibraryBig,
  PDF: FileText,
  "PDF to LaTeX": FileCode2,
  "Reference Library": LibraryBig,
  Review: BookOpenCheck,
  Sharing: Users,
  "Well-being": Moon,
};

const iconOf = ({ severity, icon, source }: AppNotification): LucideIcon =>
  icon ??
  (severity === "error"
    ? CircleAlert
    : severity === "warning"
      ? AlertTriangle
      : (sourceIcons[source] ?? Check));

/** The first sentence is the title, when it is short enough for one. */
function wordsOf({ message, detail }: AppNotification): [string, string] {
  if (detail) return [message, detail];
  const first = /^(.{3,80}?[.!?])\s+(?=\p{Lu})(.+)$/su.exec(message);
  return first ? [first[1]!, first[2]!] : [message, ""];
}

/** On its way, or nothing to tell: gone from the list once more has happened. */
const passing = /^ready\.?$|(?:…|\.{3})$/i;

/** Something for the person, not only a note of what they did themselves. */
const isForPerson = (entry: AppNotification) =>
  entry.severity !== "info" ||
  Boolean(entry.popup || entry.action || entry.detail || entry.icon);

/** Every notification looks like this, as a popup and in the list. */
function NotificationCard({
  entry,
  onOpen,
  onAct,
  onDelete,
}: {
  entry: AppNotification;
  /** Only a popup leads somewhere. */
  onOpen?: () => void;
  onAct: () => void;
  onDelete: () => void;
}) {
  const Icon = iconOf(entry);
  const [title, detail] = wordsOf(entry);
  const words = (
    <>
      <strong>{title}</strong>
      {detail ? <small>{detail}</small> : null}
    </>
  );
  return (
    <>
      <span className="notification-icon">
        <Icon size={18} strokeWidth={1.9} aria-hidden="true" />
      </span>
      {onOpen ? (
        <button
          type="button"
          className="notification-words"
          onClick={onOpen}
          title="Show all notifications"
        >
          {words}
        </button>
      ) : (
        <div className="notification-words">
          {words}
          <span className="sr-only">
            {severityLabel[entry.severity]} · {entry.source}
          </span>
        </div>
      )}
      {entry.action ? (
        <button
          type="button"
          className="notification-action"
          onClick={() => {
            onAct();
            entry.action!.run();
          }}
        >
          {entry.action.label}
        </button>
      ) : (
        <time>{formatTime(entry.at)}</time>
      )}
      <button
        type="button"
        className="notification-delete"
        title="Delete"
        aria-label={`Delete notification: ${entry.message}`}
        onClick={onDelete}
      >
        <X size={12} strokeWidth={2.4} aria-hidden="true" />
      </button>
    </>
  );
}

function formatTime(at: number): string {
  return new Date(at).toLocaleTimeString(uiLocale(), {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function errorText(value: unknown): string {
  if (value instanceof Error) return value.message || value.name;
  if (typeof value === "string") return value;
  return "An unexpected error occurred.";
}

export function NotificationCenter() {
  const notifications = useNotifications();
  const mode = useNotificationMode();
  const newsItems = news.use();
  const waiting = useWaiting();
  /** Work whose popup went away; once it is ready it comes back. */
  const [tucked, setTucked] = React.useState<ReadonlySet<string>>(new Set());
  const changeMode = (next: NotificationMode) => {
    saveNotificationMode(next);
    setToastIds([]);
  };
  const [open, setOpen] = React.useState(false);
  const [toastIds, setToastIds] = React.useState<number[]>([]);
  const seen = React.useRef(new Set<number>());
  const timers = React.useRef(new Set<number>());
  /** The pointer or the keyboard is on the popups: being read, or used. */
  const holding = React.useRef(false);

  // Uncaught problems in the window are part of "what went wrong".
  // In the desktop app a real bug gets its own notification, in plain words and
  // with something to do about it (CrashReportPrompt); its technical text is
  // only listed here.
  React.useEffect(() => {
    const quiet = window.latexdo?.runtime !== "browser";
    const report = (value: unknown) =>
      notify(errorText(value), { severity: "error", source: "System", quiet });
    const onError = (event: ErrorEvent) => report(event.error ?? event.message);
    const onRejection = (event: PromiseRejectionEvent) => {
      if (!isCancellation(event.reason)) report(event.reason);
    };
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);

  React.useEffect(() => onOpenNotificationCenter(() => setOpen(true)), []);

  const tuck = React.useCallback(
    (key: string) => setTucked((keys) => new Set(keys).add(key)),
    [],
  );
  // While it works, the time beside the bell is enough. What is ready stays:
  // they may be away for a coffee.
  const runningKeys = waiting
    .filter(({ state }) => state === "running")
    .map(({ id }) => `${id} running`)
    .join();
  React.useEffect(() => {
    if (!runningKeys) return;
    const timer = window.setTimeout(
      () => runningKeys.split(",").forEach(tuck),
      actionToastLifetimeMs,
    );
    return () => window.clearTimeout(timer);
  }, [runningKeys, tuck]);

  // New errors and warnings pop up as toasts.
  React.useEffect(() => {
    const fresh = notifications.filter(
      (entry) =>
        !seen.current.has(entry.id) &&
        !entry.quiet &&
        (entry.popup || allowsToast(mode, entry.severity)) &&
        isWanted(entry),
    );
    for (const entry of notifications) seen.current.add(entry.id);
    if (!fresh.length || open) return;
    for (const entry of fresh)
      if (entry.severity === "warning" && !entry.popup) poppedUp(entry);
    setToastIds((current) => {
      // The same thing going wrong again replaces its popup, not stacks on it.
      const said = new Set<string>();
      return [...fresh.map((entry) => entry.id), ...current]
        .filter((id) => {
          const message = notifications.find((entry) => entry.id === id)?.message;
          if (message === undefined || said.has(message)) return false;
          said.add(message);
          return true;
        })
        .slice(0, maxToasts);
    });
    const removeLater = (id: number, wait: number) => {
      const timer = window.setTimeout(() => {
        timers.current.delete(timer);
        // Nobody can read it while the window is hidden.
        if (holding.current || document.visibilityState === "hidden")
          removeLater(id, heldToastMs);
        else setToastIds((current) => current.filter((entry) => entry !== id));
      }, wait);
      timers.current.add(timer);
    };
    for (const entry of fresh)
      removeLater(entry.id, entry.action ? actionToastLifetimeMs : toastLifetimeMs);
  }, [notifications, open, mode]);

  React.useEffect(
    () => () => {
      for (const timer of timers.current) window.clearTimeout(timer);
    },
    [],
  );

  React.useEffect(() => {
    if (!open) return;
    markAllNotificationsRead();
    readAllNews();
    setToastIds([]);
  }, [open, notifications, newsItems]);
  useEscape(open && (() => setOpen(false)));
  useEscape(toastIds.length > 0 && !open && (() => setToastIds([])), { shared: true });

  const unread =
    mode === "do-not-disturb"
      ? 0
      : notifications.filter((entry) => !entry.read && entry.severity !== "info")
          .length + newsItems.filter((item) => !item.read).length;
  // Popups that vanish under the pointer never say that it left.
  React.useEffect(() => {
    if (open || !toastIds.length) holding.current = false;
  }, [open, toastIds]);

  const listed = notifications.filter(
    (entry, index) =>
      !entry.unlisted &&
      (index === 0 || entry.severity !== "info" || !passing.test(entry.message)),
  );
  const own = listed.filter((entry) => !isForPerson(entry));
  const list = (entries: readonly AppNotification[]) => (
    <ul className="notification-list">
      {entries.map((entry) => (
        <li key={entry.id} className={`notification-card ${entry.severity}`}>
          <NotificationCard
            entry={entry}
            onAct={() => setOpen(false)}
            onDelete={() => deleteNotification(entry.id)}
          />
        </li>
      ))}
    </ul>
  );
  const toasts = toastIds
    .map((id) => notifications.find((entry) => entry.id === id))
    .filter(
      (entry): entry is AppNotification =>
        Boolean(entry) && (entry!.popup || allowsToast(mode, entry!.severity)),
    );

  const waitingPopups =
    mode === "do-not-disturb"
      ? []
      : waiting.filter(({ id, state }) => !tucked.has(`${id} ${state}`));

  return (
    <>
      {waiting.map((task) => (
        <WaitingTime key={task.id} task={task} />
      ))}
      <button
        type="button"
        className={`statusbar-item notification-bell ${unread ? "has-unread" : ""}`}
        aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
        aria-expanded={open}
        title={`Notifications · ${notificationModes[mode].label}`}
        onClick={() => setOpen((value) => !value)}
      >
        {mode === "do-not-disturb" ? (
          <BellOff size={12} aria-hidden="true" />
        ) : (
          <Bell size={12} aria-hidden="true" />
        )}
        {unread ? <span className="notification-count">{unread}</span> : null}
      </button>

      {open ? (
        <section
          className="notification-center"
          role="dialog"
          aria-label="Notifications"
        >
          <header className="notification-center-header">
            <strong>Notifications</strong>
            <label title={notificationModes[mode].description}>
              {mode === "do-not-disturb" ? (
                <BellOff size={13} aria-hidden="true" />
              ) : (
                <Bell size={13} aria-hidden="true" />
              )}
              <select
                value={mode}
                aria-label="Mode"
                aria-describedby="notification-mode-description"
                onChange={(event) => changeMode(event.target.value as NotificationMode)}
              >
                {Object.entries(notificationModes).map(([value, item]) => (
                  <option key={value} value={value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
            <span id="notification-mode-description" className="sr-only">
              {notificationModes[mode].description}
            </span>
            <button
              type="button"
              className="notification-clear"
              aria-label="Clear all notifications"
              onClick={clearNotifications}
              disabled={!notifications.length}
            >
              Clear
            </button>
            <button
              type="button"
              className="notification-close"
              title="Close"
              aria-label="Close notifications"
              onClick={() => setOpen(false)}
            >
              <X size={14} />
            </button>
          </header>
          <div className="notification-scroll">
            {waiting.map((task) => (
              <WaitingCard key={task.id} task={task} onHide={() => setOpen(false)} />
            ))}
            {newsItems.length ? <NewsList items={newsItems} /> : null}
            {listed.length > own.length ? list(listed.filter(isForPerson)) : null}
            {own.length ? (
              <>
                {listed.length > own.length || newsItems.length ? (
                  <h3>Activity</h3>
                ) : null}
                {list(own)}
              </>
            ) : null}
            {listed.length || newsItems.length || waiting.length ? null : (
              <p className="notification-empty">
                <Bell size={26} strokeWidth={1.5} aria-hidden="true" />
                No notifications yet.
              </p>
            )}
          </div>
        </section>
      ) : null}

      {!open && (toasts.length || waitingPopups.length) ? (
        <div
          className="notification-toasts"
          aria-live="polite"
          onPointerEnter={() => (holding.current = true)}
          onPointerLeave={() => (holding.current = false)}
          onFocus={() => (holding.current = true)}
          onBlur={() => (holding.current = false)}
        >
          {waitingPopups.map((task) => (
            <WaitingCard
              key={task.id}
              task={task}
              popup
              onHide={() => tuck(`${task.id} ${task.state}`)}
            />
          ))}
          {toasts.map((entry) => (
            <div
              key={entry.id}
              className={`notification-card notification-toast ${entry.severity}`}
              role={entry.severity === "error" ? "alert" : undefined}
            >
              <NotificationCard
                entry={entry}
                onOpen={() => {
                  learnFromMessage(entry, true);
                  setOpen(true);
                }}
                onAct={() => {
                  learnFromMessage(entry, true);
                  setToastIds((current) => current.filter((id) => id !== entry.id));
                }}
                onDelete={() => {
                  learnFromMessage(entry, false);
                  entry.onDismiss?.();
                  deleteNotification(entry.id);
                }}
              />
            </div>
          ))}
        </div>
      ) : null}
    </>
  );
}
