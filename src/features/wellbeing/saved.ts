/* A small value that is kept between two starts, and shared by the window. */
import { useSyncExternalStore } from "react";

export interface Saved<T> {
  get: () => T;
  set: (next: T | ((current: T) => T)) => void;
  use: () => T;
  /** For tests: reads the storage again. */
  forget: () => void;
}

export function saved<T>(key: string, read: (stored: unknown) => T): Saved<T> {
  let value: { is: T } | null = null;
  const listeners = new Set<() => void>();
  const get = () => {
    if (!value) {
      let stored: unknown = null;
      try {
        stored = JSON.parse(localStorage.getItem(key) ?? "null");
      } catch {
        /* Unreadable or no storage: start afresh. */
      }
      value = { is: read(stored) };
    }
    return value.is;
  };
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };
  return {
    get,
    set: (next) => {
      value = {
        is: typeof next === "function" ? (next as (current: T) => T)(get()) : next,
      };
      try {
        localStorage.setItem(key, JSON.stringify(value.is));
      } catch {
        /* It still holds for this session. */
      }
      for (const listener of listeners) listener();
    },
    use: () => useSyncExternalStore(subscribe, get, get),
    forget: () => {
      value = null;
    },
  };
}
