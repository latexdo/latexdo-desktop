import { useEffect, useId, useRef, useState } from "react";
import { BookOpen, Languages, MessageCircle, ShieldCheck } from "lucide-react";

const width = 290;
const margin = 12;

/** "Why?" next to the switch: what the person gets, and where it goes. */
export function WhyTellAi({ hasPapers }: { hasPapers: boolean }) {
  const id = useId();
  const box = useRef<HTMLSpanElement>(null);
  const [place, setPlace] = useState<{ left: number; bottom: number } | null>(null);
  const open = place !== null;

  useEffect(() => {
    if (!open) return;
    const close = () => setPlace(null);
    const onKeyDown = (event: KeyboardEvent) => event.key === "Escape" && close();
    const onPointerDown = (event: Event) => {
      if (!box.current?.contains(event.target as Node)) close();
    };
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("mousedown", onPointerDown, true);
    window.addEventListener("resize", close);
    // The page moves under it.
    window.addEventListener("scroll", close, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("mousedown", onPointerDown, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [open]);

  return (
    <span ref={box}>
      <button
        type="button"
        className="sheet-link"
        aria-label="Why tell the AI who I am?"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={(event) => {
          const button = event.currentTarget.getBoundingClientRect();
          const middle = button.left + button.width / 2 - width / 2;
          setPlace(
            open
              ? null
              : {
                  left: Math.max(
                    margin,
                    Math.min(middle, window.innerWidth - width - margin),
                  ),
                  bottom: window.innerHeight - button.top + 8,
                },
          );
        }}
      >
        Why?
      </button>
      {place ? (
        // The window it is in leaves Escape to it.
        <div
          id={id}
          className="why-tell-ai"
          role="note"
          data-popup-open=""
          style={{ ...place, width }}
        >
          <strong>Answers made for you</strong>
          <ul>
            <li>
              <Languages aria-hidden="true" /> Uses the words of your field
            </li>
            <li>
              <BookOpen aria-hidden="true" /> Knows what you have published
            </li>
            <li>
              <MessageCircle aria-hidden="true" /> Less to explain each time
            </li>
          </ul>
          {hasPapers ? null : <p>Link your ORCID iD to add your papers.</p>}
          <p className="why-tell-ai-privacy">
            <ShieldCheck aria-hidden="true" />
            <span>
              An online AI gets this with your questions. A model on this computer keeps
              it here.
            </span>
          </p>
        </div>
      ) : null}
    </span>
  );
}
