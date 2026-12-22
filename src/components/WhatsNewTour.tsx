import React from "react";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  FileText,
  Folder,
  Folders,
  Library,
  Link2,
  MessageSquare,
  Quote,
  Search,
  ShieldCheck,
  Sparkles,
  type LucideIcon,
} from "lucide-react";
import "./WhatsNewTour.css";

/** The major version this tour presents. */
export const whatsNewTourMajor = 2;
export const whatsNewTourSlideMs = 6000;

/** How far a drag or a swipe goes before the slide changes, in pixels. */
const swipeDistance = 70;

interface TourSlide {
  id: string;
  /** Names the slide in the dock. */
  name: string;
  Icon: LucideIcon;
  /** The only words on the slide. */
  title: string;
  /** What the picture shows, for people who cannot see it. */
  description: string;
  Scene: React.FC;
}

const HelloScene: React.FC = () => (
  <div className="tour-hello">
    <i />
    <i />
    <i />
    <div className="tour-hello-number">
      <span>
        <b>1</b>
        <b>2</b>
      </span>
      <b>.0</b>
    </div>
  </div>
);

/** A small sheet of paper with lines instead of words. */
const Sheet: React.FC<{ className?: string }> = ({ className = "" }) => (
  <div className={`tour-sheet ${className}`}>
    <strong />
    <u />
    <u />
    <u />
    <u />
  </div>
);

const LibraryScene: React.FC = () => (
  <div className="tour-library">
    <div className="tour-field">
      <Search />
      <span className="tour-typed">10.1000/retrieval</span>
    </div>
    <div className="tour-shelf">
      <Sheet />
      <Sheet />
      <Sheet />
      <Sheet />
    </div>
  </div>
);

const CollectionsScene: React.FC = () => (
  <div className="tour-collections">
    {["Related", "Baselines", "To read"].map((name) => (
      <div key={name} className="tour-folder">
        <Folder />
        <span>{name}</span>
      </div>
    ))}
    <div className="tour-count">5</div>
    <Sheet className="tour-dragged" />
  </div>
);

const CiteScene: React.FC = () => (
  <div className="tour-cite">
    <p>
      Recall improves <b>\cite{"{"}</b>
      <span className="tour-key">lind2022</span>
      <b>{"}"}</b>
    </p>
    <div className="tour-popup">
      <div className="is-picked">
        <FileText /> lind2022
      </div>
      <div>
        <FileText /> rivera2024
      </div>
      <div>
        <FileText /> park2021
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
      <strong />
      <u />
      <u />
      <mark>Short queries gain the most.</mark>
      <u />
      <u />
    </div>
    <div className="tour-comment">
      <MessageSquare />
    </div>
    <div className="tour-voice">
      {[0, 1, 2, 3, 4, 5, 6].map((bar) => (
        <i key={bar} />
      ))}
    </div>
  </div>
);

const NewNumber: React.FC<{ late?: boolean }> = ({ late }) => (
  <span className={`tour-swap ${late ? "is-late" : ""}`}>
    <s>0.81</s>
    <ins>0.85</ins>
  </span>
);

const ResultsScene: React.FC = () => (
  <div className="tour-results">
    <div className="tour-chart">
      <i />
      <i />
      <i />
      <i>
        <NewNumber />
      </i>
    </div>
    <div className="tour-wire" />
    <div className="tour-page">
      <strong />
      <u />
      <u />
      <p>
        accuracy of <NewNumber late />
      </p>
      <u />
      <u />
    </div>
  </div>
);

const ReadyScene: React.FC = () => (
  <div className="tour-ready">
    <svg viewBox="0 0 100 100">
      <circle cx="50" cy="50" r="44" pathLength="1" />
      <circle cx="50" cy="50" r="44" pathLength="1" />
      <path d="M31 51.5 44.5 65 70 37.5" pathLength="1" />
    </svg>
    {["Citations", "Labels", "Notation", "Structure"].map((label) => (
      <span key={label}>
        <Check /> {label}
      </span>
    ))}
  </div>
);

function tourSlides(fromVersion: string | null): TourSlide[] {
  return [
    {
      id: "hello",
      name: "Welcome",
      Icon: Sparkles,
      title: fromVersion ? "LatexDo 1 is now 2.0." : "Welcome to LatexDo 2.0.",
      description: fromVersion
        ? `Version ${fromVersion} is retired and gets no more updates. Your projects and settings are where you left them.`
        : "The number 1 rolls over to 2.",
      Scene: HelloScene,
    },
    {
      id: "library",
      name: "Library",
      Icon: Library,
      title: "All your papers. One place.",
      description: "A DOI is typed into the library and the papers arrive.",
      Scene: LibraryScene,
    },
    {
      id: "collections",
      name: "Collections",
      Icon: Folders,
      title: "Drag. Drop. Sorted.",
      description: "A paper is dropped on a collection.",
      Scene: CollectionsScene,
    },
    {
      id: "cite",
      name: "Citations",
      Icon: Quote,
      title: "Cite as you type.",
      description: "Typing a cite command offers the papers in the library.",
      Scene: CiteScene,
    },
    {
      id: "reader",
      name: "Reader",
      Icon: BookOpen,
      title: "Read. Mark. Listen.",
      description:
        "A sentence is highlighted, a comment is added, and the paper is read aloud.",
      Scene: ReaderScene,
    },
    {
      id: "results",
      name: "Linked results",
      Icon: Link2,
      title: "New result. New number.",
      description:
        "An experiment's result changes, and the number in the paper follows once accepted.",
      Scene: ResultsScene,
    },
    {
      id: "ready",
      name: "Checks",
      Icon: ShieldCheck,
      title: "Checked. Ready to write.",
      description: "Citations, labels, notation and structure are all checked.",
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
  const drag = React.useRef<{ from: number; moved: boolean } | null>(null);
  const swipe = React.useRef({ distance: 0, at: 0, done: false });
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

  /** The slides follow the pointer while dragged, and lean towards it otherwise. */
  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const track = event.currentTarget;
    if (drag.current) {
      const distance = event.clientX - drag.current.from;
      if (Math.abs(distance) > 5) drag.current.moved = true;
      if (drag.current.moved) {
        track.dataset.dragging = "";
        track.style.setProperty("--drag", `${distance}px`);
      }
      return;
    }
    const box = track.getBoundingClientRect();
    track.style.setProperty(
      "--x",
      String((event.clientX - box.left) / box.width - 0.5),
    );
    track.style.setProperty(
      "--y",
      String((event.clientY - box.top) / box.height - 0.5),
    );
  };

  const endDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const track = event.currentTarget;
    const started = drag.current;
    drag.current = null;
    delete track.dataset.dragging;
    for (const name of ["--drag", "--x", "--y"]) track.style.removeProperty(name);
    if (!started?.moved || event.type !== "pointerup") return;
    const distance = event.clientX - started.from;
    if (Math.abs(distance) > swipeDistance) show(index - Math.sign(distance));
  };

  /** One swipe on the trackpad, however long it glides, is one slide. */
  const onWheel = (event: React.WheelEvent) => {
    if (Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
    const current = swipe.current;
    if (event.timeStamp - current.at > 180) {
      current.distance = 0;
      current.done = false;
    }
    current.at = event.timeStamp;
    current.distance += event.deltaX;
    if (current.done || Math.abs(current.distance) < swipeDistance) return;
    current.done = true;
    show(index + Math.sign(current.distance));
  };

  const slide = slides[index];
  return (
    <div className="tour-backdrop">
      <section
        ref={dialogRef}
        className={`tour-dialog ${running ? "is-running" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        aria-describedby="tour-description"
        data-slide={slide.id}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
      >
        <button type="button" className="tour-skip" onClick={onClose}>
          {last ? "Close" : "Skip"}
        </button>
        <div
          className="tour-track"
          aria-hidden="true"
          onPointerDown={(event) => {
            if (event.button === 0)
              drag.current = { from: event.clientX, moved: false };
          }}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerLeave={endDrag}
          onPointerCancel={endDrag}
          onWheel={onWheel}
        >
          {slides.map(({ id, Scene }, at) => {
            const active = at === index;
            return (
              <div
                key={id}
                className={`tour-slide ${active ? "is-active" : ""}`}
                data-slide={id}
                data-far={Math.abs(at - index) > 1 || undefined}
                style={{ "--at": at - index } as React.CSSProperties}
                onPointerUp={() => {
                  if (!active && !drag.current?.moved) show(at);
                }}
              >
                {/* Re-keyed so the scene in front plays from its first frame. */}
                <div className="tour-scene" key={String(active)}>
                  <Scene />
                </div>
              </div>
            );
          })}
        </div>
        <div className="tour-title" key={slide.id} aria-live="polite">
          <h2 id="tour-title">{slide.title}</h2>
          <p id="tour-description">{slide.description}</p>
        </div>
        <div className="tour-controls">
          <button
            type="button"
            className="tour-back"
            aria-label="Back"
            disabled={index === 0}
            onClick={() => show(index - 1)}
          >
            <ArrowLeft size={18} />
          </button>
          <div className="tour-dock">
            {slides.map(({ id, name, Icon }, at) => (
              <button
                key={id}
                type="button"
                title={name}
                aria-label={`${at + 1} of ${slides.length}: ${name}`}
                aria-current={at === index ? "step" : undefined}
                onClick={() => show(at)}
              >
                <Icon size={19} strokeWidth={1.8} />
              </button>
            ))}
          </div>
          <button
            type="button"
            className="tour-next"
            aria-label={last ? "Start writing" : "Next"}
            autoFocus
            onClick={() => (last ? onClose() : show(index + 1))}
          >
            {last ? <Check size={18} /> : <ArrowRight size={18} />}
          </button>
        </div>
        <button type="button" className="tour-all" onClick={onShowAll}>
          See all changes
        </button>
      </section>
    </div>
  );
};
