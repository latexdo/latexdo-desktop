/* Shared by the pages of the Developer panel. */

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Copy } from "lucide-react";
import type { DeveloperState } from "../../../electron/developerMode";

export const duration = (ms: number) =>
  ms < 1000
    ? `${ms < 10 ? ms.toFixed(1) : Math.round(ms)} ms`
    : `${(ms / 1000).toFixed(1)} s`;

export const size = (bytes: number) =>
  bytes < 1_000_000
    ? `${Math.max(1, Math.round(bytes / 1000))} KB`
    : `${(bytes / 1_000_000).toFixed(1)} MB`;

export function CopyButton({
  text,
  children = "Copy",
}: {
  text: () => string;
  children?: ReactNode;
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const copy = () =>
    void navigator.clipboard.writeText(text()).then(
      () => {
        setCopied(true);
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setCopied(false), 1500);
      },
      () => undefined,
    );
  return (
    <button type="button" onClick={copy}>
      <Copy size={13} aria-hidden="true" /> {copied ? "Copied" : children}
    </button>
  );
}

/** Asks again each time the app says there is something new. */
export function useLatest<T>(
  ask: () => Promise<T>,
  version: number | undefined,
): T | null {
  const [value, setValue] = useState<T | null>(null);
  const asking = useRef(ask);
  useEffect(() => {
    if (version === undefined) return;
    let current = true;
    void asking.current().then(
      (next) => {
        if (current) setValue(next);
      },
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [version]);
  return value;
}

export function Numbers({ items }: { items: string[][] }) {
  return (
    <dl>
      {items.map(([name, value]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Null until it is known, and where there is no Developer Mode at all. */
export function useDeveloperState(): DeveloperState | null {
  const [state, setState] = useState<DeveloperState | null>(null);
  useEffect(() => {
    const api = window.latexdo;
    if (api?.runtime !== "desktop" || !api.getDeveloperState) return;
    let current = true;
    let heard = false;
    const stop = api.onDeveloperChanged((next) => {
      heard = true;
      setState(next);
    });
    void api.getDeveloperState().then(
      (first) => {
        // A change that arrived meanwhile is newer.
        if (current && !heard) setState(first);
      },
      () => undefined,
    );
    return () => {
      current = false;
      stop();
    };
  }, []);
  return state;
}
