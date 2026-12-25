import type { IpcMainEvent, IpcMainInvokeEvent, WebContents } from "electron";
import { beforeEach, describe, expect, it, vi } from "vitest";

const registration = vi.hoisted(() => ({ handle: vi.fn(), on: vi.fn() }));
vi.mock("electron", () => ({ ipcMain: registration }));
import {
  ipcMain,
  onRequestBug,
  trustIpcRenderer,
  watchRequests,
} from "./trustedIpc.js";

function sender(url = "latexdo://app/index.html") {
  const mainFrame = { url };
  const contents = { mainFrame, isDestroyed: () => false } as unknown as WebContents;
  const event = { sender: contents, senderFrame: mainFrame } as IpcMainInvokeEvent;
  return { contents, event, mainFrame };
}
beforeEach(() => vi.clearAllMocks());

describe("privileged IPC sender boundary", () => {
  it("allows only the registered window main frame at its renderer URL", async () => {
    const { contents, event } = sender();
    trustIpcRenderer(contents, "latexdo://app/index.html");
    const handler = vi.fn().mockResolvedValue("result");
    ipcMain.handle("file:read", handler);
    const invoke = registration.handle.mock.calls[0][1];
    expect(await invoke(event, "argument")).toBe("result");
    expect(handler).toHaveBeenCalledWith(event, "argument");
    expect(() =>
      invoke({ ...event, senderFrame: { url: event.senderFrame?.url } }),
    ).toThrow(/Untrusted/);
  });
  it.each([
    "https://attacker.test/",
    "latexdo://other/index.html",
    "latexdo://app/other.html",
    "file:///index.html",
  ])("rejects unexpected navigation to %s", (url) => {
    const { contents, event } = sender(url);
    trustIpcRenderer(contents, "latexdo://app/index.html");
    const handler = vi.fn();
    ipcMain.handle("ai:credential-get", handler);
    expect(() => registration.handle.mock.calls[0][1](event)).toThrow(/Untrusted/);
    expect(handler).not.toHaveBeenCalled();
  });
  it("rejects an unregistered window even at the correct URL", () => {
    const { event } = sender();
    ipcMain.handle("file:write", vi.fn());
    expect(() => registration.handle.mock.calls[0][1](event)).toThrow(/Untrusted/);
  });
  it("drops unauthorized fire-and-forget messages without crashing", () => {
    const { event } = sender();
    const handler = vi.fn();
    ipcMain.on("terminal:write", handler);
    expect(() =>
      registration.on.mock.calls[0][1](event as unknown as IpcMainEvent, "command"),
    ).not.toThrow();
    expect(handler).not.toHaveBeenCalled();
  });
  it("allows development renderer hashes but rejects a different port", () => {
    const { contents, event, mainFrame } = sender(
      "http://127.0.0.1:5173/#share=example",
    );
    trustIpcRenderer(contents, "http://127.0.0.1:5173/");
    const handler = vi.fn();
    ipcMain.handle("file:read", handler);
    const invoke = registration.handle.mock.calls[0][1];
    invoke(event);
    expect(handler).toHaveBeenCalledOnce();
    mainFrame.url = "http://127.0.0.1:5174/";
    expect(() => invoke(event)).toThrow(/Untrusted/);
  });
});

describe("trusted sender edge cases", () => {
  it("rejects a destroyed sender and a malformed frame URL", () => {
    const { contents, event, mainFrame } = sender();
    trustIpcRenderer(contents, "latexdo://app/index.html");
    const handler = vi.fn();
    ipcMain.handle("file:read", handler);
    const invoke = registration.handle.mock.calls[0][1];
    mainFrame.url = "not a url";
    expect(() => invoke(event)).toThrow(/Untrusted/);
    mainFrame.url = "latexdo://app/index.html";
    (contents as unknown as { isDestroyed: () => boolean }).isDestroyed = () => true;
    expect(() => invoke(event)).toThrow(/Untrusted/);
    expect(handler).not.toHaveBeenCalled();
  });

  it("rejects a missing sender frame and URLs carrying credentials", () => {
    const { contents, event, mainFrame } = sender();
    trustIpcRenderer(contents, "http://127.0.0.1:5173/");
    const handler = vi.fn();
    ipcMain.on("terminal:write", handler);
    const on = registration.on.mock.calls[0][1];
    on({ ...event, senderFrame: null } as unknown as IpcMainEvent);
    mainFrame.url = "http://user@127.0.0.1:5173/";
    on(event as unknown as IpcMainEvent);
    mainFrame.url = "http://:pw@127.0.0.1:5173/";
    on(event as unknown as IpcMainEvent);
    expect(handler).not.toHaveBeenCalled();
    mainFrame.url = "http://127.0.0.1:5173/";
    on(event as unknown as IpcMainEvent, "data");
    expect(handler).toHaveBeenCalledWith(event, "data");
  });
  it("reports bugs in a handler, not problems it explains", async () => {
    const { contents, event } = sender();
    trustIpcRenderer(contents, "latexdo://app/index.html");
    const bugs = vi.fn();
    onRequestBug(bugs);
    const run = async (handler: () => unknown) => {
      registration.handle.mockClear();
      ipcMain.handle("git:status", handler);
      return registration.handle.mock.calls[0][1](event);
    };
    const bug = new TypeError("x is undefined");
    await expect(run(() => Promise.reject(bug))).rejects.toBe(bug);
    await expect(
      run(() => {
        throw bug;
      }),
    ).rejects.toBe(bug);
    expect(bugs.mock.calls).toEqual([
      ["git:status", bug],
      ["git:status", bug],
    ]);
    bugs.mockClear();
    for (const error of [
      new Error("That file is gone."),
      new TypeError("fetch failed"),
    ])
      await expect(run(() => Promise.reject(error))).rejects.toBe(error);
    expect(bugs).not.toHaveBeenCalled();
  });

  it("tells a watcher each request's name, time and outcome, never its content", async () => {
    const { contents, event } = sender();
    trustIpcRenderer(contents, "latexdo://app/index.html");
    const watcher = vi.fn();
    const run = async (handler: () => unknown) => {
      registration.handle.mockClear();
      ipcMain.handle("file:read", handler);
      return registration.handle.mock.calls[0][1](event, "secret.tex");
    };
    watchRequests(watcher);
    expect(await run(() => "now")).toBe("now");
    expect(await run(async () => "later")).toBe("later");
    await expect(run(() => Promise.reject(new Error("gone")))).rejects.toThrow("gone");
    await expect(
      run(() => {
        throw new Error("gone");
      }),
    ).rejects.toThrow("gone");
    expect(watcher.mock.calls).toEqual([
      ["file:read", expect.any(Number), true],
      ["file:read", expect.any(Number), true],
      ["file:read", expect.any(Number), false],
      ["file:read", expect.any(Number), false],
    ]);
    watchRequests(null);
    await run(() => "unwatched");
    expect(watcher).toHaveBeenCalledTimes(4);
  });
});
