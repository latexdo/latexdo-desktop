import { ChevronDown, Globe } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  isLastPaperPlace,
  researchPlaces,
  setPlaces,
  usePlacesOff,
} from "../features/ai/researchPlaces";
import { useEscape } from "../useEscape";
import "./switch.css";
import "./ResearchPlaces.css";

const groups = [
  { title: "Papers", kind: "papers" },
  { title: "Also", kind: "other" },
] as const;

/** Where research may look: each place on or off. */
export function ResearchPlacesButton() {
  const [open, setOpen] = useState(false);
  const off = usePlacesOff();
  const ref = useRef<HTMLDivElement>(null);
  useEscape(open && (() => setOpen(false)));
  const listRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!open) return;
    // It opens upwards: as high as there is room, and scrolls beyond that.
    const top = ref.current!.closest(".ai-sidebar")?.getBoundingClientRect().top ?? 0;
    const room = ref.current!.getBoundingClientRect().top - top - 24;
    listRef.current!.style.maxHeight = `${Math.max(160, Math.min(520, room))}px`;
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", outside, true);
    return () => window.removeEventListener("pointerdown", outside, true);
  }, [open]);
  const on = researchPlaces.length - off.size;
  return (
    <div ref={ref} className="research-places" data-tour-id="ai-places">
      <button
        type="button"
        className="ai-research-toggle"
        aria-haspopup="dialog"
        aria-expanded={open}
        title={off.size ? `Not searched: ${[...off].join(", ")}` : "Where to search"}
        onClick={() => setOpen(!open)}
      >
        <Globe size={15} strokeWidth={1.9} aria-hidden="true" />
        {off.size ? `${on} of ${researchPlaces.length} sources` : "All sources"}
        <ChevronDown size={13} aria-hidden="true" />
      </button>
      {open ? (
        <div
          ref={listRef}
          className="research-places-list"
          role="dialog"
          aria-label="Where to search"
        >
          <header>
            <strong>Where to search</strong>
            {off.size ? (
              <button type="button" onClick={() => setPlaces([...off], true)}>
                All on
              </button>
            ) : null}
          </header>
          {groups.map(({ title, kind }) => (
            <section key={kind} aria-label={title}>
              <h3>{title}</h3>
              {researchPlaces
                .filter((place) => place.kind === kind)
                .map(({ name, about }) => {
                  const last = isLastPaperPlace(name);
                  return (
                    <label
                      key={name}
                      title={last ? "One place for papers stays on" : undefined}
                    >
                      <span>{name}</span>
                      <small>{about}</small>
                      <input
                        type="checkbox"
                        role="switch"
                        className="switch-input"
                        aria-label={name}
                        checked={!off.has(name)}
                        disabled={last}
                        onChange={(event) => setPlaces([name], event.target.checked)}
                      />
                    </label>
                  );
                })}
            </section>
          ))}
        </div>
      ) : null}
    </div>
  );
}
