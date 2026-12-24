// @vitest-environment node
// Every reason the renewal must refuse to sign, and that it then changes nothing.
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const repo = process.cwd();
const argv = process.argv;
const day = 86_400_000;
let root, keys, feed, manifest, sums;

const canonical = (value) =>
  Array.isArray(value)
    ? `[${value.map(canonical).join(",")}]`
    : value && typeof value === "object"
      ? `{${Object.keys(value)
          .sort()
          .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`)
          .join(",")}}`
      : JSON.stringify(value);
const pem = (key, type) => key.export({ format: "pem", type });
const secret = (key) => Buffer.from(pem(key, "pkcs8")).toString("base64");
const file = (name) => path.join(root, name);

/** Signs the feed as it is now, writes everything and runs the real script. */
async function renew({ resign = true, feedText, publicPem } = {}) {
  if (resign) {
    delete feed.signature;
    feed.signature = {
      algorithm: "ed25519",
      keyId: createHash("sha256")
        .update(keys.publicKey.export({ type: "spki", format: "der" }))
        .digest("hex")
        .slice(0, 16),
      value: sign(null, Buffer.from(canonical(feed)), keys.privateKey).toString(
        "base64",
      ),
    };
  }
  const release = path.join(root, "downloads/v2.0.0");
  await mkdir(release, { recursive: true });
  await writeFile(file("latest.json"), feedText ?? JSON.stringify(feed));
  await writeFile(path.join(release, "manifest.json"), JSON.stringify(manifest));
  await writeFile(path.join(release, "SHA256SUMS.txt"), sums);
  await writeFile(file("key.pem"), publicPem ?? pem(keys.publicKey, "spki"));
  vi.resetModules();
  const script = path.join(repo, "scripts/renew-update-feed.mjs");
  process.argv = [
    process.execPath,
    script,
    file("latest.json"),
    file("downloads"),
    file("key.pem"),
  ];
  await import(/* @vite-ignore */ script);
  return JSON.parse(await readFile(file("latest.json"), "utf8"));
}

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "latexdo-renew-"));
  keys = generateKeyPairSync("ed25519");
  vi.stubEnv("LATEXDO_UPDATE_SIGNING_KEY", secret(keys.privateKey));
  vi.stubEnv("LATEXDO_UPDATE_PUBLISHED_AT", undefined);
  const page = "https://latexdo.org/downloads/v2.0.0/";
  const files = [
    {
      id: "linux-x64",
      platform: "linux",
      arch: "x64",
      filename: "LatexDo-linux-x64.AppImage",
      size: 10,
      sha256: "c".repeat(64),
      url: `${page}LatexDo-linux-x64.AppImage`,
    },
  ];
  const identity = {
    product: "LatexDo",
    version: "2.0.0",
    commit: "a".repeat(40),
    repository: "latexdo/latexdo-desktop",
    downloadsPage: page,
    files,
  };
  manifest = structuredClone({ schemaVersion: 1, ...identity });
  feed = structuredClone({
    ...identity,
    schemaVersion: 2,
    channel: "stable",
    release: "v2.0.0",
    releaseUrl: page,
    manifestUrl: `${page}manifest.json`,
    critical: false,
    notes: null,
    rollout: 100,
    publishedAt: new Date(Date.now() - 40 * day).toISOString(),
    expiresAt: new Date(Date.now() - 10 * day).toISOString(),
  });
  sums = `${"c".repeat(64)}  LatexDo-linux-x64.AppImage\n`;
});
afterEach(async () => {
  process.argv = argv;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await rm(root, { recursive: true, force: true });
});

it("renews a feed that has already expired, for thirty more days", async () => {
  const old = structuredClone(feed);
  const renewed = await renew();
  expect(Date.parse(renewed.expiresAt)).toBeGreaterThan(Date.now() + 29 * day);
  expect(renewed).toMatchObject({
    ...old,
    publishedAt: expect.any(String),
    expiresAt: expect.any(String),
  });
  expect((await readdir(root)).filter((name) => name.endsWith(".tmp"))).toEqual([]);
});

it.each([
  [
    "a signature by another key",
    () => (keys = { ...generateKeyPairSync("ed25519"), other: true }),
    /unknown key|does not match/,
  ],
  [
    "no signing key",
    () => vi.stubEnv("LATEXDO_UPDATE_SIGNING_KEY", " "),
    "is required",
  ],
  [
    "another signing key",
    () =>
      vi.stubEnv(
        "LATEXDO_UPDATE_SIGNING_KEY",
        secret(generateKeyPairSync("ed25519").privateKey),
      ),
    "does not match",
  ],
  [
    "a signing key of another kind",
    () =>
      vi.stubEnv(
        "LATEXDO_UPDATE_SIGNING_KEY",
        secret(generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey),
      ),
    "must contain an Ed25519",
  ],
  [
    "a time far from now",
    () => vi.stubEnv("LATEXDO_UPDATE_PUBLISHED_AT", "2020-01-01T00:00:00Z"),
    "within ten minutes",
  ],
  [
    "a time that is none",
    () => vi.stubEnv("LATEXDO_UPDATE_PUBLISHED_AT", "soon"),
    "within ten minutes",
  ],
  ["an end before the start", () => (feed.expiresAt = feed.publishedAt), "freshness"],
  [
    "a start in the future",
    () => {
      feed.publishedAt = new Date(Date.now() + day).toISOString();
      feed.expiresAt = new Date(Date.now() + 2 * day).toISOString();
    },
    "freshness",
  ],
  ["another product", () => (feed.product = "Other"), "metadata is invalid"],
  [
    "a release of another version",
    () => (feed.release = "v1.0.0"),
    "metadata is invalid",
  ],
  ["a release that is no text", () => (feed.release = 2), "metadata is invalid"],
  [
    "a page that is no address",
    () => (feed.downloadsPage = "downloads"),
    "not a valid URL",
  ],
  [
    "a page without https",
    () => (feed.downloadsPage = "http://latexdo.org/downloads/v2.0.0/"),
    "plain HTTPS",
  ],
  [
    "a page with a password",
    () => (feed.downloadsPage = "https://a:b@latexdo.org/downloads/v2.0.0/"),
    "plain HTTPS",
  ],
  [
    "a page on another site",
    () => (feed.downloadsPage = "https://example.org/downloads/v2.0.0/"),
    "versioned release",
  ],
  [
    "a page of another release",
    () => (feed.releaseUrl = "https://latexdo.org/"),
    "release URLs",
  ],
  [
    "a manifest of another commit",
    () => (manifest.commit = "b".repeat(40)),
    "identity",
  ],
  ["a manifest without files", () => delete manifest.files, "files are missing"],
  [
    "other files than the manifest's",
    () => (feed.files[0].size = 11),
    "do not match the immutable",
  ],
  [
    "a file with a path in its name",
    () => {
      for (const { files } of [feed, manifest]) files[0].filename = "../evil";
    },
    "invalid file metadata",
  ],
  [
    "a file on another server",
    () => {
      for (const { files } of [feed, manifest])
        files[0].url = "https://example.org/a.AppImage";
    },
    "immutable asset",
  ],
  [
    "a checksum that differs",
    () => (sums = sums.replace("c", "d")),
    "does not contain",
  ],
  [
    "a checksum too many",
    () => (sums += `${"e".repeat(64)}  extra.bin\n`),
    "unexpected asset set",
  ],
])("refuses %s and leaves the feed alone", async (_name, spoil, message) => {
  await spoil();
  let publicPem;
  if (keys.other) publicPem = pem(generateKeyPairSync("ed25519").publicKey, "spki");
  await expect(renew({ publicPem })).rejects.toThrow(message);
  expect(await readFile(file("latest.json"), "utf8")).toBe(JSON.stringify(feed));
});

it("refuses a feed that is damaged or not signed", async () => {
  await expect(renew({ resign: false })).rejects.toThrow("signature metadata");
  await expect(renew({ feedText: "{" })).rejects.toThrow("not valid JSON");
  const { publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  await expect(renew({ publicPem: pem(publicKey, "spki") })).rejects.toThrow(
    "not Ed25519",
  );
});

it("refuses a feed that was changed after it was signed", async () => {
  await renew();
  feed.version = "2.0.0";
  feed.critical = true;
  await expect(renew({ resign: false })).rejects.toThrow("signature is invalid");
});
