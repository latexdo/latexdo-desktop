/*
 * Developer Mode: tools for people who build or test LatexDo. It is off until
 * someone reads what it does and turns it on, and it stays on this computer.
 * Turning it off puts everything it changed back.
 */

import {
  app,
  BrowserWindow,
  contentTracing,
  dialog,
  shell,
  type MenuItemConstructorOptions,
} from "electron";
import { copyFile, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  createPassRecorder,
  describeCompile,
  readCompileLog,
  type CompileInsight,
} from "./compileInsight.js";
import { describeProblem } from "./developerText.js";
import { groupProblems, problemReport, readLogTail } from "./problemLog.js";
import {
  githubIssueUrl,
  type CrashReportEnvironment,
  type ScrubOptions,
} from "./crashReportTriage.js";
import type { CompileResult } from "./types.js";
import { ipcMain, watchRequests } from "./trustedIpc.js";

export const developerChangedChannel = "app:developer-changed";
export const developerOpenChannel = "app:developer-open";

export type DeveloperNetwork = "normal" | "slow" | "offline";

export interface DeveloperState {
  enabled: boolean;
  /** Draws a line around every part of the window. */
  borders: boolean;
  network: DeveloperNetwork;
  recording: boolean;
}

/** One request from a window to the app: its name and time, never its content. */
export interface DeveloperRequest {
  id: number;
  name: string;
  at: number;
  ms: number;
  ok: boolean;
}

export interface DeveloperReport {
  /** Memory of every part of LatexDo together, in MB. */
  memory: number;
  /** Share of one processor core, in percent. */
  processor: number;
  requests: DeveloperRequest[];
  /** Grows with each problem and compile, so the panel knows to look again. */
  changes: { problems: number; compiles: number };
}

const maxRequests = 200;
const maxCompiles = 20;
const off: DeveloperState = {
  enabled: false,
  borders: false,
  network: "normal",
  recording: false,
};

export interface DeveloperModeHost {
  /** Remembers the choice for the next start. */
  save(enabled: boolean): Promise<void>;
  rebuildMenu(): void;
  openInWindow(what: "consent" | "panel"): void;
  reload(window: BrowserWindow | null, ignoreCache: boolean): void;
  repositoryUrl: string;
  problemLogPath(): string;
  technicalDetails(): string;
  environment(): CrashReportEnvironment;
  scrub: ScrubOptions;
}

export function createDeveloperMode(host: DeveloperModeHost) {
  let state = off;
  let requests: DeveloperRequest[] = [];
  let nextRequest = 1;
  let compiles: CompileInsight[] = [];
  const changes = { problems: 0, compiles: 0 };

  const windows = () =>
    BrowserWindow.getAllWindows().filter((window) => !window.isDestroyed());

  const update = (next: DeveloperState) => {
    state = next;
    host.rebuildMenu();
    for (const window of windows())
      window.webContents.send(developerChangedChannel, state);
  };

  // As the browser's own developer tools do it: the session's emulation has
  // no effect on speed in Electron 43, only on being offline.
  const applyNetwork = async (network: DeveloperNetwork, targets = windows()) => {
    for (const { webContents } of targets) {
      const { debugger: tools } = webContents;
      if (network === "normal") {
        if (tools.isAttached()) tools.detach();
        continue;
      }
      if (!tools.isAttached()) tools.attach("1.3");
      await tools.sendCommand("Network.enable");
      await tools.sendCommand("Network.emulateNetworkConditions", {
        offline: network === "offline",
        // About what a train or a crowded conference offers.
        latency: 600,
        downloadThroughput: 50_000,
        uploadThroughput: 20_000,
      });
    }
  };

  const watch = (enabled: boolean) => {
    requests = [];
    compiles = [];
    watchRequests(
      enabled
        ? (name, ms, ok) => {
            // The panel asking for this list is not news.
            if (name.startsWith("app:developer")) return;
            requests.push({ id: nextRequest++, name, at: Date.now(), ms, ok });
            if (requests.length > maxRequests) requests.shift();
          }
        : null,
    );
  };

  const problem = (message: string, error: unknown) =>
    void dialog.showMessageBox({
      type: "warning",
      message,
      detail: error instanceof Error ? error.message : String(error),
    });

  const setNetwork = async (network: DeveloperNetwork) => {
    try {
      await applyNetwork(network);
      // Turned off meanwhile: the connection goes back to normal.
      if (!state.enabled) await applyNetwork("normal");
      else update({ ...state, network });
    } catch (error) {
      problem("The connection could not be changed.", error);
      await applyNetwork(state.network).catch(() => undefined);
      host.rebuildMenu();
    }
  };

  const startRecording = async () => {
    try {
      await contentTracing.startRecording({
        included_categories: [
          "devtools.timeline",
          "disabled-by-default-devtools.timeline",
          "disabled-by-default-v8.cpu_profiler",
          "blink.user_timing",
          "v8.execute",
          "toplevel",
        ],
      });
      // Turned off while it was starting: nothing may keep recording.
      if (!state.enabled) await discardRecording();
      else update({ ...state, recording: true });
    } catch (error) {
      problem("The recording could not start.", error);
    }
  };

  const discardRecording = async () => {
    const file = await contentTracing.stopRecording();
    await rm(file, { force: true });
  };

  const saveRecording = async () => {
    update({ ...state, recording: false });
    let file = "";
    try {
      file = await contentTracing.stopRecording();
      const { canceled, filePath } = await dialog.showSaveDialog({
        title: "Save the Performance Recording",
        message:
          "It shows what LatexDo spent its time on, and can contain file names. Open it in the Performance tab of the developer tools.",
        defaultPath: path.join(app.getPath("downloads"), "LatexDo performance.json"),
        filters: [{ name: "Performance recording", extensions: ["json"] }],
      });
      if (canceled || !filePath) return;
      await copyFile(file, filePath);
      shell.showItemInFolder(filePath);
    } catch (error) {
      problem("The recording could not be saved.", error);
    } finally {
      if (file) await rm(file, { force: true }).catch(() => undefined);
    }
  };

  const setEnabled = async (enabled: boolean): Promise<DeveloperState> => {
    if (enabled === state.enabled) return state;
    await host.save(enabled);
    if (!enabled) {
      if (state.network !== "normal") await applyNetwork("normal");
      if (state.recording) void discardRecording().catch(() => undefined);
      for (const { webContents } of windows()) webContents.closeDevTools();
    }
    watch(enabled);
    update({ ...off, enabled });
    return state;
  };

  const assertEnabled = () => {
    if (!state.enabled) throw new Error("Developer Mode is off.");
  };

  const report = (): DeveloperReport => {
    const metrics = app.getAppMetrics();
    const sum = (read: (metric: Electron.ProcessMetric) => number) =>
      metrics.reduce((total, metric) => total + read(metric), 0);
    return {
      memory: Math.round(sum(({ memory }) => memory.workingSetSize) / 1024),
      processor: Math.round(sum(({ cpu }) => cpu.percentCPUUsage)),
      requests,
      changes,
    };
  };

  const problems = async () =>
    groupProblems(await readLogTail(host.problemLogPath()), host.scrub);

  const reportProblem = async (id: string) => {
    const report = problemReport(
      await readLogTail(host.problemLogPath()),
      id,
      host.environment(),
      host.scrub,
    );
    if (!report) throw new Error("This problem is no longer in the log.");
    await shell.openExternal(githubIssueUrl(report));
  };

  /** Everything someone needs to help, without the paper or its name. */
  const saveSupportReport = async () => {
    try {
      const { canceled, filePath } = await dialog.showSaveDialog({
        title: "Save a Support Report",
        message:
          "It holds the app's version, its last problems and how the last compile went. Read it before you share it.",
        defaultPath: path.join(app.getPath("downloads"), "LatexDo support report.txt"),
        filters: [{ name: "Text", extensions: ["txt"] }],
      });
      if (canceled || !filePath) return;
      const recorded = (await problems()).slice(0, 10);
      const failed = requests.filter(({ ok }) => !ok).slice(-20);
      const section = (title: string, lines: string[]) =>
        [`== ${title} ==`, ...(lines.length ? lines : ["None"]), ""].join("\n");
      await writeFile(
        filePath,
        [
          section("LatexDo", [host.technicalDetails()]),
          section(
            "Problems",
            recorded.map((problem) => `${describeProblem(problem)}\n`),
          ),
          section(
            "Last compile",
            compiles.length ? [describeCompile(compiles[0])] : [],
          ),
          section(
            "Requests that failed",
            failed.map(({ name, at }) => `${new Date(at).toISOString()} ${name}`),
          ),
        ].join("\n"),
        "utf8",
      );
      shell.showItemInFolder(filePath);
    } catch (error) {
      problem("The support report could not be saved.", error);
    }
  };

  const menu = (): MenuItemConstructorOptions | null =>
    state.enabled
      ? {
          label: "Developer",
          submenu: [
            {
              label: "Show Developer Panel",
              click: () => host.openInWindow("panel"),
            },
            { role: "toggleDevTools", label: "Toggle Developer Tools" },
            { type: "separator" },
            {
              label: "Force Reload Window",
              accelerator: "Shift+CmdOrCtrl+R",
              click: () => host.reload(BrowserWindow.getFocusedWindow(), true),
            },
            {
              label: "Clear Cache and Reload",
              click: () => {
                const window = BrowserWindow.getFocusedWindow();
                if (!window) return;
                void window.webContents.session
                  .clearCache()
                  .finally(() => host.reload(window, true));
              },
            },
            { type: "separator" },
            {
              label: "Show Layout Borders",
              type: "checkbox",
              checked: state.borders,
              click: () => update({ ...state, borders: !state.borders }),
            },
            {
              label: "Internet Connection",
              submenu: (
                [
                  ["normal", "Normal"],
                  ["slow", "Slow"],
                  ["offline", "Offline"],
                ] as const
              ).map(([network, label]) => ({
                label,
                type: "radio" as const,
                checked: state.network === network,
                click: () => void setNetwork(network),
              })),
            },
            {
              label: state.recording
                ? "Stop and Save Performance Recording…"
                : "Start Performance Recording",
              click: () => void (state.recording ? saveRecording() : startRecording()),
            },
            { type: "separator" },
            {
              label: "Save Support Report…",
              click: () => void saveSupportReport(),
            },
            {
              label: "Show Crash Files",
              click: () => void shell.openPath(app.getPath("crashDumps")),
            },
            {
              label: "Show App Data Folder",
              click: () => void shell.openPath(app.getPath("userData")),
            },
            {
              label: "Source Code",
              click: () => void shell.openExternal(host.repositoryUrl),
            },
            { type: "separator" },
            {
              label: "Turn Off Developer Mode",
              click: () =>
                void setEnabled(false).catch((error: unknown) =>
                  problem("Developer Mode could not be turned off.", error),
                ),
            },
          ],
        }
      : null;

  return {
    menu,
    /** The app recorded a crash or an error. */
    problemRecorded(): void {
      changes.problems += 1;
    },
    /** Follows one compile; null while Developer Mode is off. */
    watchCompile(file: string) {
      if (!state.enabled) return null;
      const startedAt = performance.now();
      const passes = createPassRecorder(startedAt);
      return {
        output: (text: string) => passes.feed(text, performance.now()),
        async finish(result: CompileResult): Promise<void> {
          const timed = passes.finish(performance.now());
          const at = Date.now();
          // TeX's log knows more than it prints. It is not there after a failure.
          const log = result.pdfPath
            ? await readFile(result.pdfPath.replace(/\.pdf$/, ".log"), "latin1").catch(
                () => "",
              )
            : "";
          if (!state.enabled) return;
          changes.compiles += 1;
          compiles = [
            {
              ...readCompileLog(log || result.output),
              id: changes.compiles,
              at,
              file,
              ok: result.ok,
              ms: result.durationMs,
              passes: timed,
            },
            ...compiles,
          ].slice(0, maxCompiles);
        },
      };
    },
    /** What was chosen before, when LatexDo starts. */
    restore(enabled: boolean): void {
      state = { ...off, enabled };
      watch(enabled);
    },
    registerIpc(): void {
      // A window opened later gets the same connection.
      app.on("browser-window-created", (_event, window) => {
        if (state.network !== "normal")
          void applyNetwork(state.network, [window]).catch(() => undefined);
      });
      ipcMain.handle("app:developer-state", async () => state);
      ipcMain.handle("app:developer-set", async (_event, enabled: unknown) => {
        if (typeof enabled !== "boolean") throw new Error("Invalid developer mode.");
        return setEnabled(enabled);
      });
      ipcMain.handle("app:developer-report", async () => {
        assertEnabled();
        return report();
      });
      ipcMain.handle("app:developer-problems", async () => {
        assertEnabled();
        return problems();
      });
      ipcMain.handle("app:developer-problem-issue", async (_event, id: unknown) => {
        assertEnabled();
        if (typeof id !== "string" || !/^[0-9a-f]{16}$/.test(id))
          throw new Error("Invalid problem.");
        await reportProblem(id);
      });
      ipcMain.handle("app:developer-compiles", async () => {
        assertEnabled();
        return compiles;
      });
    },
  };
}
