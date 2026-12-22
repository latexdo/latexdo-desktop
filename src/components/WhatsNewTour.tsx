import React from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  FileText,
  Folder,
  MessageSquare,
  Search,
} from "lucide-react";
import "./WhatsNewTour.css";

/** The major version this tour presents. */
export const whatsNewTourMajor = 2;
export const whatsNewTourSlideMs = 7000;

interface TourSlide {
  id: string;
  eyebrow: string;
  title: string;
  body: string;
  Scene: React.FC;
}

const HelloScene: React.FC = () => (
  <div className="tour-hello">
    <div className="tour-hello-pages">
      <i />
      <i />
      <i />
    </div>
    <div className="tour-hello-number">
      <span className="tour-hello-wheel">
        <b>1</b>
        <b>2</b>
      </span>
      <b>.0</b>
    </div>
    <div className="tour-hello-chips">
      {["Your library", "Paper reader", "Linked results", "Steadier checks"].map(
        (label) => (
          <span key={label}>
            <Check size={11} /> {label}
          </span>
        ),
      )}
    </div>
  </div>
);

const LibraryScene: React.FC = () => (
  <div className="tour-stack">
    <div className="tour-field">
      <Search size={13} />
      <span className="tour-typed">10.1000/retrieval.2024</span>
    </div>
    {[
      ["Efficient Retrieval at Scale", "A. Rivera, K. Osei · 2024", "PDF"],
      ["Notes on Dense Search", "M. Lind · 2022", "arXiv"],
      ["A Survey of Rerankers", "J. Park, T. Weiss · 2021", "DOI"],
    ].map(([title, by, source]) => (
      <div className="tour-paper" key={title}>
        <FileText size={16} />
        <span>
          <strong>{title}</strong>
          <small>{by}</small>
        </span>
        <em>{source}</em>
      </div>
    ))}
  </div>
);

const CollectionsScene: React.FC = () => (
  <div className="tour-collections">
    <div className="tour-folders">
      {["Related work", "Baselines", "To read"].map((name) => (
        <div key={name} className={name === "Baselines" ? "is-target" : ""}>
          <Folder size={14} />
          <span>{name}</span>
          {name === "Baselines" ? (
            <b className="tour-count">
              <i>4</i>
              <i>5</i>
            </b>
          ) : (
            <b>{name === "To read" ? 12 : 9}</b>
          )}
        </div>
      ))}
    </div>
    <div className="tour-paper tour-dragged">
      <FileText size={16} />
      <span>
        <strong>Notes on Dense Search</strong>
        <small>M. Lind · 2022</small>
      </span>
    </div>
  </div>
);

const CiteScene: React.FC = () => (
  <div className="tour-card">
    <div className="tour-bar">main.tex</div>
    <div className="tour-code">
      <p>
        <b>7</b>
        <span className="k">\section</span>
        {"{Introduction}"}
      </p>
      <p>
        <b>8</b>Recall improves <span className="k">\cite</span>
        {"{"}
        <span className="tour-key">lind2022</span>
        {"}"}
      </p>
    </div>
    <div className="tour-popup">
      <small>My library</small>
      <div className="is-picked">
        <strong>lind2022</strong> Notes on Dense Search
      </div>
      <div>
        <strong>rivera2024</strong> Efficient Retrieval at Scale
      </div>
    </div>
  </div>
);

const ReaderScene: React.FC = () => (
  <div className="tour-reader">
    <div className="tour-trail">
      {[0, 1, 2, 3, 4, 5].map((page) => (
        <i key={page} />
      ))}
    </div>
    <div className="tour-page">
      <strong>Notes on Dense Search</strong>
      <u />
      <u />
      <mark>Short queries gain the most.</mark>
      <u />
      <u />
    </div>
    <div className="tour-comment">
      <MessageSquare size={12} /> Use this in the introduction
    </div>
  </div>
);

const ResultsScene: React.FC = () => (
  <div className="tour-stack">
    <div className="tour-card">
      <div className="tour-bar">results.json</div>
      <div className="tour-code">
        <p>
          <span className="k">"accuracy"</span>:{" "}
          <span className="tour-swap">
            <s>0.812</s>
            <ins>0.847</ins>
          </span>
        </p>
      </div>
    </div>
    <div className="tour-link" />
    <div className="tour-card">
      <div className="tour-bar">Your paper</div>
      <p className="tour-sentence">
        The model reaches an accuracy of{" "}
        <span className="tour-swap is-late">
          <s>0.812</s>
          <ins>0.847</ins>
        </span>
        .
      </p>
      <span className="tour-accept">
        <Check size={11} /> Accept
      </span>
    </div>
  </div>
);

const ReadyScene: React.FC = () => (
  <div className="tour-card tour-ready">
    <div className="tour-bar">Paper checks</div>
    {["Citations", "Labels", "Acronyms", "Notation", "Structure"].map((label) => (
      <div key={label}>
        <span className="tour-tick">
          <Check size={12} />
        </span>
        {label}
        <small>all good</small>
      </div>
    ))}
  </div>
);

function tourSlides(fromVersion: string | null): TourSlide[] {
  return [
    {
      id: "hello",
      eyebrow: fromVersion ? "Thank you for using LatexDo 1" : "What’s new",
      title: "Welcome to LatexDo 2.0.",
      body: fromVersion
        ? `Version ${fromVersion} is retired, and everything new now goes into 2.0. It is better, more reliable, and it is yours already. Your projects and settings are where you left them.`
        : "A library for your references, a reader for your papers, and results that stay linked to your text.",
      Scene: HelloScene,
    },
    {
      id: "library",
      eyebrow: "Reference library",
      title: "All your papers, in one place.",
      body: "Paste a DOI, a link or an arXiv ID, or add the PDFs you already have. LatexDo fills in the details.",
      Scene: LibraryScene,
    },
    {
      id: "collections",
      eyebrow: "Collections",
      title: "Drag, drop, sorted.",
      body: "Make a collection, drop papers on it, and keep as many libraries as you need. Every move can be undone.",
      Scene: CollectionsScene,
    },
    {
      id: "cite",
      eyebrow: "While you write",
      title: "Cite without leaving the sentence.",
      body: "Type \\cite{ and pick from your library. The paper’s .bib file gets the entry when you use it.",
      Scene: CiteScene,
    },
    {
      id: "reader",
      eyebrow: "Paper reader",
      title: "Pick up where you stopped reading.",
      body: "Highlight, comment, and let LatexDo read a paper aloud the way a person would.",
      Scene: ReaderScene,
    },
    {
      id: "results",
      eyebrow: "Linked results",
      title: "Numbers that follow your results.",
      body: "When an experiment changes, LatexDo shows the difference and updates the paper once you accept it.",
      Scene: ResultsScene,
    },
    {
      id: "ready",
      eyebrow: "Everywhere else",
      title: "Steadier checks, fewer false alarms.",
      body: "Citations, labels, acronyms and notation are read the same way everywhere. That’s the tour. Enjoy 2.0!",
      Scene: ReadyScene,
    },
  ];
}

export interface WhatsNewTourProps {
  /** The version the user had, or null when it is not known. */
  fromVersion: string | null;
  onClose: () => void;
  /** Opens the complete list of changes. */
  onShowAll: () => void;
}

/** The skippable slides that present a new major version. */
export const WhatsNewTour: React.FC<WhatsNewTourProps> = ({
  fromVersion,
  onClose,
  onShowAll,
}) => {
  const slides = tourSlides(fromVersion);
  const [index, setIndex] = React.useState(0);
  // Slides advance on their own until the user takes over.
  const [playing, setPlaying] = React.useState(
    () => !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
  );
  const [hovered, setHovered] = React.useState(false);
  const dialogRef = React.useRef<HTMLElement | null>(null);
  const previousFocus = React.useRef(document.activeElement as HTMLElement | null);
  const last = index === slides.length - 1;
  const running = playing && !hovered && !last;

  React.useEffect(() => {
    if (!running) return;
    const timer = window.setTimeout(
      () => setIndex((current) => current + 1),
      whatsNewTourSlideMs,
    );
    return () => window.clearTimeout(timer);
  }, [index, running]);

  const show = React.useCallback(
    (next: number) => {
      setPlaying(false);
      setIndex(Math.min(Math.max(next, 0), slides.length - 1));
    },
    [slides.length],
  );

  React.useEffect(() => {
    const focused = previousFocus.current;
    return () => focused?.focus();
  }, []);

  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      else if (event.key === "ArrowRight") show(index + 1);
      else if (event.key === "ArrowLeft") show(index - 1);
      else if (event.key === "Tab") {
        const buttons = [
          ...(dialogRef.current?.querySelectorAll<HTMLElement>(
            "button:not(:disabled)",
          ) ?? []),
        ];
        const at = buttons.indexOf(document.activeElement as HTMLElement);
        const next = at + (event.shiftKey ? -1 : 1);
        buttons[(next + buttons.length) % buttons.length]?.focus();
      } else return;
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [index, onClose, show]);

  const slide = slides[index];
  const { Scene } = slide;
  return (
    <div className="tour-backdrop">
      <section
        ref={dialogRef}
        className={`tour-dialog ${running ? "is-running" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
      >
        <div className="tour-stage" aria-hidden="true">
          {/* Re-keyed so every scene plays from its first frame. */}
          <div className="tour-scene" key={slide.id} data-slide={slide.id}>
            <Scene />
          </div>
        </div>
        <div className="tour-side">
          <button type="button" className="tour-skip" onClick={onClose}>
            {last ? "Close" : "Skip"}
          </button>
          <div className="tour-text" key={slide.id} aria-live="polite">
            <span className="tour-eyebrow">{slide.eyebrow}</span>
            <h2 id="tour-title">{slide.title}</h2>
            <p>{slide.body}</p>
          </div>
          <div className="tour-dots">
            {slides.map((item, itemIndex) => (
              <button
                key={item.id}
                type="button"
                className={itemIndex === index ? "on" : itemIndex < index ? "seen" : ""}
                aria-label={`${itemIndex + 1} of ${slides.length}: ${item.eyebrow}`}
                aria-current={itemIndex === index ? "step" : undefined}
                onClick={() => show(itemIndex)}
              />
            ))}
          </div>
          <div className="tour-actions">
            <button type="button" className="tour-all" onClick={onShowAll}>
              See all changes
            </button>
            <button
              type="button"
              className="tour-back"
              aria-label="Back"
              disabled={index === 0}
              onClick={() => show(index - 1)}
            >
              <ArrowLeft size={15} />
            </button>
            <button
              type="button"
              className="tour-next"
              autoFocus
              onClick={() => (last ? onClose() : show(index + 1))}
            >
              {last ? "Start writing" : "Next"}
              {last ? null : <ArrowRight size={14} />}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
};
