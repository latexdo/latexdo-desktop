import React from "react";
import {
  LibraryBig,
  Link,
  PanelsTopLeft,
  PencilLine,
  type LucideIcon,
} from "lucide-react";
import appIconUrl from "../../build/icon.svg";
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
}) => {
  const dialogRef = React.useRef<HTMLElement | null>(null);
  // Read during the first render: autoFocus moves the focus before effects run.
  const previousFocus = React.useRef(document.activeElement as HTMLElement | null);

  React.useEffect(() => {
    const focused = previousFocus.current;
    return () => focused?.focus();
  }, []);

  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      else if (event.key === "Tab") {
        const buttons = [...(dialogRef.current?.querySelectorAll("button") ?? [])];
        const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
        const next = at + (event.shiftKey ? -1 : 1);
        buttons[(next + buttons.length) % buttons.length]?.focus();
      } else return;
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onClose]);

  return (
    <div className="highlights-backdrop">
      <section
        ref={dialogRef}
        className="highlights-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="highlights-title"
      >
        <img src={appIconUrl} alt="" draggable={false} />
        <h2 id="highlights-title">What’s New in LatexDo {whatsNewHighlightsMajor}.0</h2>
        <ul>
          {highlights.map(({ Icon, title, text }) => (
            <li key={title}>
              <Icon size={28} strokeWidth={1.7} aria-hidden="true" />
              <h3>{title}</h3>
              <p>{text}</p>
            </li>
          ))}
        </ul>
        {upgraded ? (
          <p className="highlights-note">
            Your projects and settings have not changed.
          </p>
        ) : null}
        <button
          type="button"
          className="highlights-continue"
          autoFocus
          onClick={onClose}
        >
          Continue
        </button>
        <button type="button" className="highlights-all" onClick={onShowAll}>
          See all changes
        </button>
      </section>
    </div>
  );
};
