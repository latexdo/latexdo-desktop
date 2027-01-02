// @vitest-environment node
import { EventEmitter } from "node:events";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const spawn = vi.hoisted(() => vi.fn());
vi.mock("node:child_process", () => ({ spawn, default: { spawn } }));

import { startWindowsUpdateHelper } from "./windowsUpdateLauncher.js";

let directory: string;
let helper: string;
beforeEach(async () => {
  directory = await mkdtemp(path.join(os.tmpdir(), "latexdo-launcher-"));
  helper = path.join(directory, "run.ps1");
  spawn.mockReset();
});
afterEach(() => rm(directory, { recursive: true, force: true }));

function child(event: "spawn" | "error", onStart?: () => void) {
  spawn.mockImplementation(() => {
    const process = Object.assign(new EventEmitter(), { unref: vi.fn() });
    setImmediate(() => {
      process.emit(event, new Error("spawn denied"));
      onStart?.();
    });
    return process;
  });
}

describe("starting the Windows update helper", () => {
  it("gives PowerShell a hidden console and never detaches it", async () => {
    child("spawn", () => void writeFile(path.join(directory, "started"), ""));
    await startWindowsUpdateHelper(helper, { cwd: directory, env: { KEEP: "1" } });
    const [command, args, options] = spawn.mock.calls[0];
    expect(command).toMatch(/\\System32\\cmd\.exe$/);
    expect(args.join(" ")).toContain('start "" /b "%LATEXDO_UPDATE_POWERSHELL%"');
    // PowerShell crashes without a console, which is what `detached` gives it.
    expect(options.detached).toBeUndefined();
    expect(options).toMatchObject({
      windowsHide: true,
      windowsVerbatimArguments: true,
    });
    // The path is passed as a variable: a user name may contain & or %.
    expect(args.join(" ")).not.toContain(directory);
    expect(options.env).toMatchObject({ KEEP: "1", LATEXDO_UPDATE_HELPER: helper });
  });

  it("fails and cancels the helper when it never reports that it runs", async () => {
    child("spawn");
    await expect(
      startWindowsUpdateHelper(helper, { cwd: directory, env: {}, startTimeoutMs: 0 }),
    ).rejects.toThrow("nothing was installed");
    expect(await readdir(directory)).toEqual(["cancelled"]);
  });

  it("reports a launch that Windows refuses", async () => {
    child("error");
    await expect(
      startWindowsUpdateHelper(helper, { cwd: directory, env: {} }),
    ).rejects.toThrow("spawn denied");
  });
});
