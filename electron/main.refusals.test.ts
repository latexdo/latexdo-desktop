// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any */
// Pressing Cancel, and update feeds that must not be believed.
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { bootMain, H, type MainBoot, teardownMain } from "./__tests__/mainHarness.js";

vi.mock("electron", async () =>
  (await import("./__tests__/mainHarness.js")).electronModule(),
);
vi.mock("./terminal.js", async () =>
  (await import("./__tests__/mainMocks.js")).terminalMock(),
);
vi.mock("./peerCollabIpc.js", async () =>
  (await import("./__tests__/mainMocks.js")).peerCollabMock(),
);
vi.mock("./buildInfo.js", async () =>
  (await import("./__tests__/mainMocks.js")).buildInfoMock(),
);
vi.mock("./ai/aiIpc.js", async () =>
  (await import("./__tests__/mainMocks.js")).aiIpcMock(),
);
vi.mock("./voiceStt.js", async () =>
  (await import("./__tests__/mainMocks.js")).voiceMock(),
);
vi.mock("./compiler.js", async (importOriginal) =>
  (await import("./__tests__/mainMocks.js")).compilerMock(await importOriginal()),
);
vi.mock("./docxImport.js", async () =>
  (await import("./__tests__/mainMocks.js")).docxMock(),
);
vi.mock("./pdfImport/index.js", async () =>
  (await import("./__tests__/mainMocks.js")).pdfImportMock(),
);
vi.mock("./synctex.js", async () =>
  (await import("./__tests__/mainMocks.js")).synctexMock(),
);
vi.mock("./orcid.js", async (importOriginal) =>
  (await import("./__tests__/mainMocks.js")).orcidMock(await importOriginal()),
);
vi.mock("node:child_process", async (importOriginal) =>
  (await import("./__tests__/mainWrappers.js")).wrapChildProcess(
    await importOriginal(),
  ),
);
vi.mock("node:fs", async (importOriginal) =>
  (await import("./__tests__/mainWrappers.js")).wrapFs(await importOriginal()),
);
vi.mock("node:fs/promises", async (importOriginal) =>
  (await import("./__tests__/mainWrappers.js")).wrapFsPromises(await importOriginal()),
);
vi.mock("./git.js", async (importOriginal) =>
  (await import("./__tests__/mainWrappers.js")).wrapGit(await importOriginal()),
);
vi.mock("./diagnostics.js", async (importOriginal) =>
  (await import("./__tests__/mainWrappers.js")).wrapDiagnostics(await importOriginal()),
);
vi.mock("./updatePending.js", async (importOriginal) =>
  (await import("./__tests__/mainWrappers.js")).overridable(
    await importOriginal<typeof import("./updatePending.js")>(),
    "pending",
    ["resolvePendingUpdate", "pendingUpdateAttemptLimitReached"],
  ),
);
vi.mock("./updateExperience.js", async (importOriginal) =>
  (await import("./__tests__/mainWrappers.js")).overridable(
    await importOriginal<typeof import("./updateExperience.js")>(),
    "experience",
    ["recordConfirmedUpdate", "recordLaunchedVersion"],
  ),
);
vi.mock("./releaseNotes.js", async (importOriginal) =>
  (await import("./__tests__/mainWrappers.js")).overridable(
    await importOriginal<typeof import("./releaseNotes.js")>(),
    "releaseNotes",
    ["resolveReleaseNotes", "resolveReleaseNotesRange"],
  ),
);

let boot: MainBoot;
afterAll(() => teardownMain());

describe("pressing Cancel", () => {
  let folder: string;
  let id: string;
  beforeEach(async () => {
    boot = await bootMain();
    folder = path.join(boot.root, "thesis");
    await mkdir(folder);
    await writeFile(path.join(folder, "main.tex"), "One");
    H.open.mockResolvedValueOnce({ canceled: false, filePaths: [folder] });
    id = (await boot.call("project:open")).id;
    H.open.mockClear();
    H.open.mockResolvedValue({ canceled: true, filePaths: [] });
    H.save.mockResolvedValue({ canceled: true, filePath: "" });
    H.message.mockImplementation(async (...args: any[]) => ({
      response: args.at(-1).cancelId ?? 1,
    }));
  });
  const files = async () => (await readdir(boot.root, { recursive: true })).sort();

  it.each([
    ["project:open", () => [], null],
    [
      "provider:import-overleaf-project",
      () => ["https://git.overleaf.com/5f0c1e2d3a4b5c6d7e8f9a0b"],
      null,
    ],
    ["research-space:create", () => [], null],
    ["research-space:save-as", () => [id], null],
    ["research-space:add-folder", () => [id], null],
    ["file:choose-import-external", () => [id, ""], []],
    ["pdf-diff:pick-file", () => [], null],
    ["results:inspect-pdf", () => [null, null], null],
  ] as [string, () => unknown[], unknown][])(
    "in %s changes nothing",
    async (channel, args, answer) => {
      const before = await files();
      const windows = H.createdWindows.length;
      expect(await boot.call(channel, ...args())).toEqual(answer);
      expect(H.open.mock.calls.length + H.save.mock.calls.length).toBe(1);
      expect(await files()).toEqual(before);
      expect(H.createdWindows).toHaveLength(windows);
    },
  );

  it("asks the same without a window", async () => {
    H.fromWebContents = () => null;
    expect(await boot.call("pdf-diff:pick-file")).toBeNull();
    // Only the choices, no window to attach the dialog to.
    expect(H.open.mock.lastCall).toHaveLength(1);
  });

  it("saves no space when the folders are chosen but the file is not", async () => {
    H.open.mockResolvedValueOnce({ canceled: false, filePaths: [folder] });
    const before = await files();
    expect(await boot.call("research-space:create")).toBeNull();
    expect(H.save).toHaveBeenCalledTimes(1);
    expect(await files()).toEqual(before);
  });

  it("refuses a project that is not open", async () => {
    for (const channel of ["research-space:save-as", "research-space:add-folder"])
      await expect(boot.call(channel, "nothing-open")).rejects.toThrow();
    expect(H.open).not.toHaveBeenCalled();
    expect(H.save).not.toHaveBeenCalled();
  });

  it("does not open a file as a project", async () => {
    H.open.mockResolvedValueOnce({
      canceled: false,
      filePaths: [path.join(folder, "main.tex")],
    });
    await expect(boot.call("project:open")).rejects.toThrow(
      "Open a folder or a LatexDo Research Space file.",
    );
  });
});

describe("the update feed", () => {
  const keys = generateKeyPairSync("ed25519");
  const pem = keys.publicKey.export({ type: "spki", format: "pem" });
  const keyId = createHash("sha256")
    .update(keys.publicKey.export({ type: "spki", format: "der" }))
    .digest("hex")
    .slice(0, 16);
  const canonical = (value: any): string => {
    if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
    if (value && typeof value === "object")
      return `{${Object.keys(value)
        .sort()
        .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`)
        .join(",")}}`;
    return JSON.stringify(value);
  };
  const ago = (minutes: number) =>
    new Date(Date.now() - minutes * 60_000).toISOString();
  const feed = (changes: Record<string, unknown> = {}, signature = {}) => {
    const payload = {
      schemaVersion: 2,
      product: "LatexDo",
      channel: "stable",
      version: "0.4.0",
      release: "v0.4.0",
      commit: "a".repeat(40),
      publishedAt: ago(60),
      expiresAt: ago(-600),
      files: [],
      releaseUrl: "https://latexdo.org/downloads/v0.4.0/",
      ...changes,
    };
    return {
      ...payload,
      signature: {
        algorithm: "ed25519",
        keyId,
        value: sign(null, Buffer.from(canonical(payload)), keys.privateKey).toString(
          "base64",
        ),
        ...signature,
      },
    };
  };
  let answer: () => Response | Promise<Response>;
  const check = async (payload?: unknown) => {
    if (payload) answer = () => new Response(JSON.stringify(payload));
    return boot.call("app:check-updates");
  };
  const state = () => path.join(boot.profile, "update-feed-state.json");
  const stateFile = async () => {
    const name = (await readdir(boot.profile)).find(
      (file) => /update.*feed.*json$/i.test(file) && !file.includes("bak"),
    );
    return name ? path.join(boot.profile, name) : state();
  };

  beforeEach(async () => {
    boot = await bootMain({ packaged: true });
    const resources = Object.getOwnPropertyDescriptor(process, "resourcesPath");
    Object.defineProperty(process, "resourcesPath", {
      configurable: true,
      writable: true,
      value: boot.root,
    });
    await writeFile(path.join(boot.root, "update-public-key.pem"), pem);
    vi.stubGlobal("fetch", async (url: string) =>
      String(url).includes("/updates/")
        ? answer()
        : new Response("unavailable", { status: 503 }),
    );
    return () => {
      vi.unstubAllGlobals();
      if (resources) Object.defineProperty(process, "resourcesPath", resources);
      else Reflect.deleteProperty(process, "resourcesPath");
    };
  });

  it.each([
    ["for another app", { product: "Other" }, /feed/i],
    ["signed by a key it does not know", {}, /unknown key/, { keyId: "0".repeat(16) }],
    ["signed another way", {}, /no valid signature/, { algorithm: "rsa" }],
  ] as [string, Record<string, unknown>, RegExp, object?][])(
    "is not believed when it is %s",
    async (_, changes, reason, signature = {}) => {
      const result = await check(feed(changes, signature));
      expect(result.updateAvailable).toBe(false);
      expect(result.error).toMatch(reason);
    },
  );

  it("is not believed when the embedded key is of another kind", async () => {
    const other = generateKeyPairSync("rsa", { modulusLength: 2048 }).publicKey;
    await writeFile(
      path.join(boot.root, "update-public-key.pem"),
      other.export({ type: "spki", format: "pem" }),
    );
    expect((await check(feed())).error).toContain("not Ed25519");
  });

  it("is not read when it is far too large", async () => {
    answer = () => new Response("x".repeat(2 * 1024 * 1024));
    expect((await check()).error).toContain("too large");
  });

  describe("after a newer one was seen", () => {
    beforeEach(async () => {
      expect(await check(feed())).toMatchObject({ latestVersion: "0.4.0" });
    });

    it.each([
      [
        "goes back in time",
        { publishedAt: ago(500) },
        /older than the previously trusted feed/,
      ],
      [
        "swaps the build of a published version",
        { commit: "b".repeat(40), publishedAt: ago(5) },
        /changed the commit for an already trusted/,
      ],
      [
        "has a higher version from an earlier day",
        { version: "0.5.0", release: "v0.5.0", publishedAt: ago(500) },
        /timeline moved backwards/,
      ],
      [
        "offers an older version again",
        { version: "0.3.5", release: "v0.3.5", publishedAt: ago(5) },
        /older than previously trusted version 0\.4\.0/,
      ],
    ])("is refused when it %s", async (_, changes, reason) => {
      const result = await check(feed(changes));
      expect(result.updateAvailable).toBe(false);
      expect(result.error).toMatch(reason);
      expect(await readFile(await stateFile(), "utf8")).toContain("0.4.0");
    });

    it("is refused while the memory of the last one is damaged", async () => {
      await writeFile(await stateFile(), JSON.stringify({ highestVersion: "0" }));
      expect((await check(feed())).error).toContain("rollback state is invalid");
    });
  });
});
