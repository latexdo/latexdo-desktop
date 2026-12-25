/*
 * Developer Mode in the window: the question before it turns on, its Settings
 * row, and the live panel. The app itself (electron/developerMode.ts) keeps the
 * choice and owns the Developer menu.
 */

import { useCallback, useEffect, useState } from "react";
import {
  ChevronRight,
  Eye,
  Hammer,
  HardDrive,
  ShieldAlert,
  ToggleRight,
} from "lucide-react";
import { Sheet } from "../../components/Sheet";
import { notify } from "../notifications/notifications";
import { DeveloperPanel, developerTabs, type DeveloperTab } from "./DeveloperPanel";
import { ElementPicker } from "./DeveloperTools";
import { useDeveloperState } from "./developerParts";
import "./developer.css";

const askEvent = "latexdo:ask-developer-mode";
const toggleEvent = "latexdo:toggle-developer-panel";
const welcomedKey = "latexdo.developer.welcomed.v1";

function wasWelcomed(): boolean {
  try {
    return window.localStorage.getItem(welcomedKey) === "yes";
  } catch {
    return true;
  }
}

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

function DeveloperConsent({
  onClose,
  onDone,
}: {
  onClose: () => void;
  onDone: () => void;
}) {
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
                if (done) onDone();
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

/** What there is, and where: each row opens its page. */
function DeveloperWelcome({
  onOpen,
  onClose,
}: {
  onOpen: (tab: DeveloperTab) => void;
  onClose: () => void;
}) {
  return (
    <Sheet
      title="Developer Mode is on"
      subtitle="Your tools are behind the Developer button at the top of the window."
      picture={
        <span className="developer-picture" aria-hidden="true">
          <Hammer size={34} strokeWidth={1.6} />
        </span>
      }
      className="developer-consent"
      onClose={onClose}
      footer={
        <button type="button" className="sheet-main" autoFocus onClick={onClose}>
          Done
        </button>
      }
    >
      <div className="sheet-group">
        <div className="sheet-rows">
          {(Object.keys(developerTabs) as DeveloperTab[]).map((id) => {
            const { label, about, icon: Icon } = developerTabs[id];
            return (
              <button
                key={id}
                type="button"
                className="sheet-row"
                onClick={() => onOpen(id)}
              >
                <Icon size={20} strokeWidth={1.7} aria-hidden="true" />
                <span className="sheet-row-text">
                  <strong>{label}</strong>
                  <small>{about}</small>
                </span>
                <ChevronRight size={16} className="sheet-chevron" aria-hidden="true" />
              </button>
            );
          })}
        </div>
      </div>
    </Sheet>
  );
}

export function DeveloperMode() {
  const state = useDeveloperState();
  const [asking, setAsking] = useState(false);
  const [panel, setPanel] = useState(false);
  const [tab, setTab] = useState<DeveloperTab>("activity");
  const [welcome, setWelcome] = useState(false);
  const [inspecting, setInspecting] = useState(false);
  const stopInspecting = useCallback(() => setInspecting(false), []);
  const enabled = state?.enabled === true;
  const borders = state?.borders === true;
  const closeConsent = useCallback(() => setAsking(false), []);

  const closeWelcome = useCallback(() => {
    setWelcome(false);
    try {
      window.localStorage.setItem(welcomedKey, "yes");
    } catch {
      // It is shown again next time.
    }
  }, []);

  useEffect(() => {
    const ask = () => setAsking(true);
    // The first time, what there is comes before the tools themselves.
    const open = () => (wasWelcomed() ? setPanel(true) : setWelcome(true));
    const toggle = () =>
      wasWelcomed() ? setPanel((shown) => !shown) : setWelcome(true);
    window.addEventListener(askEvent, ask);
    window.addEventListener(toggleEvent, toggle);
    const stop = window.latexdo?.onDeveloperOpen?.((what) =>
      what === "panel" ? open() : ask(),
    );
    return () => {
      window.removeEventListener(askEvent, ask);
      window.removeEventListener(toggleEvent, toggle);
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
    setWelcome(false);
    setInspecting(false);
  }, [enabled]);

  return (
    <>
      {asking && state && !enabled ? (
        <DeveloperConsent
          onClose={closeConsent}
          onDone={() => {
            setAsking(false);
            setWelcome(true);
          }}
        />
      ) : null}
      {enabled && welcome ? (
        <DeveloperWelcome
          onClose={closeWelcome}
          onOpen={(id) => {
            closeWelcome();
            setTab(id);
            setPanel(true);
          }}
        />
      ) : null}
      {enabled && panel ? (
        <DeveloperPanel
          state={state}
          tab={tab}
          onTab={setTab}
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

/** At the top of the window, for as long as Developer Mode is on. */
export function DeveloperButton() {
  if (!useDeveloperState()?.enabled) return null;
  return (
    <button
      type="button"
      className="title-history-button"
      title="Show or hide the Developer panel"
      onClick={() => window.dispatchEvent(new Event(toggleEvent))}
    >
      <Hammer size={15} aria-hidden="true" />
      <span>Developer</span>
    </button>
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
