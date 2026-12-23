import { readdir } from "node:fs/promises";
import path from "node:path";

// NSIS (the Windows installer and uninstaller) cannot move files whose full path is
// longer than this, so the old version cannot be removed and the update exits with 2.
export const windowsPathLimit = 259;
// The uninstaller first moves every installed file into this folder below TEMP.
const uninstallerFolder = "\\nsa12345.tmp\\old-install";

/** Fails when a test folder is too deep for the installer, which real installs are not. */
export function assertInstallerPathsFit(files, installDirectory, temp) {
  const longest = files.reduce((a, b) => (b.length > a.length ? b : a), "");
  for (const [label, base] of [
    ["install folder", installDirectory],
    ["TEMP folder", temp + uninstallerFolder],
  ]) {
    const length = base.length + 1 + longest.length;
    if (length > windowsPathLimit) {
      throw new Error(
        `Test setup error: the ${label} is too deep for the Windows installer (${length} characters, limit ${windowsPathLimit}): ${base}\\${longest}`,
      );
    }
  }
}

export async function checkInstallerPaths(installDirectory, temp) {
  const entries = await readdir(installDirectory, {
    recursive: true,
    withFileTypes: true,
  });
  const files = entries
    .filter((entry) => entry.isFile())
    .map((entry) =>
      path.relative(installDirectory, path.join(entry.parentPath, entry.name)),
    );
  assertInstallerPathsFit(files, installDirectory, temp);
}
