import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import "./StartScreen.css";

export interface StartWay {
  icon: LucideIcon;
  title: string;
  /** Two or three words. */
  hint: string;
  onClick: () => void;
  disabled?: boolean;
}

/** An empty place, the same everywhere: a picture, a title, and ways to begin. */
export function StartScreen({
  picture,
  title,
  heading: Heading = "h1",
  lead,
  ways,
  children,
}: {
  picture: ReactNode;
  title: string;
  /** "h2" where the page has a title of its own. */
  heading?: "h1" | "h2";
  lead?: string;
  ways: StartWay[];
  children?: ReactNode;
}) {
  return (
    <div className="start-screen">
      <div className="start-screen-picture">{picture}</div>
      <Heading>{title}</Heading>
      {lead ? <p>{lead}</p> : null}
      <section className="start-screen-ways" aria-label="Start">
        {ways.map(({ icon: Icon, title: name, hint, ...button }) => (
          <button
            key={name}
            type="button"
            className="start-screen-way"
            aria-label={name}
            aria-description={hint}
            {...button}
          >
            <Icon size={28} strokeWidth={1.5} aria-hidden="true" />
            <strong>{name}</strong>
            <small>{hint}</small>
          </button>
        ))}
      </section>
      {children}
    </div>
  );
}
