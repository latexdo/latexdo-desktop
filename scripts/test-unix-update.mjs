// Updates a released macOS or Linux LatexDo to the build under test, with the
// updater that release really contains: people update with the code they have,
// so a fix in the new build cannot help an updater that fails on it.
//
//   node scripts/test-unix-update.mjs <released .dmg/.AppImage> <new .dmg/.AppImage>
//
// Everything happens in a temporary folder. The relaunch is only recorded on a
// Mac, because it would open the new build on the profile of whoever runs this.
import { execFile, spawn } from "node:child_process";
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { pathToFileURL } from "node:url";
import { extractFile, uncache } from "@electron/asar";

const run = promisify(execFile);
const [released, candidate] = process.argv.slice(2).map((file) => path.resolve(file));
if (!released || !candidate) {
  throw new Error("Usage: test-unix-update.mjs <released installer> <new installer>");
}
const mac = process.platform === "darwin";
if (!mac && process.platform !== "linux") throw new Error("macOS or Linux only.");

const root = await mkdtemp(path.join(os.tmpdir(), "latexdo-update-test-"));
// Spaces and accents, as in people's real folders.
const folder = path.join(root, "Mes applis é");
const log = path.join(root, "updater.log");
const failure = path.join(root, "failure.txt");
const opened = path.join(root, "opened.txt");
await mkdir(folder);

async function installMac(dmg) {
  const mount = path.join(root, "mount");
  await mkdir(mount);
  await run("hdiutil", ["attach", dmg, "-nobrowse", "-readonly", "-mountpoint", mount]);
  try {
    const app = (await readdir(mount)).find((name) => name.endsWith(".app"));
    const target = path.join(folder, app);
    await run("ditto", [path.join(mount, app), target]);
    return target;
  } finally {
    await run("hdiutil", ["detach", mount, "-quiet"]);
  }
}

async function installLinux(appImage) {
  const target = path.join(folder, "LatexDo.AppImage");
  await copyFile(appImage, target);
  await chmod(target, 0o755);
  return target;
}

async function archiveOf(target) {
  if (mac) return path.join(target, "Contents/Resources/app.asar");
  const into = await mkdtemp(path.join(root, "extracted-"));
  await run(target, ["--appimage-extract", "resources/app.asar"], { cwd: into });
  return path.join(into, "squashfs-root/resources/app.asar");
}

async function describeBuild(target) {
  const archive = await archiveOf(target);
  uncache(archive);
  const { version } = JSON.parse(extractFile(archive, "package.json").toString());
  const { commit } = JSON.parse(
    extractFile(archive, "dist-electron/build-info.json").toString(),
  );
  return { archive, version, commit };
}

try {
  const target = await (mac ? installMac(released) : installLinux(released));
  const before = await describeBuild(target);
  const helpers = path.join(root, "released-helpers.mjs");
  await writeFile(
    helpers,
    extractFile(before.archive, "dist-electron/updateHelpers.js"),
  );
  const { macUpdateHelper, linuxUpdateHelper } = await import(
    pathToFileURL(helpers).href
  );
  const { version: expected } = JSON.parse(await readFile("package.json", "utf8"));

  // The helper deletes its own folder when it is done.
  const helperFolder = path.join(root, "helper");
  const bin = path.join(root, "bin");
  await mkdir(helperFolder);
  await mkdir(bin);
  const helper = path.join(helperFolder, "run.sh");
  await writeFile(helper, mac ? macUpdateHelper : linuxUpdateHelper);
  await writeFile(
    path.join(bin, "open"),
    `#!/bin/sh\nprintf '%s\\n' "$@" > '${opened}'\n`,
    { mode: 0o755 },
  );

  // Stands in for the old app, which quits while the helper waits.
  const oldApp = spawn("sleep", ["2"], { stdio: "ignore" });
  const download = path.join(root, path.basename(candidate));
  await copyFile(candidate, download);
  const started = Date.now();
  let error = null;
  await run("/bin/sh", [helper], {
    timeout: 240_000,
    env: {
      ...process.env,
      PATH: mac ? `${bin}:${process.env.PATH}` : process.env.PATH,
      LATEXDO_UPDATE_APP_PID: String(oldApp.pid),
      LATEXDO_UPDATE_LOG: log,
      LATEXDO_UPDATE_FAILURE_FILE: failure,
      LATEXDO_UPDATE_EXPECTED_VERSION: expected,
      ...(mac
        ? {
            LATEXDO_UPDATE_DMG: download,
            LATEXDO_UPDATE_TARGET_APP: target,
            LATEXDO_UPDATE_EXECUTABLE_NAME: "LatexDo",
          }
        : {
            LATEXDO_UPDATE_APPIMAGE: download,
            LATEXDO_UPDATE_TARGET_APPIMAGE: target,
          }),
    },
  }).catch((reason) => {
    error = reason;
  });
  const output = await readFile(log, "utf8").catch(() => "(no log)");
  console.log(output);
  if (error) throw error;

  const after = await describeBuild(target);
  if (!output.includes(`Verified installed application ${target} version ${expected}`))
    throw new Error("The updater did not verify the new version.");
  if (after.version !== expected || after.commit === before.commit)
    throw new Error(`Still ${after.version} (${after.commit}).`);
  if (mac && !(await readFile(opened, "utf8")).includes(target))
    throw new Error("The updater did not reopen LatexDo.");
  const left = (await readdir(folder)).filter((name) => name.startsWith("."));
  if (left.length) throw new Error(`Left behind: ${left.join(", ")}`);
  console.log(
    `Updated ${before.version} (${before.commit.slice(0, 7)}) to ${after.version} (${after.commit.slice(0, 7)}) in ${Math.round((Date.now() - started) / 1000)} s.`,
  );
} finally {
  // On Linux the updater started the new build; it runs from this folder.
  if (!mac) await run("pkill", ["-f", folder]).catch(() => undefined);
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
}
