/*
 * Fills the window while LatexDo gets ready to close for an update (#265).
 * The main process counts the seconds down through update progress events: 0
 * means it is closing now. Unsaved tabs are saved by the normal close path; if
 * that fails LatexDo stays open and an error event takes the screen away.
 */

import React from "react";
import { useAppIconUrl } from "../app/appIcon";
import "./UpdateScreen.css";

export function UpdateScreen() {
  const [state, setState] = React.useState<{
    /** The first count received: the bar starts empty there and is full at 0. */
    from: number;
    seconds: number;
    version: string | null;
  } | null>(null);
  const appIconUrl = useAppIconUrl();
  const screenRef = React.useRef<HTMLDivElement>(null);
  const open = state !== null;

  React.useEffect(
    () =>
      window.latexdo.onUpdateProgress((progress) => {
        const seconds = progress.restartInSeconds;
        if (typeof seconds === "number") {
          setState((current) => ({
            from: Math.max(current?.from ?? 0, seconds, 1),
            seconds,
            version: progress.latestVersion,
          }));
        } else if (progress.status === "error" || progress.status === "failed") {
          setState(null);
        }
      }),
    [],
  );

  // The editor is hidden, so nothing typed now may reach it. Menu shortcuts
  // such as Quit still work.
  React.useEffect(() => {
    if (!open) return;
    const previous = document.activeElement;
    screenRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      event.stopImmediatePropagation();
      if (event.key === "Tab") event.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, [open]);

  if (!state) return null;
  const done = (state.from - state.seconds) / state.from;
  return (
    <div
      ref={screenRef}
      className="update-screen"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="update-screen-title"
      aria-describedby="update-screen-body"
      tabIndex={-1}
    >
      <img className="update-screen-icon" src={appIconUrl} alt="" draggable={false} />
      <h2 id="update-screen-title">
        {state.version ? `Updating to LatexDo ${state.version}` : "Updating LatexDo"}
      </h2>
      <div
        className="update-screen-bar"
        role="progressbar"
        aria-label="Update progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(done * 100)}
      >
        <span style={{ transform: `scaleX(${done})` }} />
      </div>
      <p className="update-screen-status" role="status">
        {state.seconds > 0 ? "Getting ready…" : "Saving your files and closing…"}
      </p>
      <p id="update-screen-body" className="update-screen-note">
        Your open files are saved for you. LatexDo closes for a moment to install the
        update, then opens again by itself.
      </p>
    </div>
  );
}
