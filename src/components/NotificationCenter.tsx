/*
 * Notification center (#260): a status-bar bell with an unread count, a panel
 * listing everything LatexDo reported this session, and short-lived toasts
 * for errors and warnings. Uncaught renderer errors are recorded too.
 */

import { uiLocale } from "../uiLocale";
import { messageClues, unwanted } from "../features/needs/clues";
import { learned, learnFrom, leaning } from "../features/needs/learner";
import { news, readAllNews } from "../features/wellbeing/news";
import { NewsList } from "../features/wellbeing/NewsList";
import "../features/wellbeing/wellbeing.css";
import { isCancellation } from "../rendererDiagnostics";
import React from "react";
import {
  AlertTriangle,
  Bell,
  BellOff,
  CircleAlert,
  Info,
  Trash2,
  X,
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
 * Warnings someone keeps sending away stop popping up; they are still listed.
 * Errors, and answers to what someone asked for, always come.
 */
const isWanted = (entry: AppNotification) =>
  entry.severity === "error" ||
  Boolean(entry.popup || entry.action) ||
  leaning(messageClues(entry), learned.get()) > unwanted;

const learnFromMessage = (entry: AppNotification, liked: boolean) => {
  if (entry.severity !== "error" && !entry.popup) learnFrom(messageClues(entry), liked);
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

function SeverityIcon({ severity, icon: Icon }: AppNotification) {
  if (Icon)
    return (
      <Icon size={18} strokeWidth={1.8} className="has-topic" aria-hidden="true" />
    );
  if (severity === "error") return <CircleAlert size={14} aria-hidden="true" />;
  if (severity === "warning") return <AlertTriangle size={14} aria-hidden="true" />;
  return <Info size={14} aria-hidden="true" />;
}

function NotificationAction({
  action,
  onDone,
}: {
  action: NonNullable<AppNotification["action"]>;
  onDone: () => void;
}) {
  return (
    <button
      type="button"
      className="notification-action"
      onClick={() => {
        onDone();
        action.run();
      }}
    >
      {action.label}
    </button>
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
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // Claimed first, or the same key also closes the assistant beside it.
      event.preventDefault();
      setOpen(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, notifications, newsItems]);

  const unread =
    mode === "do-not-disturb"
      ? 0
      : notifications.filter((entry) => !entry.read && entry.severity !== "info")
          .length + newsItems.filter((item) => !item.read).length;
  // Popups that vanish under the pointer never say that it left.
  React.useEffect(() => {
    if (open || !toastIds.length) holding.current = false;
  }, [open, toastIds]);

  const listed = notifications.filter((entry) => !entry.unlisted);
  const toasts = toastIds
    .map((id) => notifications.find((entry) => entry.id === id))
    .filter(
      (entry): entry is AppNotification =>
        Boolean(entry) && (entry!.popup || allowsToast(mode, entry!.severity)),
    );

  return (
    <>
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
            <span>Notifications</span>
            <button
              type="button"
              className="small-icon"
              title="Clear all notifications"
              aria-label="Clear all notifications"
              onClick={clearNotifications}
              disabled={!notifications.length}
            >
              <Trash2 size={13} />
            </button>
            <button
              type="button"
              className="small-icon"
              title="Close"
              aria-label="Close notifications"
              onClick={() => setOpen(false)}
            >
              <X size={14} />
            </button>
          </header>
          <div className="notification-mode">
            <label htmlFor="notification-mode">Mode</label>
            <select
              id="notification-mode"
              value={mode}
              aria-describedby="notification-mode-description"
              onChange={(event) => changeMode(event.target.value as NotificationMode)}
            >
              {Object.entries(notificationModes).map(([value, item]) => (
                <option key={value} value={value}>
                  {item.label}
                </option>
              ))}
            </select>
            <p id="notification-mode-description">
              {notificationModes[mode].description}
            </p>
          </div>
          {newsItems.length ? (
            <NewsList items={newsItems} onDone={() => setOpen(false)} />
          ) : null}
          {listed.length ? (
            <ul className="notification-list">
              {listed.map((entry) => (
                <li key={entry.id} className={`notification-item ${entry.severity}`}>
                  <SeverityIcon {...entry} />
                  <div className="notification-body">
                    <p>{entry.message}</p>
                    {entry.detail ? <p>{entry.detail}</p> : null}
                    <span>
                      {severityLabel[entry.severity]} · {entry.source} ·{" "}
                      {formatTime(entry.at)}
                    </span>
                  </div>
                  {entry.action ? (
                    <NotificationAction
                      action={entry.action}
                      onDone={() => setOpen(false)}
                    />
                  ) : null}
                  <button
                    type="button"
                    className="small-icon notification-delete"
                    title="Delete notification"
                    aria-label={`Delete notification: ${entry.message}`}
                    onClick={() => deleteNotification(entry.id)}
                  >
                    <Trash2 size={13} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          ) : newsItems.length ? null : (
            <p className="notification-empty">No notifications yet.</p>
          )}
        </section>
      ) : null}

      {!open && toasts.length ? (
        <div
          className="notification-toasts"
          aria-live="polite"
          onPointerEnter={() => (holding.current = true)}
          onPointerLeave={() => (holding.current = false)}
          onFocus={() => (holding.current = true)}
          onBlur={() => (holding.current = false)}
        >
          {toasts.map((entry) => (
            <div
              key={entry.id}
              className={`notification-toast ${entry.severity}`}
              role={entry.severity === "error" ? "alert" : undefined}
            >
              <SeverityIcon {...entry} />
              <button
                type="button"
                className="notification-toast-message"
                onClick={() => {
                  learnFromMessage(entry, true);
                  setOpen(true);
                }}
                title="Show all notifications"
              >
                {entry.detail ? (
                  <>
                    <strong>{entry.message}</strong>
                    <small>{entry.detail}</small>
                  </>
                ) : (
                  entry.message
                )}
              </button>
              {entry.action ? (
                <NotificationAction
                  action={entry.action}
                  onDone={() => {
                    learnFromMessage(entry, true);
                    setToastIds((current) => current.filter((id) => id !== entry.id));
                  }}
                />
              ) : null}
              <button
                type="button"
                className="small-icon notification-delete"
                title="Delete notification"
                aria-label={`Delete notification: ${entry.message}`}
                onClick={() => {
                  learnFromMessage(entry, false);
                  deleteNotification(entry.id);
                }}
              >
                <Trash2 size={13} aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </>
  );
}
