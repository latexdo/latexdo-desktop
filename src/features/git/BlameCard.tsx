/*
 * Who wrote this line, on a small card beside the name at the end of the line.
 * The editor lives outside React: it calls pointAtBlame, and the card listens.
 */

import { useEffect, useState } from "react";
import { Check, Copy, FileDiff } from "lucide-react";
import type { GitBlameLine } from "../../types";
import {
  formatBlameAbsoluteDate,
  formatBlameRelativeTime,
  isUncommittedBlame,
} from "./inlineBlame";
import "./BlameCard.css";

interface Target {
  blame: GitBlameLine;
  place: { left: number; top: number; bottom: number };
}

const event = "latexdo:blame-card";
const openAfterMs = 280;
/** Long enough to move from the name onto the card. */
const closeAfterMs = 220;

/** Null when the mouse left the name. */
export function pointAtBlame(target: Target | null, atOnce = false): void {
  window.dispatchEvent(new CustomEvent(event, { detail: { target, atOnce } }));
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => [...part][0]!)
    .filter((_, index, all) => index === 0 || index === all.length - 1)
    .join("")
    .toUpperCase();

export function BlameCard({
  onShowChanges,
}: {
  onShowChanges: (hash: string) => void;
}) {
  const [shown, setShown] = useState<Target | null>(null);
  const [copied, setCopied] = useState(false);
  const [onCard, setOnCard] = useState(false);
  const [pointed, setPointed] = useState<Target | null>(null);

  useEffect(() => {
    const onPoint = ({
      detail,
    }: CustomEvent<{ target: Target | null; atOnce: boolean }>) => {
      setPointed(detail.target);
      if (!detail.atOnce) return;
      setOnCard(false);
      setShown(null);
    };
    const onKey = (key: KeyboardEvent) => {
      if (key.key === "Escape") pointAtBlame(null, true);
    };
    window.addEventListener(event, onPoint as EventListener);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener(event, onPoint as EventListener);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  useEffect(() => {
    if (onCard) return;
    const timer = window.setTimeout(
      () => {
        setShown(pointed);
        setCopied(false);
      },
      pointed ? openAfterMs : closeAfterMs,
    );
    return () => window.clearTimeout(timer);
  }, [onCard, pointed]);

  if (!shown) return null;
  const { blame, place } = shown;
  const own = isUncommittedBlame(blame);
  const below = place.bottom + 190 < window.innerHeight;
  return (
    <section
      className="blame-card"
      aria-label="Last change to this line"
      style={{
        left: Math.max(12, Math.min(place.left, window.innerWidth - 352)),
        ...(below
          ? { top: place.bottom + 6 }
          : { bottom: window.innerHeight - place.top + 6 }),
      }}
      onMouseEnter={() => setOnCard(true)}
      onMouseLeave={() => {
        setPointed(null);
        setOnCard(false);
      }}
    >
      {own ? (
        <>
          <strong className="blame-title">Not committed yet</strong>
          <p>You changed this line after your last commit.</p>
        </>
      ) : (
        <>
          <header>
            <span className="blame-face" aria-hidden="true">
              {initials(blame.author)}
            </span>
            <span>
              <strong>{blame.author}</strong>
              <small title={formatBlameAbsoluteDate(blame.authorTime)}>
                {formatBlameRelativeTime(blame.authorTime, new Date())} ·{" "}
                {formatBlameAbsoluteDate(blame.authorTime)}
              </small>
            </span>
          </header>
          <p className="blame-title">{blame.summary.trim() || "No message"}</p>
          <footer>
            <button
              type="button"
              onClick={() => {
                pointAtBlame(null, true);
                onShowChanges(blame.hash);
              }}
            >
              <FileDiff size={14} aria-hidden="true" />
              Show Changes
            </button>
            <button
              type="button"
              title="Copy the commit ID"
              onClick={() =>
                void navigator.clipboard.writeText(blame.hash).then(
                  () => setCopied(true),
                  () => undefined,
                )
              }
            >
              {copied ? (
                <Check size={14} aria-hidden="true" />
              ) : (
                <Copy size={14} aria-hidden="true" />
              )}
              {copied ? "Copied" : blame.shortHash}
            </button>
          </footer>
        </>
      )}
    </section>
  );
}
