// @vitest-environment node
import { spawnSync } from "node:child_process";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

let folder;
beforeEach(async () => {
  folder = await mkdtemp(path.join(os.tmpdir(), "latexdo-release-checks-"));
});
afterEach(() => rm(folder, { recursive: true, force: true }));

const run = (script, args = [], env = {}) => {
  const result = spawnSync(
    process.execPath,
    [path.resolve("scripts", script), ...args],
    {
      encoding: "utf8",
      env: { ...process.env, ...env },
    },
  );
  return { code: result.status, text: result.stdout + result.stderr };
};

describe("checking the built app for eval()", () => {
  it("passes clean files, also in folders below", async () => {
    await mkdir(path.join(folder, "assets"));
    await writeFile(path.join(folder, "index.js"), "const evaluation = 1;");
    await writeFile(path.join(folder, "assets", "a.js"), "medieval(1);");
    expect(run("verify-built-assets.mjs", [folder])).toMatchObject({
      code: 0,
      text: expect.stringContaining("Verified 2 built JavaScript assets"),
    });
  });

  it("stops the release when one file uses eval()", async () => {
    await writeFile(path.join(folder, "bad.js"), "x = eval ('1')");
    const { code, text } = run("verify-built-assets.mjs", [folder]);
    expect(code).not.toBe(0);
    expect(text).toContain("CSP-unsafe eval() remains");
    expect(text).toContain("bad.js");
  });

  it("does not pass an empty build", () => {
    const { code, text } = run("verify-built-assets.mjs", [folder]);
    expect(code).not.toBe(0);
    expect(text).toContain("No JavaScript assets were found");
  });
});

describe.skipIf(process.platform === "win32")("auditing the dependencies", () => {
  /** Puts an `npm` in front of the real one that prints this. */
  const withNpm = async (output) => {
    const npm = path.join(folder, "npm");
    await writeFile(path.join(folder, "report.txt"), output);
    await writeFile(npm, `#!/bin/sh\ncat "${path.join(folder, "report.txt")}"\n`);
    await chmod(npm, 0o755);
    return run("audit-dependencies.mjs", [], {
      PATH: `${folder}${path.delimiter}${process.env.PATH}`,
    });
  };

  it("fails on a serious advisory in something the app ships", async () => {
    const { code, text } = await withNpm(
      JSON.stringify({
        vulnerabilities: {
          leaky: {
            name: "leaky",
            severity: "critical",
            via: [
              {
                source: 1,
                name: "leaky",
                title: "Reads any file",
                severity: "critical",
                url: "https://github.com/advisories/GHSA-aaaa-bbbb-cccc",
              },
            ],
          },
        },
      }),
    );
    expect(code).toBe(1);
    expect(text).toContain("Blocking: leaky: Reads any file");
  });

  it("does not take a broken report for a clean one", async () => {
    const { code, text } = await withNpm("npm ERR! network");
    expect(code).not.toBe(0);
    expect(text).toContain("returned no JSON report");
  });
});
