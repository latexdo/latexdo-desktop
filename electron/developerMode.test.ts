import { beforeEach, describe, expect, it, vi } from "vitest";

const native = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown, ...args: unknown[]) => Promise<unknown>>(),
  windows: [] as unknown[],
  focused: null as unknown,
  start: vi.fn(),
  stop: vi.fn(),
  save: vi.fn(),
  message: vi.fn(),
  show: vi.fn(),
  openPath: vi.fn(),
  external: vi.fn(),
  watcher: null as ((name: string, ms: number, ok: boolean) => void) | null,
  created: null as ((event: unknown, window: unknown) => void) | null,
  copy: vi.fn(),
  rm: vi.fn(),
}));
vi.mock("electron", () => ({
  app: {
    on: (_name: string, listener: never) => (native.created = listener),
    getPath: (name: string) => `/${name}`,
    getAppMetrics: () => [
      { memory: { workingSetSize: 102_400 }, cpu: { percentCPUUsage: 1.4 } },
      { memory: { workingSetSize: 51_200 }, cpu: { percentCPUUsage: 2.2 } },
    ],
  },
  BrowserWindow: {
    getAllWindows: () => native.windows,
    getFocusedWindow: () => native.focused,
  },
  contentTracing: { startRecording: native.start, stopRecording: native.stop },
  dialog: { showSaveDialog: native.save, showMessageBox: native.message },
  shell: {
    showItemInFolder: native.show,
    openPath: native.openPath,
    openExternal: native.external,
  },
}));
vi.mock("node:fs/promises", () => ({
  default: { copyFile: native.copy, rm: native.rm },
  copyFile: native.copy,
  rm: native.rm,
}));
vi.mock("./trustedIpc.js", () => ({
  ipcMain: {
    handle: (name: string, handler: never) => native.handlers.set(name, handler),
  },
  watchRequests: (watcher: never) => (native.watcher = watcher),
}));
import { createDeveloperMode } from "./developerMode.js";

const session = { clearCache: vi.fn(async () => undefined) };
let attached = false;
const tools = {
  isAttached: () => attached,
  attach: vi.fn(() => void (attached = true)),
  detach: vi.fn(() => void (attached = false)),
  sendCommand: vi.fn(async (_name: string, _options?: object) => undefined),
};
const contents = { send: vi.fn(), closeDevTools: vi.fn(), session, debugger: tools };
const window = { isDestroyed: () => false, webContents: contents };
const host = {
  save: vi.fn(async () => undefined),
  rebuildMenu: vi.fn(),
  openInWindow: vi.fn(),
  reload: vi.fn(),
  repositoryUrl: "https://example.org/source",
};

function setUp() {
  const mode = createDeveloperMode(host);
  mode.registerIpc();
  const call = (name: string, ...args: unknown[]) =>
    native.handlers.get(name)!({}, ...args);
  const items = () => {
    const visit = (list: any[]): any[] =>
      list.flatMap((item) => [item, ...visit(item.submenu ?? [])]);
    return visit((mode.menu()?.submenu ?? []) as any[]);
  };
  const click = (label: string) =>
    items()
      .find((item) => item.label === label)
      .click();
  return { mode, call, items, click };
}

beforeEach(() => {
  vi.clearAllMocks();
  native.windows = [window, { isDestroyed: () => true }];
  native.focused = window;
  native.watcher = null;
  attached = false;
  native.start.mockResolvedValue(undefined);
  native.stop.mockResolvedValue("/tmp/trace");
  native.rm.mockResolvedValue(undefined);
  native.copy.mockResolvedValue(undefined);
  native.save.mockResolvedValue({ canceled: false, filePath: "/out.json" });
});

describe("Developer Mode", () => {
  it("is off at first: no menu, no list of requests, no report", async () => {
    const { mode, call } = setUp();
    mode.restore(false);
    expect(mode.menu()).toBeNull();
    expect(native.watcher).toBeNull();
    expect(await call("app:developer-state")).toMatchObject({ enabled: false });
    await expect(call("app:developer-report")).rejects.toThrow("off");
    await expect(call("app:developer-set", "yes")).rejects.toThrow("Invalid");
    expect(host.save).not.toHaveBeenCalled();
  });

  it("remembers the choice, shows the menu and tells the windows", async () => {
    const { mode, call } = setUp();
    expect(await call("app:developer-set", true)).toMatchObject({ enabled: true });
    expect(host.save).toHaveBeenCalledWith(true);
    expect(host.rebuildMenu).toHaveBeenCalled();
    expect(contents.send).toHaveBeenCalledWith(
      "app:developer-changed",
      expect.objectContaining({ enabled: true }),
    );
    expect(mode.menu()?.label).toBe("Developer");
    await call("app:developer-set", true);
    expect(host.save).toHaveBeenCalledOnce();
  });

  it("stays off when the choice cannot be saved", async () => {
    const { mode, call } = setUp();
    host.save.mockRejectedValueOnce(new Error("disk full"));
    await expect(call("app:developer-set", true)).rejects.toThrow("disk full");
    expect(mode.menu()).toBeNull();
  });

  it("lists the latest requests by name and time, without its own", async () => {
    const { mode, call } = setUp();
    mode.restore(true);
    for (let index = 0; index < 201; index += 1)
      native.watcher!("file:read", index, true);
    native.watcher!("app:developer-report", 1, true);
    native.watcher!("git:status", 5, false);
    const report = (await call("app:developer-report")) as any;
    expect(report).toMatchObject({ memory: 150, processor: 4 });
    expect(report.requests).toHaveLength(200);
    expect(report.requests.at(-1)).toMatchObject({
      name: "git:status",
      ms: 5,
      ok: false,
    });
  });

  it("puts everything back when it is turned off", async () => {
    const { mode, call, click } = setUp();
    mode.restore(true);
    const network = async (name: string) =>
      vi.waitFor(async () =>
        expect(await call("app:developer-state")).toMatchObject({ network: name }),
      );
    click("Slow");
    await network("slow");
    expect(tools.sendCommand).toHaveBeenLastCalledWith(
      "Network.emulateNetworkConditions",
      expect.objectContaining({ offline: false, latency: 600 }),
    );
    click("Offline");
    await network("offline");
    expect(tools.attach).toHaveBeenCalledOnce();
    native.created!({}, window);
    await vi.waitFor(() => expect(tools.sendCommand).toHaveBeenCalledTimes(6));
    expect(tools.sendCommand).toHaveBeenLastCalledWith(
      "Network.emulateNetworkConditions",
      expect.objectContaining({ offline: true }),
    );
    click("Show Layout Borders");
    click("Start Performance Recording");
    await vi.waitFor(async () =>
      expect(await call("app:developer-state")).toEqual({
        enabled: true,
        borders: true,
        network: "offline",
        recording: true,
      }),
    );
    click("Turn Off Developer Mode");
    await vi.waitFor(() =>
      expect(native.rm).toHaveBeenCalledWith("/tmp/trace", { force: true }),
    );
    expect(tools.detach).toHaveBeenCalledOnce();
    expect(contents.closeDevTools).toHaveBeenCalledOnce();
    expect(native.save).not.toHaveBeenCalled();
    expect(native.watcher).toBeNull();
    expect(await call("app:developer-state")).toEqual({
      enabled: false,
      borders: false,
      network: "normal",
      recording: false,
    });
  });

  it("saves a recording where the person chooses, and leaves no copy", async () => {
    const { mode, items, click } = setUp();
    mode.restore(true);
    const stop = "Stop and Save Performance Recording…";
    const start = async () => {
      click("Start Performance Recording");
      await vi.waitFor(() =>
        expect(items().some((item) => item.label === stop)).toBe(true),
      );
    };
    await start();
    click(stop);
    await vi.waitFor(() => expect(native.rm).toHaveBeenCalledTimes(1));
    expect(native.copy).toHaveBeenCalledWith("/tmp/trace", "/out.json");
    expect(native.show).toHaveBeenCalledWith("/out.json");
    native.save.mockResolvedValueOnce({ canceled: true });
    await start();
    click(stop);
    await vi.waitFor(() => expect(native.rm).toHaveBeenCalledTimes(2));
    expect(native.copy).toHaveBeenCalledOnce();
    native.stop.mockRejectedValueOnce(new Error("no trace"));
    await start();
    click(stop);
    await vi.waitFor(() =>
      expect(native.message).toHaveBeenCalledWith(
        expect.objectContaining({ detail: "no trace" }),
      ),
    );
  });

  it("records nothing when turned off while a recording starts", async () => {
    const { mode, call, click } = setUp();
    mode.restore(true);
    let started = () => {};
    native.start.mockReturnValue(new Promise<void>((resolve) => (started = resolve)));
    click("Start Performance Recording");
    await call("app:developer-set", false);
    started();
    await vi.waitFor(() => expect(native.stop).toHaveBeenCalledOnce());
    expect(await call("app:developer-state")).toMatchObject({ recording: false });
  });

  it("explains what failed", async () => {
    const { mode, call, click } = setUp();
    mode.restore(true);
    tools.sendCommand.mockRejectedValueOnce(new Error("no network"));
    click("Offline");
    await vi.waitFor(() => expect(native.message).toHaveBeenCalledOnce());
    expect(attached).toBe(false);
    expect(await call("app:developer-state")).toMatchObject({ network: "normal" });
    native.start.mockRejectedValueOnce("busy");
    click("Start Performance Recording");
    await vi.waitFor(() => expect(native.message).toHaveBeenCalledTimes(2));
    host.save.mockRejectedValueOnce(new Error("read only"));
    click("Turn Off Developer Mode");
    await vi.waitFor(() =>
      expect(native.message.mock.calls.map(([options]) => options.detail)).toEqual([
        "no network",
        "busy",
        "read only",
      ]),
    );
  });

  it("carries out the other menu items", async () => {
    const { mode, click } = setUp();
    mode.restore(true);
    click("Show Developer Panel");
    expect(host.openInWindow).toHaveBeenCalledWith("panel");
    click("Force Reload Window");
    click("Clear Cache and Reload");
    await vi.waitFor(() => expect(host.reload).toHaveBeenCalledTimes(2));
    expect(host.reload).toHaveBeenCalledWith(window, true);
    native.focused = null;
    click("Clear Cache and Reload");
    expect(session.clearCache).toHaveBeenCalledOnce();
    click("Show App Data Folder");
    expect(native.openPath).toHaveBeenCalledWith("/userData");
    click("Source Code");
    expect(native.external).toHaveBeenCalledWith("https://example.org/source");
  });
});
