import React from "react";
import {
  LibraryBig,
  Link,
  PanelsTopLeft,
  PencilLine,
  type LucideIcon,
} from "lucide-react";
import { Sheet } from "./Sheet";
import "./WhatsNewHighlights.css";

/** The major version these highlights present. */
export const whatsNewHighlightsMajor = 2;

const highlights: Array<{ Icon: LucideIcon; title: string; text: React.ReactNode }> = [
  {
    Icon: LibraryBig,
    title: "Reference library",
    text: "Save papers from a DOI, a link or a PDF, and use them in every project.",
  },
  {
    Icon: PencilLine,
    title: "Cite while you write",
    text: (
      <>
        Choose a paper as you type <code>\cite{"{"}</code>. LatexDo updates your .bib
        file.
      </>
    ),
  },
  {
    Icon: Link,
    title: "Linked results",
    text: "Connect a number to its data file, and review each change before it reaches your paper.",
  },
  {
    Icon: PanelsTopLeft,
    title: "All your projects in one window",
    text: "Find and reopen local folders and online copies from My projects.",
  },
];

export interface WhatsNewHighlightsProps {
  /** True right after an update from an earlier major version. */
  upgraded: boolean;
  onClose: () => void;
  /** Opens the complete list of changes. */
  onShowAll: () => void;
}

/** The window that presents a new major version: what matters most, once. */
export const WhatsNewHighlights: React.FC<WhatsNewHighlightsProps> = ({
  upgraded,
  onClose,
  onShowAll,
}) => (
  <Sheet
    title={`What’s New in LatexDo ${whatsNewHighlightsMajor}.0`}
    onClose={onClose}
    footer={
      <>
        <button type="button" className="sheet-main" autoFocus onClick={onClose}>
          Continue
        </button>
        <button type="button" className="sheet-link" onClick={onShowAll}>
          See all changes
        </button>
      </>
    }
  >
    <ul className="highlights">
      {highlights.map(({ Icon, title, text }) => (
        <li key={title}>
          <Icon size={28} strokeWidth={1.7} aria-hidden="true" />
          <h3>{title}</h3>
          <p>{text}</p>
        </li>
      ))}
    </ul>
    {upgraded ? (
      <p className="highlights-note">Your projects and settings have not changed.</p>
    ) : null}
  </Sheet>
);
