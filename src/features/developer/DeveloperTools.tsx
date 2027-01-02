/* The Network, Console and Try Out pages of the Developer panel. */

import { useEffect, useState, type ReactNode } from "react";
import type {
  DeveloperNetwork,
  DeveloperState,
  DeveloperVision,
} from "../../../electron/developerMode";
import type { ConsoleMessage, NetworkContact } from "../../../electron/developerWatch";
import { notify } from "../notifications/notifications";
import { CopyButton, duration, useLatest } from "./developerParts";

/** Why LatexDo talks to a server. The first match counts. */
const reasons: [RegExp, string][] = [
  [/^collab\.latexdo\.org$/, "Sharing"],
  [/^status\.latexdo\.org$/, "Sharing status"],
  [/^reports\.latexdo\.org$/, "Crash reports"],
  [/(?:^|\.)latexdo\.org$/, "Updates"],
  [/^latexdo\.github\.io$/, "Extensions"],
  [/(?:^|\.)github(?:usercontent)?\.com$/, "Updates and GitHub"],
  [
    /(?:^|\.)(?:crossref|openalex|datacite|doi|arxiv|semanticscholar|unpaywall|dblp)\.org$/,
    "Papers and citations",
  ],
  [/(?:^|\.)orcid\.org$/, "ORCID profile"],
  [
    /(?:^|\.)(?:openai|anthropic|mistral|groq|deepseek|openrouter|googleapis|cohere|x)\.(?:com|ai)$/,
    "AI assistant",
  ],
  [/(?:^|\.)huggingface\.co$/, "Models for this computer"],
];

export const reasonFor = (host: string) =>
  reasons.find(([pattern]) => pattern.test(host.replace(/:\d+$/, "")))?.[1] ?? "Other";

const failed = ({ status }: NetworkContact) => status === null || status >= 400;

interface Server {
  host: string;
  times: number;
  failures: number;
  average: number;
  last: number;
}

export function byServer(contacts: NetworkContact[]): Server[] {
  const servers = new Map<string, NetworkContact[]>();
  for (const contact of contacts)
    servers.set(contact.host, [...(servers.get(contact.host) ?? []), contact]);
  return [...servers]
    .map(([host, list]) => ({
      host,
      times: list.length,
      failures: list.filter(failed).length,
      average: list.reduce((sum, { ms }) => sum + ms, 0) / list.length,
      last: Math.max(...list.map(({ at }) => at)),
    }))
    .sort((a, b) => b.last - a.last);
}

const clear = (what: "network" | "console") =>
  void window.latexdo.clearDeveloperList(what).catch(() => undefined);

export function Network({ version }: { version: number | undefined }) {
  const contacts = useLatest(() => window.latexdo.getDeveloperNetwork(), version);
  const servers = byServer(contacts ?? []);
  const text = () =>
    servers
      .map(
        ({ host, times, failures, average }) =>
          `${host} (${reasonFor(host)}): ${times}×, ${duration(average)} on average, ${failures} failed`,
      )
      .join("\n");
  return (
    <>
      <div className="developer-scroll">
        {servers.length ? (
          <ol aria-label="Servers">
            {servers.map(({ host, times, failures, average, last }) => (
              <li
                key={host}
                className="developer-server"
                data-failed={failures > 0 || undefined}
              >
                <strong>{host}</strong>
                <span>{failures ? `${failures} failed` : duration(average)}</span>
                <small>
                  {reasonFor(host)} · {times === 1 ? "once" : `${times} times`}
                </small>
                <small>{new Date(last).toLocaleTimeString()}</small>
              </li>
            ))}
          </ol>
        ) : (
          <p>
            LatexDo has not contacted any server since Developer Mode was turned on.
          </p>
        )}
      </div>
      <footer className="developer-actions">
        <CopyButton text={text} />
        <button type="button" onClick={() => clear("network")}>
          Clear
        </button>
      </footer>
    </>
  );
}

const levels = { all: "All", warning: "Warnings", error: "Errors" };
type Level = keyof typeof levels;

export function Console({ version }: { version: number | undefined }) {
  const messages = useLatest(() => window.latexdo.getDeveloperConsole(), version);
  const [level, setLevel] = useState<Level>("all");
  const [search, setSearch] = useState("");
  const wanted = search.trim().toLowerCase();
  const shown = (messages ?? [])
    .filter(
      (message) =>
        (level === "all" || message.level === level) &&
        `${message.text} ${message.source}`.toLowerCase().includes(wanted),
    )
    .reverse();
  const line = ({ at, level: kind, where, text, source }: ConsoleMessage) =>
    `${new Date(at).toISOString()} ${where} ${kind}: ${text}${source ? ` (${source})` : ""}`;
  return (
    <>
      <div className="developer-tools">
        <div role="group" aria-label="Messages shown">
          {(Object.keys(levels) as Level[]).map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={level === id}
              onClick={() => setLevel(id)}
            >
              {levels[id]}
            </button>
          ))}
        </div>
        <input
          type="search"
          value={search}
          placeholder="Search"
          aria-label="Search messages"
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>
      {shown.length ? (
        <ol className="developer-scroll" aria-label="Messages">
          {shown.map((message) => (
            <li
              key={message.id}
              className="developer-message"
              data-level={message.level}
            >
              <code>{message.text}</code>
              <small>
                {new Date(message.at).toLocaleTimeString()} ·{" "}
                {message.source || (message.where === "app" ? "App" : "Window")}
              </small>
            </li>
          ))}
        </ol>
      ) : (
        <p className="developer-scroll">
          {messages?.length ? "No message matches." : "The app's messages appear here."}
        </p>
      )}
      <footer className="developer-actions">
        <CopyButton text={() => shown.map(line).join("\n")} />
        <button type="button" onClick={() => clear("console")}>
          Clear
        </button>
      </footer>
    </>
  );
}

function Row({
  title,
  note,
  children,
}: {
  title: string;
  note: string;
  children: ReactNode;
}) {
  return (
    <label className="developer-try">
      <span>
        <strong>{title}</strong>
        <small>{note}</small>
      </span>
      {children}
    </label>
  );
}

const visions: Record<DeveloperVision, string> = {
  none: "Normal",
  deuteranopia: "No green",
  protanopia: "No red",
  tritanopia: "No blue",
  achromatopsia: "No color",
};
const networks: Record<DeveloperNetwork, string> = {
  normal: "Normal",
  slow: "Slow",
  offline: "Offline",
};

export function TryOut({
  state,
  onInspect,
  onLite,
}: {
  state: DeveloperState;
  onInspect: () => void;
  onLite: () => void;
}) {
  const change = (patch: Parameters<typeof window.latexdo.changeDeveloperTrial>[0]) =>
    void window.latexdo.changeDeveloperTrial(patch).catch(() => {
      notify("That could not be changed.", { severity: "error" });
    });
  const toggle = (key: "slowComputer" | "reducedMotion" | "borders") => (
    <input
      type="checkbox"
      checked={state[key]}
      onChange={() => change({ [key]: !state[key] })}
    />
  );
  return (
    <>
      <div className="developer-scroll">
        <Row
          title="Color vision"
          note="See your figures as a color-blind reader sees them."
        >
          <select
            value={state.vision}
            onChange={(event) =>
              change({ vision: event.target.value as DeveloperVision })
            }
          >
            {Object.entries(visions).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Row>
        <Row title="Internet connection" note="How this window copes with bad Wi-Fi.">
          <select
            value={state.network}
            onChange={(event) =>
              change({ network: event.target.value as DeveloperNetwork })
            }
          >
            {Object.entries(networks).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Row>
        <Row title="Slow computer" note="Makes this window four times slower.">
          {toggle("slowComputer")}
        </Row>
        <Row title="Reduce motion" note="As if the system asked for fewer animations.">
          {toggle("reducedMotion")}
        </Row>
        <Row title="Layout borders" note="A line around every part of the window.">
          {toggle("borders")}
        </Row>
        <div className="developer-try">
          <span>
            <strong>Inspect a part of the window</strong>
            <small>Point at it to see its name and size, click to open its code.</small>
          </span>
          <button type="button" onClick={onInspect}>
            Choose…
          </button>
        </div>
        <div className="developer-try">
          <span>
            <strong>LatexDo Lite</strong>
            <small>Only writing and the PDF, for a very old computer.</small>
          </span>
          <button type="button" onClick={onLite}>
            Open
          </button>
        </div>
      </div>
      <footer>Everything goes back when you turn Developer Mode off.</footer>
    </>
  );
}

/** "button.compile-button", with its React component when it still has a name. */
export function describeElement(element: Element): string {
  const classes = [...element.classList].slice(0, 2).map((name) => `.${name}`);
  const key = Object.keys(element).find((name) => name.startsWith("__reactFiber$"));
  let fiber = key ? (element as unknown as Record<string, Fiber | null>)[key] : null;
  let component = "";
  while (fiber && !component) {
    const name = typeof fiber.type === "function" ? fiber.type.name : "";
    // A packaged app has its names shortened to a letter or two.
    if (name.length > 3) component = name;
    fiber = fiber.return;
  }
  const { width, height } = element.getBoundingClientRect();
  return [
    element.tagName.toLowerCase() + classes.join(""),
    component && `<${component}>`,
    `${Math.round(width)} × ${Math.round(height)}`,
  ]
    .filter(Boolean)
    .join("  ");
}

interface Fiber {
  type: unknown;
  return: Fiber | null;
}

export function ElementPicker({ onDone }: { onDone: () => void }) {
  const [target, setTarget] = useState<Element | null>(null);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onDone();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onDone]);

  const box = target?.getBoundingClientRect();
  return (
    <div
      className="developer-picker"
      role="presentation"
      onPointerMove={(event) => {
        // The picker covers the window: what matters is right behind it.
        const [, behind] = document
          .elementsFromPoint(event.clientX, event.clientY)
          .filter(
            (element, index) => index === 0 || !element.closest(".developer-picker"),
          );
        // The button, not one line of its icon.
        setTarget(behind?.closest("svg")?.parentElement ?? behind ?? null);
      }}
      onClick={(event) => {
        const { clientX, clientY } = event;
        onDone();
        // Once the picker is gone, so that it is not what gets inspected.
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            void window.latexdo
              .inspectDeveloperElement(clientX, clientY)
              .catch(() => undefined);
          }),
        );
      }}
    >
      {target && box ? (
        <>
          <i
            style={{
              left: box.left,
              top: box.top,
              width: box.width,
              height: box.height,
            }}
          />
          <output
            style={{
              left: Math.max(6, Math.min(box.left, window.innerWidth - 260)),
              top: box.bottom + 34 < window.innerHeight ? box.bottom + 6 : box.top + 6,
            }}
          >
            {describeElement(target)}
          </output>
        </>
      ) : null}
    </div>
  );
}
