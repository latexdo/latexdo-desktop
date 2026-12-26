// Lets a released LatexDo for Linux update itself to the build under test, exactly as
// its Update button does: check, download, replace, restart, confirm. People update
// with the code they have, so only the released app can show that this works.
//
//   node scripts/test-linux-self-update.mjs <released .AppImage> <new .AppImage>
//
// Run only on a disposable CI machine, inside xvfb-run, after pointing latexdo.org at
// 127.0.0.1 in /etc/hosts and allowing this user to listen on port 443 (see ci.yml).
// Feeds come from the production scripts/build-downloads-page.mjs. The released app
// runs from its extracted files, in which only update-public-key.pem is replaced, so
// the feed can be signed without the production key. The file it updates is the
// untouched released AppImage.
import { execFile, spawn } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { createReadStream } from "node:fs";
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import { extractFile, uncache } from "@electron/asar";

if (process.platform !== "linux" || process.env.CI !== "true") {
  throw new Error("This test requires a disposable Linux CI runner.");
}
const run = promisify(execFile);
const repository = process.cwd();
const [released, candidate] = process.argv.slice(2).map((file) => path.resolve(file));
if (!released || !candidate) {
  throw new Error("Usage: test-linux-self-update.mjs <released> <new>");
}

const appImageName = "LatexDo-linux-x64.AppImage";
const inspectorPort = 9231;
// Several copies of a large AppImage: /tmp can be a small disk in memory.
const root = await mkdtemp(
  path.join(process.env.RUNNER_TEMP ?? os.tmpdir(), "latexdo-self-update-"),
);
// Accents and spaces, as in people's real folders.
const home = path.join(root, "Zoé B");
const requests = [];
const receipt = {};

function note(message) {
  console.log(`[${new Date().toISOString()}] ${message}`);
}

async function until(check, label, timeout) {
  const end = Date.now() + timeout;
  let lastError;
  while (Date.now() < end) {
    try {
      if (await check()) return;
    } catch (error) {
      lastError = error;
    }
    await delay(500);
  }
  throw new Error(`Timed out: ${label}${lastError ? ` (last: ${lastError})` : ""}`);
}

async function extract(appImage, ...only) {
  const into = await mkdtemp(path.join(root, "extracted-"));
  await run(appImage, ["--appimage-extract", ...only], {
    cwd: into,
    maxBuffer: 64 * 1024 * 1024,
  });
  return path.join(into, "squashfs-root");
}

function describeBuild(archive) {
  uncache(archive);
  const read = (file) => JSON.parse(extractFile(archive, file).toString());
  return {
    version: read("package.json").version,
    commit: read("dist-electron/build-info.json").commit,
  };
}

/** Evaluates a function in the app's main process through its inspector. */
async function evaluateInApp(expression, timeout = 30_000) {
  const targets = await (
    await fetch(`http://127.0.0.1:${inspectorPort}/json/list`, {
      signal: AbortSignal.timeout(5_000),
    })
  ).json();
  const socket = new WebSocket(targets[0].webSocketDebuggerUrl);
  try {
    const value = await new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`No answer: ${expression.slice(0, 80)}`)),
        timeout,
      );
      socket.addEventListener("error", (event) => {
        clearTimeout(timer);
        reject(new Error(`Inspector: ${event.message ?? event.type}`));
      });
      socket.addEventListener("message", (event) => {
        const message = JSON.parse(event.data);
        if (message.id !== 1) return;
        clearTimeout(timer);
        const problem = message.error ?? message.result?.exceptionDetails;
        if (problem) reject(new Error(JSON.stringify(problem)));
        else resolve(message.result.result.value);
      });
      socket.addEventListener("open", () =>
        socket.send(
          JSON.stringify({
            id: 1,
            method: "Runtime.evaluate",
            params: {
              expression: `(async () => {
                const electron = process.getBuiltinModule("module").createRequire(process.execPath)("electron");
                return JSON.stringify(await (${expression})(electron));
              })()`,
              awaitPromise: true,
              returnByValue: true,
            },
          }),
        ),
      );
    });
    return JSON.parse(value);
  } finally {
    socket.close();
  }
}

/** A certificate for latexdo.org that may also sign, so that it can be trusted alone. */
async function makeCertificate() {
  const config = path.join(root, "certificate.cnf");
  const key = path.join(root, "certificate.key");
  const cert = path.join(root, "certificate.pem");
  await writeFile(
    config,
    `[req]
distinguished_name = name
x509_extensions = extensions
prompt = no
[name]
CN = latexdo.org
[extensions]
subjectAltName = DNS:latexdo.org,DNS:www.latexdo.org
basicConstraints = critical,CA:TRUE
keyUsage = critical,digitalSignature,keyEncipherment,keyCertSign
`,
  );
  await run("openssl", [
    ...["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2"],
    ...["-config", config, "-keyout", key, "-out", cert],
  ]);
  return {
    certPath: cert,
    key: await readFile(key),
    cert: await readFile(cert, "utf8"),
  };
}

/** latexdo.org's feeds for the new build, made by the production builder. */
async function buildSite(build, keys) {
  const site = path.join(root, "site");
  const builder = path.join(root, "builder");
  const artifacts = path.join(builder, "artifacts");
  await mkdir(path.join(builder, "build"), { recursive: true });
  await mkdir(artifacts);
  await copyFile(
    path.join(repository, "package.json"),
    path.join(builder, "package.json"),
  );
  await writeFile(path.join(builder, "build/update-public-key.pem"), keys.publicPem);
  await symlink(candidate, path.join(artifacts, appImageName));
  // The builder lists every platform; only the Linux file is ever downloaded here.
  for (const other of [
    "LatexDo-macos-arm64.dmg",
    "LatexDo-macos-x64.dmg",
    "LatexDo-windows-x64.exe",
  ]) {
    await writeFile(path.join(artifacts, other), `placeholder for ${other}\n`);
  }
  const slug = `v${build.version}-build.${process.env.GITHUB_RUN_NUMBER ?? "1"}.${process.env.GITHUB_RUN_ATTEMPT ?? "1"}.${build.commit.slice(0, 12)}`;
  await run(
    process.execPath,
    [
      path.join(repository, "scripts/build-downloads-page.mjs"),
      artifacts,
      path.join(site, "downloads"),
    ],
    {
      cwd: builder,
      env: {
        ...process.env,
        LATEXDO_DOWNLOAD_BASE_URL: "https://latexdo.org",
        LATEXDO_RELEASE_VERSION: build.version,
        LATEXDO_RELEASE_SLUG: slug,
        LATEXDO_RELEASE_COMMIT: build.commit,
        LATEXDO_RELEASE_ASSET_BASE_URL: `https://latexdo.org/downloads/${slug}`,
        LATEXDO_RELEASE_DATE: new Date(Date.now() - 60_000).toISOString(),
        LATEXDO_UPDATE_FEED_ENABLED: "true",
        LATEXDO_UPDATE_SIGNING_KEY: keys.privateBase64,
      },
    },
  );
  return { site, installerRoute: `/downloads/${slug}/${appImageName}` };
}

async function startServer({ site, installerRoute }, { key, cert }) {
  const server = https.createServer({ key, cert }, async (request, response) => {
    const { pathname } = new URL(request.url, "https://latexdo.org");
    const file =
      pathname === installerRoute
        ? candidate
        : path.join(site, path.posix.normalize(pathname));
    const info = await stat(file).catch(() => null);
    const status = info?.isFile() ? 200 : 404;
    requests.push(`${request.method} ${request.url} ${status}`);
    if (status === 404) {
      response.writeHead(404).end("not found");
      return;
    }
    response.writeHead(200, {
      "Content-Length": info.size,
      "Content-Type": file.endsWith(".json")
        ? "application/json"
        : "application/octet-stream",
    });
    createReadStream(file).pipe(response);
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(443, "127.0.0.1", resolve);
  });
  return server;
}

/** Makes the app trust the test certificate and reports whether it reaches the server. */
const trustLocalServer = (certificate) => `async () => {
  const tls = process.getBuiltinModule("tls");
  tls.setDefaultCACertificates([
    ...tls.getCACertificates("default"),
    ${JSON.stringify(certificate)},
  ]);
  return fetch("https://latexdo.org/updates/latest.json", { cache: "no-store" }).then(
    (response) => "HTTP " + response.status,
    (error) => "failed: " + (error.cause?.code ?? error.message),
  );
}`;

const windowReady = `async (electron) => {
  for (const contents of electron.webContents.getAllWebContents()) {
    if (contents.isLoading() || !contents.getURL().startsWith("latexdo://")) continue;
    if ((await contents.executeJavaScript("typeof window.latexdo?.updateNow")) === "function")
      return true;
  }
  return false;
}`;

const appPaths = `async ({ app }) => ({
  downloads: app.getPath("downloads"),
  logs: app.getPath("logs"),
  userData: app.getPath("userData"),
})`;

const pressUpdate = `async (electron) => electron.webContents
  .getAllWebContents()
  .find((contents) => contents.getURL().startsWith("latexdo://"))
  .executeJavaScript("window.latexdo.updateNow()", true)`;

let paths;
let failed = false;
try {
  await chmod(released, 0o755);
  await chmod(candidate, 0o755);
  const newBuild = describeBuild(
    path.join(await extract(candidate, "resources/app.asar"), "resources/app.asar"),
  );
  const oldApp = await extract(released);
  const oldBuild = describeBuild(path.join(oldApp, "resources/app.asar"));
  if (oldBuild.commit === newBuild.commit) throw new Error("Both builds are the same.");
  Object.assign(receipt, { oldBuild, newBuild });
  note(`Updating ${oldBuild.version} to ${newBuild.version} (${newBuild.commit})`);

  // Most people run the AppImage from Downloads, where the update is saved under the
  // very same name.
  const downloads = path.join(home, "Downloads");
  const target = path.join(downloads, appImageName);
  await mkdir(downloads, { recursive: true });
  // Every Linux desktop writes this; without it Downloads is the home folder itself.
  await mkdir(path.join(home, ".config"));
  await writeFile(
    path.join(home, ".config/user-dirs.dirs"),
    'XDG_DOWNLOAD_DIR="$HOME/Downloads"\n',
  );
  await copyFile(released, target);
  await chmod(target, 0o755);

  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const keys = {
    publicPem: publicKey.export({ type: "spki", format: "pem" }),
    privateBase64: Buffer.from(
      privateKey.export({ type: "pkcs8", format: "pem" }),
    ).toString("base64"),
  };
  const trustedKey = path.join(oldApp, "resources/update-public-key.pem");
  await stat(trustedKey);
  await writeFile(trustedKey, keys.publicPem);

  const certificate = await makeCertificate();
  await startServer(await buildSite(newBuild, keys), certificate);

  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) => !key.startsWith("LATEXDO_") && !key.startsWith("XDG_"),
    ),
  );
  Object.assign(env, {
    HOME: home,
    XDG_CONFIG_HOME: path.join(home, ".config"),
    LATEXDO_CRASH_REPORTS: "off",
    NODE_EXTRA_CA_CERTS: certificate.certPath,
    // What the AppImage runtime sets; the updater replaces this file.
    APPIMAGE: target,
    APPDIR: oldApp,
  });
  const app = spawn(
    path.join(oldApp, "latexdo"),
    [`--inspect=127.0.0.1:${inspectorPort}`],
    { cwd: home, env, stdio: "inherit" },
  );
  const closed = new Promise((resolve) => app.once("exit", resolve));
  app.once("error", (error) => note(`Launch error: ${error}`));
  await until(() => evaluateInApp(windowReady, 10_000), "released app window", 90_000);
  paths = await evaluateInApp(appPaths);
  receipt.paths = paths;
  if (paths.downloads !== downloads || !paths.userData.startsWith(home)) {
    throw new Error(`Not an isolated profile: ${JSON.stringify(paths)}`);
  }
  const reached = await evaluateInApp(trustLocalServer(certificate.cert));
  if (reached !== "HTTP 200") throw new Error(`latexdo.org: ${reached}`);

  const paper = path.join(paths.userData, "updater-test-preserve.tex");
  const text = "\\documentclass{article}\\begin{document}Mine\\end{document}";
  await writeFile(paper, text);

  const result = await evaluateInApp(pressUpdate, 240_000);
  note(`updateNow returned ${JSON.stringify(result)}`);
  if (result.error || !result.quitScheduled) {
    throw new Error("The released app did not start the update.");
  }
  if (
    (await Promise.race([closed, delay(60_000, "open", { ref: false })])) === "open"
  ) {
    throw new Error("The released app did not close itself.");
  }

  // Written only by the new build, once it runs from the replaced file.
  const pendingFile = path.join(paths.userData, "pending-update.json");
  await until(
    async () => {
      receipt.pending = JSON.parse(await readFile(pendingFile, "utf8"));
      return receipt.pending.state === "confirmed";
    },
    "the restarted app confirming the update",
    120_000,
  );
  const installed = describeBuild(
    path.join(await extract(target, "resources/app.asar"), "resources/app.asar"),
  );
  if (installed.commit !== newBuild.commit) {
    throw new Error(`Installed build is ${installed.commit}.`);
  }
  if ((await readFile(paper, "utf8")) !== text) throw new Error("User data changed.");
  const left = (await readdir(downloads)).filter((name) => name !== appImageName);
  if (left.length) throw new Error(`Left in Downloads: ${left.join(", ")}`);
  note("LatexDo updated itself, restarted and confirmed the new build.");
} catch (error) {
  failed = true;
  console.error("Self-update test failure:", error);
} finally {
  console.log(JSON.stringify(receipt, null, 2));
  console.log(`Requests served:\n${requests.join("\n")}`);
  if (paths) {
    const log = path.join(paths.logs, "updater.log");
    console.log(`Updater log:\n${await readFile(log, "utf8").catch(() => "(none)")}`);
  }
  // Both the released and the restarted app; nothing else runs LatexDo here.
  await run("pkill", ["-f", "latexdo\\.bin"]).catch(() => undefined);
  await delay(1_000);
  await rm(root, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 500,
  }).catch((error) => console.error("Cleanup:", error));
  process.exit(failed ? 1 : 0);
}
