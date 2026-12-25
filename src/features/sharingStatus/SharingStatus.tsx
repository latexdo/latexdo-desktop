/*
 * Whether sharing works, from https://status.latexdo.org: a line in the Share
 * window and in Settings, and a notification when it breaks while a project is
 * shared.
 */

import { useEffect, useRef, useSyncExternalStore } from "react";
import type { SharingStatus } from "../../../electron/sharingStatus";
import type { CollaborationConnectionStatus } from "../../collaboration/collaborationTypes";
import { notify } from "../notifications/notifications";
import "./sharingStatus.css";

const statusPageUrl = "https://status.latexdo.org/";
const checkEveryMs = 2 * 60_000;

let status: SharingStatus = "unknown";
let asking: Promise<void> | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const useStatus = () => useSyncExternalStore(subscribe, () => status);

export function checkSharingStatus(): Promise<void> {
  asking ??= Promise.resolve(window.latexdo?.getSharingStatus?.() ?? "unknown")
    .catch((): SharingStatus => "unknown")
    .then((next) => {
      asking = null;
      if (next === status) return;
      status = next;
      for (const listener of listeners) listener();
    });
  return asking;
}

export function openStatusPage(): void {
  void window.latexdo.openExternalUrl(statusPageUrl).catch(() => {
    notify("The status page could not be opened.", { severity: "error" });
  });
}

const words: Record<SharingStatus, string> = {
  up: "Sharing is working",
  down: "Sharing has a problem right now",
  browser: "Joining in a web browser has a problem right now",
  unknown: "Is sharing working?",
};

/** What the page says, with the way to it. Asks when it appears. */
export function SharingStatusLine() {
  const current = useStatus();
  useEffect(() => void checkSharingStatus(), []);
  return (
    <p className="sharing-status" data-status={current}>
      <i aria-hidden="true" />
      <span>{words[current]}</span>
      <button type="button" onClick={openStatusPage}>
        See Status
      </button>
    </p>
  );
}

/** Settings → About. Does not ask by itself: it is only the way to the page. */
export function SharingStatusSettingsRow() {
  return (
    <div className="settings-row">
      <span>
        <strong>Sharing status</strong>
        <small>See if online sharing is working, at status.latexdo.org.</small>
      </span>
      <button type="button" className="dialog-cancel" onClick={openStatusPage}>
        See Status
      </button>
    </div>
  );
}

const problems = {
  down: "Sharing is not working right now. The problem is on our side, not yours. You can keep writing.",
  browser:
    "People who join in a web browser cannot edit right now. Sharing between LatexDo apps still works.",
};

/** Follows the page while a project is shared, and says when that changes. */
export function SharingStatusWatcher({
  sharing,
  connection,
}: {
  sharing: boolean;
  connection: CollaborationConnectionStatus;
}) {
  const current = useStatus();
  const told = useRef<"down" | "browser" | null>(null);

  useEffect(() => {
    if (!sharing) return;
    void checkSharingStatus();
    const timer = window.setInterval(() => void checkSharingStatus(), checkEveryMs);
    return () => window.clearInterval(timer);
  }, [sharing]);

  // The connection dropped: do not wait for the next look.
  const dropped = connection === "error" || connection === "disconnected";
  useEffect(() => {
    if (sharing && dropped) void checkSharingStatus();
  }, [sharing, dropped]);

  useEffect(() => {
    if (!sharing) {
      told.current = null;
      return;
    }
    // Not being able to ask is no news, good or bad.
    if (current === "unknown" || current === told.current) return;
    const action = { label: "See Status", run: openStatusPage };
    if (current !== "up") {
      told.current = current;
      notify(problems[current], {
        severity: "warning",
        source: "Sharing",
        popup: true,
        action,
      });
    } else if (told.current) {
      told.current = null;
      notify("Sharing is working again.", {
        severity: "info",
        source: "Sharing",
        popup: true,
      });
    }
  }, [sharing, current]);
  return null;
}
