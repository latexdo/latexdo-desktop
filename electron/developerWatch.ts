/*
 * What Developer Mode follows while it is on: the servers LatexDo contacts, and
 * the messages its code writes. Kept in memory on this computer, and forgotten
 * when it is turned off.
 */

import type { Session, WebContents } from "electron";
import diagnostics from "node:diagnostics_channel";

/** One contact with a server: which one and how it went, never what was said. */
export interface NetworkContact {
  id: number;
  at: number;
  host: string;
  method: string;
  /** Null when no answer came. */
  status: number | null;
  ms: number;
}

export interface ConsoleMessage {
  id: number;
  at: number;
  level: "info" | "warning" | "error";
  where: "app" | "window";
  text: string;
  /** File and line, when known. */
  source: string;
}

const maxContacts = 300;
const maxMessages = 300;
const maxText = 2_000;

/** The host of a real server; null for LatexDo's own pages and files. */
export function serverHost(address: string): string | null {
  try {
    const url = new URL(address);
    return /^(?:https?|wss?):$/.test(url.protocol) &&
      !/^(?:localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname)
      ? url.host
      : null;
  } catch {
    return null;
  }
}

function recent<T extends { id: number }>(limit: number, changed: () => void) {
  let items: T[] = [];
  let next = 1;
  return {
    list: () => items,
    clear: () => {
      items = [];
      changed();
    },
    add: (item: Omit<T, "id">) => {
      items.push({ ...item, id: next++ } as T);
      if (items.length > limit) items.shift();
      changed();
    },
  };
}

interface NodeRequest {
  origin?: unknown;
  method?: unknown;
}

export function createNetworkWatch(changed: () => void) {
  const contacts = recent<NetworkContact>(maxContacts, changed);
  const add = (
    address: string,
    method: string,
    startedAt: number,
    status: number | null,
  ) => {
    const host = serverHost(address);
    if (!host) return;
    const ms = Math.max(0, Math.round(performance.now() - startedAt));
    contacts.add({ at: Date.now() - ms, host, method, status, ms });
  };

  // The app's background part asks through Node, the windows through Chromium.
  const started = new WeakMap<object, number>();
  const nodeDone = (request: NodeRequest, status: number | null) => {
    const startedAt = started.get(request);
    if (startedAt === undefined) return;
    started.delete(request);
    add(String(request.origin), String(request.method ?? "GET"), startedAt, status);
  };
  const nodeChannels: [string, (message: unknown) => void][] = [
    [
      "undici:request:create",
      (message) =>
        void started.set((message as { request: object }).request, performance.now()),
    ],
    [
      "undici:request:headers",
      (message) => {
        const { request, response } = message as {
          request: NodeRequest;
          response: { statusCode: number };
        };
        nodeDone(request, response.statusCode);
      },
    ],
    [
      "undici:request:error",
      (message) => nodeDone((message as { request: NodeRequest }).request, null),
    ],
  ];

  let session: Session | null = null;
  const windowStarted = new Map<number, number>();
  return {
    ...contacts,
    start(target: Session): void {
      if (session) return;
      session = target;
      for (const [name, listener] of nodeChannels)
        diagnostics.subscribe(name, listener);
      const finish = (
        { id, url, method }: { id: number; url: string; method: string },
        status: number | null,
      ) => {
        const startedAt = windowStarted.get(id);
        windowStarted.delete(id);
        if (startedAt !== undefined) add(url, method, startedAt, status);
      };
      target.webRequest.onSendHeaders((details) => {
        if (serverHost(details.url)) windowStarted.set(details.id, performance.now());
      });
      target.webRequest.onCompleted((details) => finish(details, details.statusCode));
      target.webRequest.onErrorOccurred((details) => finish(details, null));
    },
    stop(): void {
      if (!session) return;
      for (const [name, listener] of nodeChannels)
        diagnostics.unsubscribe(name, listener);
      session.webRequest.onSendHeaders(null);
      session.webRequest.onCompleted(null);
      session.webRequest.onErrorOccurred(null);
      session = null;
      windowStarted.clear();
      contacts.clear();
    },
  };
}

const levels = { log: "info", info: "info", warn: "warning", error: "error" } as const;

function describe(value: unknown): string {
  if (typeof value === "string") return value;
  if (value instanceof Error) return value.stack ?? `${value.name}: ${value.message}`;
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

export function createConsoleWatch(changed: () => void) {
  const messages = recent<ConsoleMessage>(maxMessages, changed);
  const windows = new Map<WebContents, () => void>();
  let restore: (() => void) | null = null;

  const watchWindow = (contents: WebContents) => {
    if (!restore || windows.has(contents)) return;
    const heard = (details: {
      level: string;
      message: string;
      lineNumber: number;
      sourceId: string;
    }) =>
      messages.add({
        at: Date.now(),
        level:
          details.level === "error" || details.level === "warning"
            ? details.level
            : "info",
        where: "window",
        text: details.message.slice(0, maxText),
        source: details.sourceId
          ? `${details.sourceId.split(/[?#]/)[0].split("/").pop()}:${details.lineNumber}`
          : "",
      });
    contents.on("console-message", heard);
    contents.once("destroyed", () => windows.delete(contents));
    windows.set(contents, () => contents.off("console-message", heard));
  };

  return {
    ...messages,
    watchWindow,
    start(targets: WebContents[]): void {
      if (restore) return;
      const originals = { ...console };
      for (const name of Object.keys(levels) as (keyof typeof levels)[]) {
        console[name] = (...values: unknown[]) => {
          originals[name](...values);
          messages.add({
            at: Date.now(),
            level: levels[name],
            where: "app",
            text: values.map(describe).join(" ").slice(0, maxText),
            source: "",
          });
        };
      }
      restore = () => {
        for (const name of Object.keys(levels) as (keyof typeof levels)[])
          console[name] = originals[name];
      };
      targets.forEach(watchWindow);
    },
    stop(): void {
      restore?.();
      restore = null;
      for (const forget of windows.values()) forget();
      windows.clear();
      messages.clear();
    },
  };
}
