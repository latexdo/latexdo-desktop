import { useEffect, useRef, useState } from "react";
import {
  Accessibility,
  BookOpenText,
  ChevronLeft,
  ChevronRight,
  Eye,
  Hand,
  type LucideIcon,
  Square,
  Volume2,
  Wind,
} from "lucide-react";
import { AccessibilityOptions } from "./AccessibilityOptions";
import { pickVoice } from "../readAloud/voices";
import {
  accessibilityGroups,
  accessibilityNotes,
  accessibilityOptionsIn,
  type AccessibilityGroup,
  type AccessibilityKey,
  type AccessibilitySettings,
} from "./accessibility";

const groupIcons: Record<AccessibilityGroup, LucideIcon> = {
  vision: Eye,
  motor: Hand,
  reading: BookOpenText,
  motion: Wind,
};
const lead = "LatexDo can adapt to you. Choose what you need help with, or continue.";

/** Setup's Accessibility page: a few groups, each opening its own switches. */
export function SetupAccessibilityStep({
  settings,
  onChange,
}: {
  settings: AccessibilitySettings;
  onChange: (key: AccessibilityKey, on: boolean) => void;
}) {
  const speech = window.speechSynthesis;
  const [speaking, setSpeaking] = useState(false);
  const [openId, setOpenId] = useState<AccessibilityGroup | null>(null);
  const page = useRef<HTMLDivElement>(null);
  const lastId = useRef<AccessibilityGroup | null>(null);
  const open = accessibilityGroups.find(({ id }) => id === openId);
  const note = openId ? accessibilityNotes[openId] : undefined;

  useEffect(() => () => speech?.cancel(), [speech]);

  // Whoever moves with the keyboard stays where they were.
  useEffect(() => {
    if (openId === lastId.current) return;
    const target = openId ? "back" : lastId.current;
    lastId.current = openId;
    page.current?.querySelector<HTMLElement>(`[data-focus="${target}"]`)?.focus();
  }, [openId]);

  const show = (id: AccessibilityGroup | null) => {
    speech?.cancel();
    setSpeaking(false);
    setOpenId(id);
  };

  const toggleSpeech = () => {
    speech.cancel();
    if (speaking) return setSpeaking(false);
    const said = open
      ? [open, ...accessibilityOptionsIn(open.id)]
      : [{ label: "Accessibility", description: lead }, ...accessibilityGroups];
    const texts = said.map(({ label, description }) => `${label}. ${description}`);
    if (note) texts.push(note);
    const voice = pickVoice(speech.getVoices(), "");
    const parts = texts.map((text) => {
      const part = new SpeechSynthesisUtterance(text);
      part.lang = voice?.lang ?? "en-US";
      if (voice) part.voice = voice;
      return part;
    });
    parts[parts.length - 1]!.onend = () => setSpeaking(false);
    for (const part of parts) {
      part.onerror = () => setSpeaking(false);
      speech.speak(part);
    }
    setSpeaking(true);
  };

  const Icon = open ? groupIcons[open.id] : Accessibility;
  return (
    <div className="ai-wizard-section setup-accessibility" ref={page}>
      {open ? (
        <button
          type="button"
          className="ai-wizard-ghost setup-accessibility-back"
          data-focus="back"
          onClick={() => show(null)}
        >
          <ChevronLeft size={16} aria-hidden="true" />
          Accessibility
        </button>
      ) : null}
      <span className="setup-icon" aria-hidden="true">
        <Icon size="1em" strokeWidth={1.4} />
      </span>
      <h2 id="ai-wizard-title">{open ? open.label : "Accessibility"}</h2>
      <p className="ai-wizard-lead">{open ? open.description : lead}</p>
      <div className="setup-accessibility-list">
        {open ? (
          <AccessibilityOptions
            className="setup-accessibility-row"
            group={open.id}
            settings={settings}
            onChange={onChange}
          />
        ) : (
          accessibilityGroups.map(({ id, label, description }) => {
            const GroupIcon = groupIcons[id];
            const on = accessibilityOptionsIn(id).filter(
              ({ key }) => settings[key],
            ).length;
            return (
              <button
                key={id}
                type="button"
                className="setup-accessibility-row"
                data-focus={id}
                onClick={() => show(id)}
              >
                <GroupIcon size={24} strokeWidth={1.6} aria-hidden="true" />
                <span>
                  <strong>{label}</strong>
                  <small>{description}</small>
                </span>
                {on ? <em>{on} on</em> : null}
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            );
          })
        )}
      </div>
      {note ? <p className="setup-accessibility-note">{note}</p> : null}
      {speech ? (
        <button
          type="button"
          className="ai-wizard-ghost setup-accessibility-listen"
          onClick={toggleSpeech}
        >
          {speaking ? <Square size={14} /> : <Volume2 size={16} />}
          {speaking ? "Stop reading" : "Read this page to me"}
        </button>
      ) : null}
    </div>
  );
}
