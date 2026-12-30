import { Lock } from "lucide-react";
import { useId } from "react";
import "./PrivateNote.css";

/** A small lock; what it means pops out when it is pointed at or pressed. */
export function PrivateNote() {
  const id = useId();
  return (
    <span className="private-note">
      <button
        type="button"
        aria-label="Private"
        aria-describedby={id}
        onKeyDown={(event) => {
          if (event.key === "Escape") event.currentTarget.blur();
        }}
      >
        <Lock size={14} aria-hidden="true" />
      </button>
      <span className="private-note-bubble" role="tooltip" id={id}>
        Kept on this computer
      </span>
    </span>
  );
}
