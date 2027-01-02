import { EventEmitter } from "node:events";
import { createServer } from "node:http";
import { afterEach, expect, it, vi } from "vitest";
import {
  createConsoleWatch,
  createNetworkWatch,
  serverHost,
} from "./developerWatch.js";

afterEach(() => vi.restoreAllMocks());

const listeners: Record<string, ((details: object) => void) | null> = {};
const keep = (name: string) => (listener: never) => void (listeners[name] = listener);
const session = {
  webRequest: {
    onSendHeaders: keep("sent"),
    onCompleted: keep("done"),
    onErrorOccurred: keep("failed"),
  },
} as never;

it("knows a server from LatexDo's own pages", () => {
  expect(serverHost("https://api.crossref.org/works?query=secret")).toBe(
    "api.crossref.org",
  );
  for (const own of [
    "latexdo://app/index.html",
    "http://localhost:5173/",
    "blob:x",
    "?",
  ])
    expect(serverHost(own)).toBeNull();
});

it("follows what the windows ask, without the address or the text", () => {
  const changed = vi.fn();
  const watch = createNetworkWatch(changed);
  watch.start(session);
  const request = { id: 7, url: "https://doi.org/10.1/secret", method: "GET" };
  listeners.sent!(request);
  listeners.done!({ ...request, statusCode: 200 });
  listeners.sent!({ ...request, id: 8 });
  listeners.failed!({ ...request, id: 8 });
  // Started before Developer Mode was on.
  listeners.done!({ ...request, id: 9, statusCode: 200 });
  expect(watch.list()).toMatchObject([
    { host: "doi.org", method: "GET", status: 200 },
    { host: "doi.org", status: null },
  ]);
  expect(JSON.stringify(watch.list())).not.toContain("secret");
  expect(changed).toHaveBeenCalledTimes(2);
  watch.stop();
  expect(watch.list()).toEqual([]);
  expect(listeners.done).toBeNull();
});

it("hears what the app asks through Node, except from this computer", async () => {
  const server = createServer((_request, response) => response.end("ok"));
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address() as { port: number };
  const watch = createNetworkWatch(() => undefined);
  watch.start(session);
  await (await fetch(`http://127.0.0.1:${port}/`)).text();
  expect(watch.list()).toEqual([]);
  await fetch("http://latexdo.invalid/secret").catch(() => undefined);
  watch.stop();
  server.close();
});

it("hears the app and its windows, and gives the console back", () => {
  const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const original = console.error;
  const watch = createConsoleWatch(() => undefined);
  const window = new EventEmitter();
  watch.start([window as never]);
  console.error("broken", { code: 3 }, new Error("why"));
  window.emit("console-message", {
    level: "warning",
    message: "careful",
    lineNumber: 12,
    sourceId: "latexdo://app/assets/index.js?v=1",
  });
  expect(quiet).toHaveBeenCalledOnce();
  expect(watch.list()).toMatchObject([
    {
      level: "error",
      where: "app",
      text: expect.stringContaining('broken {"code":3}'),
    },
    { level: "warning", where: "window", text: "careful", source: "index.js:12" },
  ]);
  watch.stop();
  expect(console.error).toBe(original);
  expect(window.listenerCount("console-message")).toBe(0);
});
