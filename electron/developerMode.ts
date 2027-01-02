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
  session,
  shell,
  type MenuItemConstructorOptions,
  type WebContents,
} from "electron";
import { copyFile, readFile, rm, stat, writeFile } from "node:fs/promises";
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
import {
  createConsoleWatch,
  createNetworkWatch,
  type ConsoleMessage,
  type NetworkContact,
} from "./developerWatch.js";
import type { CompileResult } from "./types.js";
import { ipcMain, watchRequests } from "./trustedIpc.js";

export const developerChangedChannel = "app:developer-changed";
export const developerOpenChannel = "app:developer-open";

export type DeveloperNetwork = "normal" | "slow" | "offline";

/** How a reader with a color vision deficiency sees the window. */
export type DeveloperVision =
  | "none"
  | "deuteranopia"
  | "protanopia"
  | "tritanopia"
  | "achromatopsia";

/** What can be tried out. Everything goes back when Developer Mode is off. */
export interface DeveloperTrial {
  network: DeveloperNetwork;
  vision: DeveloperVision;
  /** Four times slower than this computer. */
  slowComputer: boolean;
  reducedMotion: boolean;
}

export interface DeveloperState extends DeveloperTrial {
  enabled: boolean;
  /** Draws a line around every part of the window. */
  borders: boolean;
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
  changes: { problems: number; compiles: number; network: number; console: number };
}

export const comparedEngines = ["pdflatex", "xelatex", "lualatex"] as const;

export interface EngineResult {
  engine: (typeof comparedEngines)[number];
  ok: boolean;
  ms: number;
  pages: number | null;
  bytes: number | null;
}

const maxRequests = 200;
const maxCompiles = 20;
const untouched: DeveloperTrial = {
  network: "normal",
  vision: "none",
  slowComputer: false,
  reducedMotion: false,
};
const off: DeveloperState = {
  enabled: false,
  borders: false,
  recording: false,
  ...untouched,
};
const allowed: { [Key in keyof DeveloperTrial]: readonly DeveloperTrial[Key][] } & {
  borders: readonly boolean[];
} = {
  network: ["normal", "slow", "offline"],
  vision: ["none", "deuteranopia", "protanopia", "tritanopia", "achromatopsia"],
  slowComputer: [true, false],
  reducedMotion: [true, false],
  borders: [true, false],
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
  compile(
    project: string,
    file: string,
    engine: EngineResult["engine"],
  ): Promise<CompileResult>;
}

export function createDeveloperMode(host: DeveloperModeHost) {
  let state = off;
  let requests: DeveloperRequest[] = [];
  let nextRequest = 1;
  let compiles: CompileInsight[] = [];
  const changes = { problems: 0, compiles: 0, network: 0, console: 0 };
  const network = createNetworkWatch(() => (changes.network += 1));
  const messages = createConsoleWatch(() => (changes.console += 1));
  /** Where the last compile was, to try the other engines on it. */
  let lastCompile: { project: string; file: string } | null = null;
  let comparing = false;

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
  const applyTrial = async (trial: DeveloperTrial, targets = windows()) => {
    const nothing = (Object.keys(untouched) as (keyof DeveloperTrial)[]).every(
      (key) => trial[key] === untouched[key],
    );
    const normal = trial.network === "normal";
    for (const { webContents } of targets) {
      const { debugger: tools } = webContents;
      if (nothing) {
        if (tools.isAttached()) tools.detach();
        continue;
      }
      if (!tools.isAttached()) tools.attach("1.3");
      await tools.sendCommand("Network.enable");
      await tools.sendCommand("Network.emulateNetworkConditions", {
        offline: trial.network === "offline",
        // About what a train or a crowded conference offers; -1 is no limit.
        latency: normal ? 0 : 600,
        downloadThroughput: normal ? -1 : 50_000,
        uploadThroughput: normal ? -1 : 20_000,
      });
      await tools.sendCommand("Emulation.setEmulatedVisionDeficiency", {
        type: trial.vision,
      });
      await tools.sendCommand("Emulation.setCPUThrottlingRate", {
        rate: trial.slowComputer ? 4 : 1,
      });
      await tools.sendCommand("Emulation.setEmulatedMedia", {
        features: [
          {
            name: "prefers-reduced-motion",
            value: trial.reducedMotion ? "reduce" : "",
          },
        ],
      });
    }
  };

  const watch = (enabled: boolean) => {
    requests = [];
    compiles = [];
    lastCompile = null;
    if (enabled) {
      network.start(session.defaultSession);
      messages.start(windows().map(({ webContents }) => webContents));
    } else {
      network.stop();
      messages.stop();
    }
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

  let trying: Promise<void> = Promise.resolve();
  /** One change at a time, so that the last one chosen is the one in force. */
  const change = (patch: Partial<DeveloperTrial & { borders: boolean }>) => {
    trying = trying.then(async () => {
      if (!state.enabled) return;
      const next = { ...state, ...patch };
      try {
        await applyTrial(next);
        // Turned off meanwhile: everything goes back.
        if (!state.enabled) await applyTrial(untouched);
        else update({ ...state, ...patch });
      } catch (error) {
        problem("That could not be changed.", error);
        await applyTrial(state).catch(() => undefined);
        host.rebuildMenu();
      }
    });
    return trying;
  };

  const compareEngines = async (): Promise<EngineResult[]> => {
    if (!lastCompile) throw new Error("Compile your paper first.");
    if (comparing) throw new Error("The engines are already being compared.");
    const { project, file } = lastCompile;
    comparing = true;
    try {
      const results: EngineResult[] = [];
      // One after the other: together they would slow each other down.
      for (const engine of comparedEngines) {
        if (!state.enabled) break;
        const result = await host.compile(project, file, engine);
        const { pdfPath } = result;
        const log = pdfPath
          ? await readFile(pdfPath.replace(/\.pdf$/, ".log"), "latin1").catch(() => "")
          : "";
        const { pages, bytes } = readCompileLog(log || result.output);
        const size = pdfPath ? await stat(pdfPath).catch(() => null) : null;
        results.push({
          engine,
          ok: result.ok,
          ms: result.durationMs,
          pages,
          bytes: size?.size ?? bytes,
        });
        // Only the numbers were wanted; the preview keeps its own PDF.
        if (pdfPath)
          await rm(path.dirname(pdfPath), { recursive: true, force: true }).catch(
            () => undefined,
          );
      }
      return results;
    } finally {
      comparing = false;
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
      await trying;
      await applyTrial(untouched);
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
              click: () => void change({ borders: !state.borders }),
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
                click: () => void change({ network }),
              })),
            },
            {
              label: "Color Vision",
              submenu: (
                [
                  ["none", "Normal"],
                  ["deuteranopia", "No Green (Deuteranopia)"],
                  ["protanopia", "No Red (Protanopia)"],
                  ["tritanopia", "No Blue (Tritanopia)"],
                  ["achromatopsia", "No Color (Achromatopsia)"],
                ] as const
              ).map(([vision, label]) => ({
                label,
                type: "radio" as const,
                checked: state.vision === vision,
                click: () => void change({ vision }),
              })),
            },
            {
              label: "Slow Computer",
              type: "checkbox",
              checked: state.slowComputer,
              click: () => void change({ slowComputer: !state.slowComputer }),
            },
            {
              label: "Reduce Motion",
              type: "checkbox",
              checked: state.reducedMotion,
              click: () => void change({ reducedMotion: !state.reducedMotion }),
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
    isOn: () => state.enabled,
    /** The app recorded a crash or an error. */
    problemRecorded(): void {
      changes.problems += 1;
    },
    /** Follows one compile; null while Developer Mode is off. */
    watchCompile(file: string, project: string) {
      if (!state.enabled) return null;
      lastCompile = { file, project };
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
      // A window opened later is followed, and tried out, the same way.
      app.on("browser-window-created", (_event, window) => {
        if (!state.enabled) return;
        messages.watchWindow(window.webContents);
        void applyTrial(state, [window]).catch(() => undefined);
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
      ipcMain.handle("app:developer-network", async () => {
        assertEnabled();
        return network.list();
      });
      ipcMain.handle("app:developer-console", async () => {
        assertEnabled();
        return messages.list();
      });
      ipcMain.handle("app:developer-clear", async (_event, what: unknown) => {
        assertEnabled();
        if (what === "network") network.clear();
        else if (what === "console") messages.clear();
        else throw new Error("Invalid list.");
      });
      ipcMain.handle("app:developer-change", async (_event, patch: unknown) => {
        assertEnabled();
        const entries = Object.entries((patch ?? {}) as Record<string, unknown>);
        for (const [key, value] of entries) {
          const values = Object.hasOwn(allowed, key)
            ? (allowed[key as keyof typeof allowed] as readonly unknown[])
            : [];
          if (!values.includes(value)) throw new Error("Invalid developer setting.");
        }
        await change(Object.fromEntries(entries));
      });
      ipcMain.handle(
        "app:developer-inspect",
        async ({ sender }: { sender: WebContents }, x: unknown, y: unknown) => {
          assertEnabled();
          if (!Number.isFinite(x) || !Number.isFinite(y))
            throw new Error("Invalid place.");
          const zoom = sender.getZoomFactor();
          sender.inspectElement(
            Math.round((x as number) * zoom),
            Math.round((y as number) * zoom),
          );
        },
      );
      ipcMain.handle("app:developer-compare-engines", async () => {
        assertEnabled();
        return compareEngines();
      });
    },
  };
}
