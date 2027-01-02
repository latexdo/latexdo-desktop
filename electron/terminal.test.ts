// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EventEmitter } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
type TerminalCreateHandler = (
  event: { sender: unknown },
  options?: unknown,
  ...extra: unknown[]
) => Promise<{ id: number; mode: "pty" | "pipe" }>;
type TerminalEventHandler = (
  event: { sender: unknown },
  payload: unknown,
  ...extra: unknown[]
) => void;
const mocks = vi.hoisted(() => ({
  handlers: new Map<string, TerminalCreateHandler>(),
  events: new Map<string, TerminalEventHandler>(),
  pty: vi.fn(),
  spawn: vi.fn(),
}));
vi.mock("./trustedIpc.js", () => ({
  ipcMain: {
    handle: (name: string, fn: TerminalCreateHandler) => mocks.handlers.set(name, fn),
    on: (name: string, fn: TerminalEventHandler) => mocks.events.set(name, fn),
  },
}));
vi.mock("electron", () => ({ app: { getPath: () => os.tmpdir() } }));
vi.mock("node-pty", () => ({ default: { spawn: mocks.pty } }));
vi.mock("node:child_process", () => ({ spawn: mocks.spawn }));
const fsMocks = vi.hoisted(() => ({
  allow: null as null | ((file: string) => boolean),
}));
vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...actual,
    access: async (file: string, mode?: number) => {
      // An explicit shell fixture must not depend on installed host binaries.
      if (fsMocks.allow) {
        if (!fsMocks.allow(file)) throw new Error("ENOENT");
        return;
      }
      return actual.access(file, mode);
    },
  };
});
import { allowPtyHelper, registerTerminalIpc } from "./terminal.js";
let root: string;
let allowed = true;
let sender: EventEmitter & {
  id: number;
  send: ReturnType<typeof vi.fn>;
  isDestroyed: ReturnType<typeof vi.fn>;
};
let terminal: {
  write: ReturnType<typeof vi.fn>;
  resize: ReturnType<typeof vi.fn>;
  kill: ReturnType<typeof vi.fn>;
  onData: ReturnType<typeof vi.fn>;
  onExit: ReturnType<typeof vi.fn>;
};
beforeEach(async () => {
  vi.clearAllMocks();
  root = await mkdtemp(path.join(os.tmpdir(), "latexdo-terminal-"));
  sender = Object.assign(new EventEmitter(), {
    id: 1,
    send: vi.fn(),
    isDestroyed: vi.fn(() => false),
  });
  terminal = {
    write: vi.fn(),
    resize: vi.fn(),
    kill: vi.fn(),
    onData: vi.fn(),
    onExit: vi.fn(),
  };
  mocks.pty.mockReturnValue(terminal);
  registerTerminalIpc({
    getProjectRoot: (id) => {
      if (id !== "project") throw new Error("Unknown project");
      return root;
    },
    allowed: () => allowed,
  });
});
afterEach(async () => {
  fsMocks.allow = null;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  sender.emit("destroyed");
  await rm(root, { recursive: true, force: true });
});
const create = (
  sender: unknown,
  options: unknown = { projectId: "project" },
  ...extra: unknown[]
) => mocks.handlers.get("terminal:create")!({ sender }, options, ...extra);
const send = (name: string, sender: unknown, payload: unknown, ...extra: unknown[]) =>
  mocks.events.get(name)!({ sender }, payload, ...extra);
describe("terminal ownership and lifecycle", () => {
  it("starts a shell in the trusted project with terminal environment", async () => {
    const result = await create(sender);
    expect(result.mode).toBe("pty");
    expect(result.id).toBeGreaterThan(0);
    expect(mocks.pty).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(Array),
      expect.objectContaining({
        cwd: root,
        cols: 80,
        rows: 24,
        env: expect.objectContaining({
          TERM: "xterm-256color",
          TERM_PROGRAM: "LatexDo",
          PWD: root,
        }),
      }),
    );
    send("terminal:write", sender, { id: result.id, data: "ls\n" });
    expect(terminal.write).toHaveBeenCalledWith("ls\n");
    send("terminal:resize", sender, { id: result.id, cols: 120, rows: 40 });
    expect(terminal.resize).toHaveBeenCalledWith(120, 40);
    terminal.onData.mock.calls[0][0]("output");
    expect(sender.send).toHaveBeenCalledWith("terminal:data", {
      id: result.id,
      data: "output",
    });
    terminal.onExit.mock.calls[0][0]({ exitCode: 3 });
    expect(sender.send).toHaveBeenCalledWith("terminal:exit", {
      id: result.id,
      exitCode: 3,
    });
    send("terminal:write", sender, { id: result.id, data: "late" });
    expect(terminal.write).toHaveBeenCalledTimes(1);
  });
  it("blocks cross-renderer writes, resizes and termination", async () => {
    const { id } = await create(sender);
    const attacker = { id: 2 };
    send("terminal:write", attacker, { id, data: "rm -rf /" });
    send("terminal:resize", attacker, { id, cols: 100, rows: 30 });
    send("terminal:dispose", attacker, { id });
    expect(terminal.write).not.toHaveBeenCalled();
    expect(terminal.resize).not.toHaveBeenCalled();
    expect(terminal.kill).not.toHaveBeenCalled();
    send("terminal:dispose", sender, { id });
    expect(terminal.kill).toHaveBeenCalledOnce();
  });
  it.each([
    null,
    {},
    [],
    { projectId: "" },
    { projectId: 42 },
    { projectId: "unknown" },
  ])("rejects an invalid project request %j", async (options) => {
    await expect(create(sender, options)).rejects.toThrow();
    expect(mocks.pty).not.toHaveBeenCalled();
  });
  it("rejects extra create arguments and non-directory project roots", async () => {
    await expect(create(sender, { projectId: "project" }, "extra")).rejects.toThrow(
      "Invalid IPC input",
    );
    const file = path.join(root, "file");
    await writeFile(file, "text");
    registerTerminalIpc({ getProjectRoot: () => file, allowed: () => true });
    await expect(create(sender)).rejects.toThrow("not a directory");
  });
  it("starts nothing while Developer Mode is off", async () => {
    allowed = false;
    try {
      await expect(create(sender)).rejects.toThrow("Turn on Developer Mode");
    } finally {
      allowed = true;
    }
  });
  it("ignores malformed terminal messages and bounds input sizes", async () => {
    const { id } = await create(sender);
    for (const payload of [
      null,
      {},
      { id: 0, data: "bad" },
      { id: 1.5, data: "bad" },
      { id, data: 42 },
      { id, data: "" },
      { id, data: "a".repeat(4 * 1024 * 1024 + 1) },
    ])
      send("terminal:write", sender, payload);
    send("terminal:write", sender, { id, data: "bad" }, "extra");
    for (const [cols, rows] of [
      [0, 24],
      [80, -1],
      [1.5, 24],
      [80, NaN],
    ])
      send("terminal:resize", sender, { id, cols, rows });
    send("terminal:resize", sender, { id, cols: 80, rows: 24 }, "extra");
    send("terminal:dispose", sender, { id }, "extra");
    expect(terminal.write).not.toHaveBeenCalled();
    expect(terminal.resize).not.toHaveBeenCalled();
    expect(terminal.kill).not.toHaveBeenCalled();
    sender.isDestroyed.mockReturnValue(true);
    terminal.onData.mock.calls[0][0]("late");
    expect(sender.send).not.toHaveBeenCalled();
    sender.emit("destroyed");
    expect(terminal.kill).toHaveBeenCalledOnce();
  });
  it("takes a long paste, and the nearest size for a very large or small panel", async () => {
    const { id } = await create(sender);
    const paste = "a".repeat(200_000);
    send("terminal:write", sender, { id, data: paste });
    expect(terminal.write).toHaveBeenCalledWith(paste);
    send("terminal:resize", sender, { id, cols: 420, rows: 130 });
    expect(terminal.resize).toHaveBeenLastCalledWith(420, 130);
    send("terminal:resize", sender, { id, cols: 4, rows: 2 });
    expect(terminal.resize).toHaveBeenLastCalledWith(10, 5);
    // The shell ended, but its exit has not been handled yet.
    terminal.resize.mockImplementation(() => {
      throw new Error("ioctl(2) failed, EBADF");
    });
    expect(() =>
      send("terminal:resize", sender, { id, cols: 90, rows: 30 }),
    ).not.toThrow();
  });
  it("falls back to pipes when PTY startup fails and forwards both output streams", async () => {
    mocks.pty.mockImplementation(() => {
      throw new Error("PTY unavailable");
    });
    const child = Object.assign(new EventEmitter(), {
      stdout: new EventEmitter(),
      stderr: new EventEmitter(),
      stdin: Object.assign(new EventEmitter(), { write: vi.fn() }),
      kill: vi.fn(),
    });
    mocks.spawn.mockReturnValue(child);
    const { id, mode } = await create(sender);
    expect(mode).toBe("pipe");
    child.stdout.emit("data", Buffer.from("out"));
    child.stderr.emit("data", Buffer.from("err"));
    expect(sender.send).toHaveBeenCalledWith("terminal:data", { id, data: "err" });
    send("terminal:write", sender, { id, data: "pwd\n" });
    expect(child.stdin.write).toHaveBeenCalledWith("pwd\n");
    expect(() => child.stdin.emit("error", new Error("write EPIPE"))).not.toThrow();
    send("terminal:resize", sender, { id, cols: 80, rows: 24 });
    expect(terminal.resize).not.toHaveBeenCalled();
    child.emit("exit", null);
    expect(sender.send).toHaveBeenCalledWith("terminal:exit", { id, exitCode: 0 });
  });
  it("reports fallback process errors and tolerates already-terminated shells", async () => {
    mocks.pty.mockImplementation(() => {
      throw new Error("no PTY");
    });
    const child = Object.assign(new EventEmitter(), {
      stdout: new EventEmitter(),
      stderr: new EventEmitter(),
      stdin: Object.assign(new EventEmitter(), { write: vi.fn() }),
      kill: vi.fn(() => {
        throw new Error("already dead");
      }),
    });
    mocks.spawn.mockReturnValue(child);
    const { id } = await create(sender);
    child.emit("error", new Error("spawn failed"));
    expect(sender.send).toHaveBeenCalledWith("terminal:exit", { id, exitCode: 1 });
    const second = await create(sender);
    expect(() => send("terminal:dispose", sender, { id: second.id })).not.toThrow();
  });
});

describe("terminal shell selection", () => {
  function failPty() {
    mocks.pty.mockImplementation(() => {
      throw new Error("no PTY");
    });
    const child = Object.assign(new EventEmitter(), {
      stdout: new EventEmitter(),
      stderr: new EventEmitter(),
      stdin: Object.assign(new EventEmitter(), { write: vi.fn() }),
      kill: vi.fn(),
    });
    mocks.spawn.mockReturnValue(child);
    return child;
  }

  it("uses PowerShell without login arguments on Windows", async () => {
    vi.spyOn(os, "platform").mockReturnValue("win32");
    const release = vi.spyOn(os, "release").mockReturnValue("10.0.22631");
    await expect(create(sender)).resolves.toMatchObject({
      shell: "PowerShell",
      windowsBuild: 22631,
    });
    release.mockReturnValue("unknown");
    expect((await create(sender)) as object).toMatchObject({ windowsBuild: undefined });
    const [shell, args, options] = mocks.pty.mock.calls[0];
    expect(shell).toBe("powershell.exe");
    expect(args).toEqual(["-NoLogo"]);
    expect(options.env.TERM_PROGRAM).toBe("LatexDo");

    failPty();
    const { mode } = await create(sender);
    expect(mode).toBe("pipe");
    expect(mocks.spawn).toHaveBeenCalledWith(
      "powershell.exe",
      ["-NoLogo"],
      expect.objectContaining({ cwd: root, stdio: "pipe" }),
    );
  });

  it("selects the configured shell independently of host installations", async () => {
    vi.spyOn(os, "platform").mockReturnValue("linux");
    const shell = path.join(root, "fixture-shell");
    vi.stubEnv("SHELL", shell);
    fsMocks.allow = (file) => file === shell;

    await expect(create(sender)).resolves.toMatchObject({
      shell: "fixture-shell",
      windowsBuild: undefined,
    });
    expect(mocks.pty).toHaveBeenLastCalledWith(
      shell,
      ["-l"],
      expect.objectContaining({ env: expect.objectContaining({ SHELL: shell }) }),
    );

    failPty();
    await create(sender);
    expect(mocks.spawn).toHaveBeenLastCalledWith(shell, [], expect.anything());
  });

  it("falls back to plain sh when no shell is reachable", async () => {
    vi.spyOn(os, "platform").mockReturnValue("linux");
    vi.stubEnv("SHELL", undefined);
    vi.stubEnv("PS1", undefined);
    vi.stubEnv("PATH", undefined);
    fsMocks.allow = (file) => !file.startsWith("/bin/");
    await create(sender);
    const [shell, args, options] = mocks.pty.mock.calls[0];
    expect(shell).toBe("sh");
    expect(args).toEqual(["-l"]);
    expect(options.env.SHELL).toBe("sh");
    expect(options.env.PS1).toContain("\\w");
    expect(options.env.PATH).toContain("/usr/bin");

    failPty();
    await create(sender);
    expect(mocks.spawn).toHaveBeenLastCalledWith("sh", [], expect.anything());
  });

  it("starts bash without profiles and other shells plainly in pipe mode", async () => {
    vi.spyOn(os, "platform").mockReturnValue("darwin");
    vi.stubEnv("SHELL", "/missing/zsh");
    vi.stubEnv("PS1", undefined);
    failPty();
    fsMocks.allow = (file) => file === "/bin/bash" || !file.startsWith("/");
    await expect(create(sender)).resolves.toMatchObject({ shell: "bash" });
    expect(mocks.spawn).toHaveBeenLastCalledWith(
      "/bin/bash",
      ["--noprofile", "--norc", "-i"],
      expect.anything(),
    );
    // Colours outside \\[ \\] make bash wrap long commands in the wrong place.
    const prompt: string = mocks.spawn.mock.calls.at(-1)![2].env.PS1;
    expect(prompt).toContain("\\w");
    expect(prompt.replace(/\\\[.*?\\\]/g, "")).not.toContain("\u001b");

    fsMocks.allow = (file) => file === "/bin/zsh";
    await create(sender);
    const [shell, args, options] = mocks.spawn.mock.calls.at(-1)!;
    expect(shell).toBe("/bin/zsh");
    expect(args).toEqual([]);
    expect(options.env.PS1).toContain("%F{75}LatexDo");

    fsMocks.allow = (file) => file === "/bin/sh";
    await create(sender);
    expect(mocks.spawn).toHaveBeenLastCalledWith("/bin/sh", [], expect.anything());
  });

  it("ignores events for disposed terminals and destroyed renderers", async () => {
    const { id } = await create(sender);
    const onData = terminal.onData.mock.calls[0][0];
    const onExit = terminal.onExit.mock.calls[0][0];
    sender.isDestroyed.mockReturnValue(true);
    onExit(undefined);
    expect(sender.send).not.toHaveBeenCalled();
    sender.isDestroyed.mockReturnValue(false);
    onData("late");
    onExit({ exitCode: 2 });
    expect(sender.send).not.toHaveBeenCalled();
    sender.emit("destroyed");
    expect(terminal.kill).not.toHaveBeenCalled();
    send("terminal:resize", sender, { id, cols: 80, rows: 24 });
    expect(terminal.resize).not.toHaveBeenCalled();
  });

  it("fills missing colour and home variables and keeps user overrides", async () => {
    for (const key of ["COLORTERM", "HOME", "ZDOTDIR", "HISTFILE", "LS_COLORS"])
      vi.stubEnv(key, undefined);
    vi.stubEnv("CLICOLOR", "0");
    vi.stubEnv("FORCE_COLOR", "3");
    vi.stubEnv("PS1", "$ ");
    await create(sender);
    const env = mocks.pty.mock.calls[0][2].env;
    expect(env).toMatchObject({
      COLORTERM: "truecolor",
      HOME: os.tmpdir(),
      ZDOTDIR: os.tmpdir(),
      CLICOLOR: "0",
      FORCE_COLOR: "3",
      PS1: "$ ",
    });
    expect(env.LS_COLORS).toContain("di=1;34");
    // The shell keeps its own history file, so earlier commands are there.
    expect(env.HISTFILE).toBeUndefined();
  });

  it("reports exit code 0 when the PTY gives no exit details", async () => {
    const { id } = await create(sender);
    terminal.onExit.mock.calls[0][0](undefined);
    expect(sender.send).toHaveBeenCalledWith("terminal:exit", { id, exitCode: 0 });
  });
});

it.skipIf(process.platform === "win32")(
  "makes node-pty's helper executable, also beside the app archive",
  async () => {
    const { chmod, mkdir, mkdtemp, rm, stat, writeFile } =
      await import("node:fs/promises");
    fsMocks.allow = null as never;
    const base = await mkdtemp(path.join(os.tmpdir(), "latexdo-pty-"));
    const folder = path.join(
      base,
      "app.asar.unpacked/node-pty/prebuilds",
      `darwin-${process.arch}`,
    );
    await mkdir(folder, { recursive: true });
    const helper = path.join(folder, "spawn-helper");
    await writeFile(helper, "");
    await chmod(helper, 0o644);
    await allowPtyHelper(path.join(base, "app.asar/node-pty"));
    expect((await stat(helper)).mode & 0o111).toBe(0o111);
    await expect(allowPtyHelper(path.join(base, "none"))).resolves.toBeUndefined();
    await rm(base, { recursive: true });
  },
);

it("lets LatexDo start, with a simpler terminal, where node-pty cannot load", async () => {
  // As on a Linux older than the system the installer was built on.
  vi.resetModules();
  vi.doMock("node-pty", () => {
    throw new Error("version `GLIBC_2.43' not found");
  });
  try {
    const fresh = await import("./terminal.js");
    fresh.registerTerminalIpc({ getProjectRoot: () => root, allowed: () => true });
    mocks.spawn.mockReturnValue(
      Object.assign(new EventEmitter(), {
        stdout: new EventEmitter(),
        stderr: new EventEmitter(),
        stdin: Object.assign(new EventEmitter(), { write: vi.fn() }),
        kill: vi.fn(),
      }),
    );
    expect((await create(sender)).mode).toBe("pipe");
  } finally {
    vi.doUnmock("node-pty");
    vi.resetModules();
  }
});
