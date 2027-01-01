import type { AppSettings } from "../settings/settings";

/** Help for people who find it hard to read, see, focus or use a mouse. */
export type AccessibilityKey =
  | "readPapersAloud"
  | "speakToWrite"
  | "easyReading"
  | "largeText"
  | "largePointer"
  | "largeControls"
  | "clearFocus"
  | "highContrast"
  | "reduceMotion"
  | "screenReader";

export type AccessibilitySettings = Pick<AppSettings, AccessibilityKey>;

export type AccessibilityGroup = "vision" | "motor" | "reading" | "motion";

export const accessibilityGroups: readonly {
  id: AccessibilityGroup;
  label: string;
}[] = [
  { id: "vision", label: "Vision" },
  { id: "motor", label: "Motor" },
  { id: "reading", label: "Reading" },
  { id: "motion", label: "Motion" },
];

/** Named by what they do, never by a condition: nobody has to explain why. */
export const accessibilityOptions: readonly {
  key: AccessibilityKey;
  group: AccessibilityGroup;
  label: string;
  description: string;
}[] = [
  {
    key: "largeText",
    group: "vision",
    label: "Larger text",
    description: "Everything in the app is a quarter bigger.",
  },
  {
    key: "highContrast",
    group: "vision",
    label: "Strong contrast",
    description: "Text and borders are easier to tell from what is behind them.",
  },
  {
    key: "largePointer",
    group: "vision",
    label: "Bigger pointer",
    description: "The mouse pointer is about twice as big and easy to find.",
  },
  {
    key: "screenReader",
    group: "vision",
    label: "I use a screen reader",
    description: "The editor is made ready for VoiceOver, NVDA, JAWS and Orca.",
  },
  {
    key: "largeControls",
    group: "motor",
    label: "Bigger buttons",
    description: "Buttons, boxes and scroll bars are easier to hit.",
  },
  {
    key: "clearFocus",
    group: "motor",
    label: "Show where the keyboard is",
    description: "A thick outline follows you when you move with the Tab key.",
  },
  {
    key: "speakToWrite",
    group: "motor",
    label: "Speak instead of typing",
    description:
      "The chat opens beside your paper with a large microphone. It writes down what you say.",
  },
  {
    key: "readPapersAloud",
    group: "reading",
    label: "Read my paper aloud",
    description: "The listening bar opens with every PDF. Press play and listen.",
  },
  {
    key: "easyReading",
    group: "reading",
    label: "Easier reading",
    description: "More space between letters, words and lines. Can help with dyslexia.",
  },
  {
    key: "reduceMotion",
    group: "motion",
    label: "Less motion",
    description: "Nothing slides, fades or spins.",
  },
];

export const largeTextScale = 1.25;

/** Text size is the browser's own business when LatexDo runs in one. */
export function offeredAccessibilityOptions() {
  const browser = window.latexdo?.runtime === "browser";
  return accessibilityOptions.filter(
    (option) => !(browser && option.key === "largeText"),
  );
}

export const accessibilityOptionsIn = (group: AccessibilityGroup) =>
  offeredAccessibilityOptions().filter((option) => option.group === group);
