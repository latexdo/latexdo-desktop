/*
 * Developer Mode in the window: the question before it turns on, its Settings
 * row, and the live panel. The app itself (electron/developerMode.ts) keeps the
 * choice and owns the Developer menu.
 */

import { useCallback, useEffect, useState } from "react";
import { Eye, Hammer, HardDrive, ShieldAlert, ToggleRight } from "lucide-react";
import { Sheet } from "../../components/Sheet";
import { notify } from "../notifications/notifications";
import { DeveloperPanel } from "./DeveloperPanel";
import { ElementPicker } from "./DeveloperTools";
import { useDeveloperState } from "./developerParts";
import "./developer.css";

const askEvent = "latexdo:ask-developer-mode";

function changeMode(enabled: boolean): Promise<boolean> {
  return window.latexdo.setDeveloperMode(enabled).then(
    () => true,
    () => {
      notify(`Developer Mode could not be turned ${enabled ? "on" : "off"}.`, {
        severity: "error",
      });
      return false;
    },
  );
}

const facts = [
  {
    icon: Eye,
    title: "It can see inside LatexDo",
    text: "These tools can read and change what the app shows, including your open paper.",
  },
  {
    icon: ShieldAlert,
    title: "Never paste code from a stranger",
    text: "If someone asked you to turn this on, it may be a scam. Their code could take your papers and keys.",
  },
  {
    icon: HardDrive,
    title: "It stays on this computer",
    text: "Developer Mode sends nothing. A recording is saved only where you choose.",
  },
  {
    icon: ToggleRight,
    title: "You can turn it off at any time",
    text: "In Settings, About, or in the Developer menu.",
  },
];

function DeveloperConsent({ onClose }: { onClose: () => void }) {
  const [understood, setUnderstood] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <Sheet
      title="Turn on Developer Mode?"
      subtitle="For people who build or test LatexDo. You do not need it to write a paper."
      picture={
        <span className="developer-picture" aria-hidden="true">
          <Hammer size={34} strokeWidth={1.6} />
        </span>
      }
      className="developer-consent"
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            className="sheet-main"
            disabled={!understood || busy}
            onClick={() => {
              setBusy(true);
              void changeMode(true).then((done) => {
                if (done) onClose();
                else setBusy(false);
              });
            }}
          >
            Turn On Developer Mode
          </button>
          <button type="button" className="sheet-link" autoFocus onClick={onClose}>
            Not Now
          </button>
        </>
      }
    >
      <ul className="developer-facts">
        {facts.map(({ icon: Icon, title, text }) => (
          <li key={title}>
            <Icon size={22} strokeWidth={1.7} aria-hidden="true" />
            <div>
              <h3>{title}</h3>
              <p>{text}</p>
            </div>
          </li>
        ))}
      </ul>
      <div className="sheet-rows">
        <label className="sheet-row">
          <input
            type="checkbox"
            checked={understood}
            onChange={(event) => setUnderstood(event.target.checked)}
          />
          <span>I understand what Developer Mode can do.</span>
        </label>
      </div>
    </Sheet>
  );
}

export function DeveloperMode() {
  const state = useDeveloperState();
  const [asking, setAsking] = useState(false);
  const [panel, setPanel] = useState(false);
  const [inspecting, setInspecting] = useState(false);
  const stopInspecting = useCallback(() => setInspecting(false), []);
  const enabled = state?.enabled === true;
  const borders = state?.borders === true;
  const closeConsent = useCallback(() => setAsking(false), []);

  useEffect(() => {
    const ask = () => setAsking(true);
    window.addEventListener(askEvent, ask);
    const stop = window.latexdo?.onDeveloperOpen?.((what) =>
      what === "panel" ? setPanel(true) : ask(),
    );
    return () => {
      window.removeEventListener(askEvent, ask);
      stop?.();
    };
  }, []);

  useEffect(() => {
    document.documentElement.toggleAttribute("data-developer-borders", borders);
    return () => document.documentElement.removeAttribute("data-developer-borders");
  }, [borders]);

  // Turned on again later, the panel waits until it is asked for.
  useEffect(() => {
    if (enabled) return;
    setPanel(false);
    setInspecting(false);
  }, [enabled]);

  return (
    <>
      {asking && state && !enabled ? <DeveloperConsent onClose={closeConsent} /> : null}
      {enabled && panel ? (
        <DeveloperPanel
          state={state}
          onClose={() => setPanel(false)}
          onInspect={() => setInspecting(true)}
        />
      ) : null}
      {enabled && inspecting ? <ElementPicker onDone={stopInspecting} /> : null}
    </>
  );
}

/** On the person's own picture, on their own computer only. */
export function DeveloperBadge() {
  if (!useDeveloperState()?.enabled) return null;
  return (
    <span
      className="developer-badge"
      role="img"
      aria-label="Developer Mode is on"
      title="Developer Mode is on"
    >
      <Hammer strokeWidth={2.4} aria-hidden="true" />
    </span>
  );
}

/** The Settings row. Turning it on asks first; turning it off does not. */
export function DeveloperModeSettingsRow() {
  const state = useDeveloperState();
  if (!state) return null;
  return (
    <label className="settings-row settings-toggle">
      <span>
        <strong>Developer Mode</strong>
        <small>
          Tools for people who build or test LatexDo. Most people keep it off.
        </small>
      </span>
      <input
        type="checkbox"
        checked={state.enabled}
        onChange={() => {
          if (state.enabled) void changeMode(false);
          else window.dispatchEvent(new Event(askEvent));
        }}
      />
    </label>
  );
}
