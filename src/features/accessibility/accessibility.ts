import type { AppSettings } from "../settings/settings";

/** Help for people who find it hard to read, see, focus or use a mouse. */
export type AccessibilityKey =
  | "readPapersAloud"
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
  description: string;
}[] = [
  {
    id: "vision",
    label: "Vision",
    description: "Bigger text, stronger colors, screen readers",
  },
  {
    id: "motor",
    label: "Motor",
    description: "Bigger buttons, keyboard, writing by voice",
  },
  {
    id: "reading",
    label: "Reading",
    description: "Papers read aloud, more space between words",
  },
  { id: "motion", label: "Motion", description: "Fewer things that move" },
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
    description: "Darker text and clear borders, or brighter ones in a dark theme.",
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
    description: "The editor works with VoiceOver, NVDA, JAWS and Orca.",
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

/** Help that is always there, said where someone would look for it. */
export const accessibilityNotes: Partial<Record<AccessibilityGroup, string>> = {
  motor:
    "Hard to type? The assistant has a microphone: you speak, and it writes for you.",
};

export const largeTextScale = 1.25;

/** Text size is the browser's own business when LatexDo runs in one. */
export function accessibilityOptionsIn(group: AccessibilityGroup) {
  const browser = window.latexdo?.runtime === "browser";
  return accessibilityOptions.filter(
    (option) => option.group === group && !(browser && option.key === "largeText"),
  );
}
