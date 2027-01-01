import { useId, useState } from "react";
import {
  Accessibility,
  AudioLines,
  Check,
  Contrast,
  Focus,
  Headphones,
  LetterText,
  type LucideIcon,
  Mic,
  MousePointer2,
  SquareMousePointer,
  Wind,
  ZoomIn,
} from "lucide-react";
import {
  offeredAccessibilityOptions,
  type AccessibilityKey,
  type AccessibilitySettings,
} from "./accessibility";
import { ReadPageButton } from "./ReadPageButton";

const icons: Record<AccessibilityKey, LucideIcon> = {
  largeText: ZoomIn,
  highContrast: Contrast,
  largePointer: MousePointer2,
  screenReader: AudioLines,
  largeControls: SquareMousePointer,
  clearFocus: Focus,
  speakToWrite: Mic,
  readPapersAloud: Headphones,
  easyReading: LetterText,
  reduceMotion: Wind,
};

/**
 * Setup's Accessibility page: every choice at once, each as large as a hand
 * that shakes needs it, and at work as soon as it is chosen. The one that
 * someone is at explains itself, in a line that is always in the same place.
 */
export function SetupAccessibilityStep({
  settings,
  onChange,
}: {
  settings: AccessibilitySettings;
  onChange: (key: AccessibilityKey, on: boolean) => void;
}) {
  const options = offeredAccessibilityOptions();
  const id = useId();
  const [shown, setShown] = useState<AccessibilityKey>(options[0]!.key);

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
        {options.map(({ key, label }) => {
          const Icon = icons[key];
          return (
            <label
              key={key}
              className="setup-accessibility-choice"
              data-shown={key === shown || undefined}
              onPointerEnter={() => setShown(key)}
            >
              <input
                type="checkbox"
                checked={settings[key]}
                aria-describedby={`${id}${key}`}
                onFocus={() => setShown(key)}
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
      {/* One is seen. All are there, so the line never changes its height. */}
      <div className="setup-accessibility-about">
        {options.map(({ key, description }) => (
          <p key={key} id={`${id}${key}`} data-shown={key === shown || undefined}>
            {description}
          </p>
        ))}
      </div>
      <ReadPageButton
        texts={[
          "Accessibility.",
          ...options.map(({ label, description }) => `${label}. ${description}`),
        ]}
      />
    </div>
  );
}
