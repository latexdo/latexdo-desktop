// @vitest-environment node
import { chmod, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { findDocker } from "./linkedResultsReproduce.js";
import { readyDocker } from "./paperExperiment.js";

let folder: string;
const before = process.env.PATH;
const script = async (name: string, body: string) => {
  await writeFile(path.join(folder, name), `#!/bin/sh\n${body}\n`);
  await chmod(path.join(folder, name), 0o755);
};

/** `docker` works once the file "running" is there; `colima` starts it. */
describe.skipIf(process.platform === "win32")("getting Docker ready", () => {
  beforeEach(async () => {
    folder = await realpath(await mkdtemp(path.join(os.tmpdir(), "latexdo-docker-")));
    await script("docker", `[ -f "${folder}/running" ] && cat "${folder}/running"`);
    await script(
      "colima",
      `echo "$@" >> "${folder}/started"; echo linux > "${folder}/running"`,
    );
    process.env.PATH = `${folder}${path.delimiter}${before}`;
  });
  afterEach(async () => {
    process.env.PATH = before;
    await rm(folder, { recursive: true, force: true });
  });

  it("starts nothing when it runs already", async () => {
    await writeFile(path.join(folder, "running"), "linux\n");
    expect(await readyDocker(new AbortController().signal)).toBe(
      path.join(folder, "docker"),
    );
    await expect(readFile(path.join(folder, "started"))).rejects.toThrow("ENOENT");
  });

  it("starts it when it is installed but not running", async () => {
    await expect(findDocker()).rejects.toThrow("Docker is not running");
    expect(await readyDocker(new AbortController().signal)).toBe(
      path.join(folder, "docker"),
    );
    expect(await readFile(path.join(folder, "started"), "utf8")).toBe("start\n");
  });

  it("explains that Windows containers cannot run a paper", async () => {
    await writeFile(path.join(folder, "running"), "windows\n");
    await expect(findDocker()).rejects.toThrow("Switch Docker to Linux containers");
  });

  it("gives up as soon as the person presses Stop", async () => {
    const stop = new AbortController();
    stop.abort();
    await expect(readyDocker(stop.signal)).rejects.toThrow();
  });
});
