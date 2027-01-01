import { useEffect, useState } from "react";
import {
  Accessibility,
  AudioLines,
  Check,
  Contrast,
  Focus,
  Headphones,
  LetterText,
  type LucideIcon,
  MousePointer2,
  Square,
  SquareMousePointer,
  Volume2,
  Wind,
  ZoomIn,
} from "lucide-react";
import { pickVoice } from "../readAloud/voices";
import {
  offeredAccessibilityOptions,
  type AccessibilityKey,
  type AccessibilitySettings,
} from "./accessibility";

const icons: Record<AccessibilityKey, LucideIcon> = {
  largeText: ZoomIn,
  highContrast: Contrast,
  largePointer: MousePointer2,
  screenReader: AudioLines,
  largeControls: SquareMousePointer,
  clearFocus: Focus,
  readPapersAloud: Headphones,
  easyReading: LetterText,
  reduceMotion: Wind,
};

/**
 * Setup's Accessibility page: every choice at once, each as large as a hand
 * that shakes needs it, and at work as soon as it is chosen. What one does in
 * more words is for screen readers and for the voice that reads the page.
 */
export function SetupAccessibilityStep({
  settings,
  onChange,
}: {
  settings: AccessibilitySettings;
  onChange: (key: AccessibilityKey, on: boolean) => void;
}) {
  const speech = window.speechSynthesis;
  const [speaking, setSpeaking] = useState(false);
  const options = offeredAccessibilityOptions();

  useEffect(() => () => speech?.cancel(), [speech]);

  const toggleSpeech = () => {
    speech.cancel();
    if (speaking) return setSpeaking(false);
    const voice = pickVoice(speech.getVoices(), "");
    const parts = [
      "Accessibility.",
      ...options.map(({ label, description }) => `${label}. ${description}`),
    ].map((text) => {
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

  return (
    <div className="ai-wizard-section setup-accessibility">
      <span className="setup-icon" aria-hidden="true">
        <Accessibility size="1em" strokeWidth={1.4} />
      </span>
      <h2 id="ai-wizard-title">Accessibility</h2>
      <div
        className="setup-accessibility-choices"
        role="group"
        aria-labelledby="ai-wizard-title"
      >
        {options.map(({ key, label, description }) => {
          const Icon = icons[key];
          return (
            <label key={key} className="setup-accessibility-choice">
              <input
                type="checkbox"
                checked={settings[key]}
                aria-description={description}
                onChange={(event) => onChange(key, event.target.checked)}
              />
              <Icon size={28} strokeWidth={1.6} aria-hidden="true" />
              <strong>{label}</strong>
              <Check
                className="setup-accessibility-on"
                size={14}
                strokeWidth={3}
                aria-hidden="true"
              />
            </label>
          );
        })}
      </div>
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
