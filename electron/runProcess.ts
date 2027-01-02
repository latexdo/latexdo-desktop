import { spawn, type ChildProcess } from "node:child_process";
import { createReadStream } from "node:fs";

const maxOutputLength = 64 * 1024;
const forceKillDelayMs = 3000;

export interface ProcessResult {
  code: number | null;
  /** The end of what it printed, stdout and stderr together. */
  output: string;
}

function killTree(child: ChildProcess, signal: NodeJS.Signals): void {
  if (!child.pid) return;
  if (process.platform === "win32") {
    spawn("taskkill.exe", ["/PID", String(child.pid), "/T", "/F"], {
      windowsHide: true,
      stdio: "ignore",
    }).on("error", () => child.kill());
    return;
  }
  try {
    process.kill(-child.pid, signal);
  } catch {
    // The group has already exited.
  }
}

/** Runs a program until it ends; aborting stops everything it started too. */
export function runProcess(
  file: string,
  args: readonly string[],
  options: {
    cwd: string;
    signal: AbortSignal;
    env?: NodeJS.ProcessEnv;
    /** A file to send to its standard input. */
    inputFile?: string;
    /** Called with what it prints, as it prints it. */
    onOutput?: (chunk: string) => void;
    /** How much of the end of the output to keep. */
    maxOutputLength?: number;
  },
): Promise<ProcessResult> {
  const { signal } = options;
  const keep = options.maxOutputLength ?? maxOutputLength;
  return new Promise((resolve, reject) => {
    const child = spawn(file, [...args], {
      cwd: options.cwd,
      env: options.env,
      windowsHide: true,
      detached: process.platform !== "win32",
      stdio: [options.inputFile ? "pipe" : "ignore", "pipe", "pipe"],
    });
    let output = "";
    let forceKill: NodeJS.Timeout | undefined;
    const collect = (chunk: string) => {
      output = (output + chunk).slice(-keep);
      options.onOutput?.(chunk);
    };
    child.stdout!.setEncoding("utf8").on("data", collect);
    child.stderr!.setEncoding("utf8").on("data", collect);
    const stop = () => {
      killTree(child, "SIGTERM");
      forceKill = setTimeout(() => killTree(child, "SIGKILL"), forceKillDelayMs);
    };
    const finish = () => {
      clearTimeout(forceKill);
      signal.removeEventListener("abort", stop);
    };
    child.on("error", (error) => {
      finish();
      reject(error);
    });
    child.on("close", (code) => {
      finish();
      resolve({ code, output });
    });
    if (options.inputFile && child.stdin) {
      // The program may exit without reading everything; its exit code tells why.
      child.stdin.on("error", () => undefined);
      createReadStream(options.inputFile).on("error", stop).pipe(child.stdin);
    }
    if (signal.aborted) stop();
    else signal.addEventListener("abort", stop, { once: true });
  });
}
