import { useState, type ReactNode } from "react";
import { Check, ChevronRight, Copy } from "lucide-react";
import "./problemScreen.css";

/** What the window, or one part of it, shows once it has failed. */
export function ProblemScreen({
  picture,
  lead,
  title,
  text,
  error,
  whole = false,
  children,
}: {
  picture: ReactNode;
  /** Something kinder than the problem, said first. */
  lead?: ReactNode;
  title: string;
  text?: string;
  error: Error;
  /** The whole window failed, not one part of it. */
  whole?: boolean;
  /** The button that gets the person out. */
  children: ReactNode;
}) {
  const [copied, setCopied] = useState(false);
  const Heading = whole ? "h1" : "h2";
  const message = error.message || String(error);
  return (
    <div className="problem-screen" data-whole={whole || undefined} role="alert">
      <div className="problem-picture" aria-hidden="true">
        {picture}
      </div>
      {lead}
      <Heading>{title}</Heading>
      {text ? <p>{text}</p> : null}
      {children}
      <details>
        <summary>
          <ChevronRight size={13} aria-hidden="true" />
          Details
        </summary>
        <div>
          <code>{message}</code>
          <button
            type="button"
            aria-label={copied ? "Copied" : "Copy the details"}
            title={copied ? "Copied" : "Copy the details"}
            onClick={() =>
              void navigator.clipboard
                .writeText(error.stack || message)
                .then(() => setCopied(true))
                .catch(() => undefined)
            }
          >
            {copied ? <Check size={14} /> : <Copy size={14} />}
          </button>
        </div>
      </details>
    </div>
  );
}
