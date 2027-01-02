import { useEffect, useRef } from "react";

interface Open {
  close: () => void;
  /** Came by itself, such as a tip: it goes, and the key still does its work. */
  shared: boolean;
}

/** What is open now, the newest last. */
const open: Open[] = [];

function onKeyDown(event: KeyboardEvent) {
  if (event.key !== "Escape" || event.isComposing || event.defaultPrevented) return;
  // The browser closes its own dialogs, and what is under one stays.
  if (document.querySelector("dialog[open]")) return;
  const top = open.filter(({ shared }) => !shared).at(-1);
  if (top) {
    event.preventDefault();
    event.stopPropagation();
    top.close();
    return;
  }
  for (const { close } of [...open]) close();
}

/**
 * Escape closes what is open, wherever the keyboard is: the newest first, one
 * at a time. Give null while there is nothing to close.
 */
export function useEscape(
  close: (() => void) | null | undefined | false,
  { shared = false }: { shared?: boolean } = {},
): void {
  const latest = useRef(close);
  latest.current = close;
  const active = Boolean(close);
  useEffect(() => {
    if (!active) return;
    const entry: Open = {
      close: () => {
        if (latest.current) latest.current();
      },
      shared,
    };
    // First in the window: the editor below would keep the key for itself.
    if (!open.length) window.addEventListener("keydown", onKeyDown, true);
    open.push(entry);
    return () => {
      open.splice(open.indexOf(entry), 1);
      if (!open.length) window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [active, shared]);
}
