import { spawn } from "node:child_process";
import { access, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

/** The helper creates this file beside its script as soon as it runs. */
export const helperStartedFile = "started";
/** Tells a helper that starts too late to leave the installation alone. */
export const helperCancelledFile = "cancelled";

/**
 * Starts the PowerShell update helper so that it outlives LatexDo.
 *
 * Node's `detached: true` gives the child no console at all, and PowerShell crashes
 * without one before it runs a single line: LatexDo closed and nothing was installed
 * (nodejs/node#51018). A child that is not detached dies with LatexDo, but the programs
 * it starts do not. So a hidden cmd.exe, which has a console, starts the helper and exits.
 *
 * Resolves only once the helper is really running, so LatexDo never quits for nothing.
 */
export async function startWindowsUpdateHelper(
  helperPath: string,
  options: { cwd: string; env: NodeJS.ProcessEnv; startTimeoutMs?: number },
): Promise<void> {
  const systemRoot = process.env.SystemRoot ?? "C:\\Windows";
  const system32 = path.win32.join(systemRoot, "System32");
  await new Promise<void>((resolve, reject) => {
    const child = spawn(
      path.win32.join(system32, "cmd.exe"),
      [
        "/d",
        "/c",
        // Paths come from variables so that characters such as & or % stay literal.
        'start "" /b "%LATEXDO_UPDATE_POWERSHELL%" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "%LATEXDO_UPDATE_HELPER%"',
      ],
      {
        cwd: options.cwd,
        env: {
          ...options.env,
          LATEXDO_UPDATE_POWERSHELL: path.win32.join(
            system32,
            "WindowsPowerShell",
            "v1.0",
            "powershell.exe",
          ),
          LATEXDO_UPDATE_HELPER: helperPath,
        },
        stdio: "ignore",
        windowsHide: true,
        windowsVerbatimArguments: true,
      },
    );
    child.once("error", reject);
    child.once("spawn", () => {
      child.unref();
      resolve();
    });
  });

  const directory = path.dirname(helperPath);
  const deadline = Date.now() + (options.startTimeoutMs ?? 60_000);
  for (;;) {
    try {
      await access(path.join(directory, helperStartedFile));
      return;
    } catch {
      if (Date.now() >= deadline) break;
      await delay(100);
    }
  }
  await writeFile(path.join(directory, helperCancelledFile), "");
  throw new Error(
    "Windows did not start the update helper, so nothing was installed. Your version still works.",
  );
}
