import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PaperExtension } from "../../../electron/extensions";

const storageKey = "latexdo.extensions.installed.v2";
/** Starting LatexDo comes first. */
const startDelayMs = import.meta.env.MODE === "test" ? 0 : 1_500;

function readInstalled(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
    return Array.isArray(saved)
      ? saved.filter((id): id is string => typeof id === "string")
      : [];
  } catch {
    return [];
  }
}

/** The extensions there are, and which of them were installed here. */
export function useExtensions(onStatusMessage: (message: string) => void) {
  const [all, setAll] = useState<PaperExtension[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [installedIds, setInstalledIds] = useState(readInstalled);

  const mounted = useRef(true);
  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const found = await window.latexdo.fetchExtensions();
      if (!mounted.current) return;
      setAll(found);
      setFailed(false);
    } catch {
      if (mounted.current) setFailed(true);
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, []);
  useEffect(() => {
    mounted.current = true;
    const timer = setTimeout(() => void refresh(), startDelayMs);
    return () => {
      mounted.current = false;
      clearTimeout(timer);
    };
  }, [refresh]);

  useEffect(() => {
    localStorage.setItem(storageKey, JSON.stringify(installedIds));
  }, [installedIds]);

  const install = useCallback(
    ({ id, name }: PaperExtension) => {
      setInstalledIds((ids) => (ids.includes(id) ? ids : [...ids, id]));
      onStatusMessage(`${name} is now in Tools.`);
    },
    [onStatusMessage],
  );
  const remove = useCallback(
    ({ id, name }: PaperExtension) => {
      setInstalledIds((ids) => ids.filter((each) => each !== id));
      onStatusMessage(`${name} was removed.`);
    },
    [onStatusMessage],
  );

  const installed = useMemo(
    () => all.filter(({ id }) => installedIds.includes(id)),
    [all, installedIds],
  );
  return useMemo(
    () => ({ all, installed, loading, failed, refresh, install, remove }),
    [all, installed, loading, failed, refresh, install, remove],
  );
}

export type Extensions = ReturnType<typeof useExtensions>;
