// The windows' side of paperExperiment.ts: picking a paper and asking for consent.

import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, stat } from "node:fs/promises";
import path from "node:path";
import {
  BrowserWindow,
  dialog,
  type IpcMain,
  type IpcMainInvokeEvent,
  type WebContents,
} from "electron";
import { Http } from "./library/http.js";
import { cleanArxiv } from "./library/identifiers.js";
import {
  checkExperimentCommand,
  experimentRepository,
  maxCorrections,
  PaperExperiment,
  readPaper,
  removeOldExperiments,
  type ExperimentCode,
  type ExperimentCommand,
  type ExperimentFile,
  type ExperimentPaper,
  type ExperimentProgress,
  type ExperimentRun,
} from "./paperExperiment.js";

export const experimentProgressChannel = "experiment:progress";
const maxPdfBytes = 128 * 1024 * 1024;
const logIntervalMs = 200;
const maxShownDockerfileLines = 24;

interface Dependencies {
  ipcMain: Pick<IpcMain, "handle">;
  workspaceRoot: () => string;
  appVersion: string;
}

const experiments = new Map<
  WebContents,
  { paperId: string; experiment: PaperExperiment }
>();

export function cancelAllPaperExperiments(): void {
  for (const { experiment } of experiments.values()) experiment.cancel();
}

function text(value: unknown, maxLength: number): string {
  if (typeof value !== "string" || !value || value.length > maxLength) {
    throw new Error("That request is not valid.");
  }
  return value;
}

function shorten(dockerfile: string): string {
  const lines = dockerfile.trim().split("\n");
  return lines.length <= maxShownDockerfileLines
    ? lines.join("\n")
    : `${lines.slice(0, maxShownDockerfileLines).join("\n")}\n(${lines.length - maxShownDockerfileLines} more lines, shown in full in the panel)`;
}

/** Sends the log in batches: installers print hundreds of lines a second. */
function progressSender(sender: WebContents) {
  let log = "";
  let timer: NodeJS.Timeout | undefined;
  const send = (progress: ExperimentProgress) => {
    if (!sender.isDestroyed()) sender.send(experimentProgressChannel, progress);
  };
  const flush = () => {
    clearTimeout(timer);
    timer = undefined;
    if (log) send({ kind: "log", text: log });
    log = "";
  };
  return {
    flush,
    onProgress: (progress: ExperimentProgress) => {
      if (progress.kind === "log") {
        log = (log + progress.text).slice(-64 * 1024);
        timer ??= setTimeout(flush, logIntervalMs);
      } else {
        flush();
        send(progress);
      }
    },
  };
}

export function registerPaperExperimentIpc({
  ipcMain,
  workspaceRoot,
  appVersion,
}: Dependencies): void {
  const forget = (sender: WebContents) => {
    const known = experiments.get(sender);
    experiments.delete(sender);
    void known?.experiment.dispose();
  };
  const watched = new WeakSet<WebContents>();

  const find = (event: IpcMainInvokeEvent, paperId: unknown): PaperExperiment => {
    const known = experiments.get(event.sender);
    if (!known || known.paperId !== paperId) throw new Error("Choose the paper again.");
    return known.experiment;
  };

  /** From an arXiv link or number, or else from a file the person picks. */
  const loadPdf = async (
    event: IpcMainInvokeEvent,
    arxivLink: unknown,
  ): Promise<{ fileName: string; data: Uint8Array } | null> => {
    if (arxivLink !== null) {
      const id = cleanArxiv(text(arxivLink, 500));
      if (!id) {
        throw new Error(
          "That is not an arXiv link. An example is arxiv.org/abs/1706.03762.",
        );
      }
      const root = workspaceRoot();
      await mkdir(root, { recursive: true });
      const target = path.join(root, `${randomUUID()}.pdf`);
      try {
        const http = new Http({
          userAgent: `LatexDo/${appVersion} (+https://latexdo.org)`,
        });
        await http.downloadPdf(`https://arxiv.org/pdf/${id}`, target);
        return {
          fileName: `arXiv ${id}`,
          data: new Uint8Array(await readFile(target)),
        };
      } finally {
        await rm(target, { force: true });
      }
    }
    const window = BrowserWindow.fromWebContents(event.sender);
    const options: Electron.OpenDialogOptions = {
      title: "Choose a Paper",
      properties: ["openFile"],
      filters: [{ name: "PDF documents", extensions: ["pdf"] }],
    };
    const chosen = window
      ? await dialog.showOpenDialog(window, options)
      : await dialog.showOpenDialog(options);
    const filePath = chosen.canceled ? undefined : chosen.filePaths[0];
    if (!filePath) return null;
    const info = await stat(filePath);
    if (!info.isFile() || info.size > maxPdfBytes) {
      throw new Error("Choose a PDF smaller than 128 MB.");
    }
    return {
      fileName: path.basename(filePath),
      data: new Uint8Array(await readFile(filePath)),
    };
  };

  const open = async (
    event: IpcMainInvokeEvent,
    pdf: { fileName: string; data: Uint8Array },
  ): Promise<ExperimentPaper> => {
    const paper = await readPaper(pdf.data);
    await removeOldExperiments(workspaceRoot());
    forget(event.sender);
    const paperId = randomUUID();
    experiments.set(event.sender, {
      paperId,
      experiment: new PaperExperiment({ workspaceRoot: workspaceRoot() }),
    });
    if (!watched.has(event.sender)) {
      watched.add(event.sender);
      // A closed or reloaded window must not leave containers running unseen.
      event.sender.once("destroyed", () => forget(event.sender));
      event.sender.on("did-navigate", () => forget(event.sender));
      event.sender.on("render-process-gone", () => forget(event.sender));
    }
    return { paperId, fileName: pdf.fileName, ...paper };
  };

  ipcMain.handle(
    "experiment:open-paper",
    async (event, arxivLink: unknown): Promise<ExperimentPaper | null> => {
      const pdf = await loadPdf(event, arxivLink);
      return pdf ? await open(event, pdf) : null;
    },
  );

  /** A PDF that is open in the window already. */
  ipcMain.handle(
    "experiment:use-paper",
    async (event, fileName: unknown, data: unknown): Promise<ExperimentPaper> => {
      if (!(data instanceof Uint8Array) || !data.length || data.length > maxPdfBytes)
        throw new Error("Choose a PDF smaller than 128 MB.");
      return await open(event, { fileName: text(fileName, 500), data });
    },
  );

  ipcMain.handle(
    "experiment:fetch-code",
    async (event, paperId: unknown, repository: unknown): Promise<ExperimentCode> =>
      await find(event, paperId).fetchCode(experimentRepository(text(repository, 500))),
  );

  ipcMain.handle(
    "experiment:read-files",
    async (event, paperId: unknown, paths: unknown): Promise<ExperimentFile[]> => {
      if (!Array.isArray(paths) || paths.length > 50) {
        throw new Error("That request is not valid.");
      }
      return await find(event, paperId).readFiles(
        paths.map((file) => text(file, 1000)),
      );
    },
  );

  ipcMain.handle(
    "experiment:run",
    async (
      event,
      paperId: unknown,
      rawPlan: { dockerfile?: unknown; command?: unknown } | null,
      correction: unknown,
    ): Promise<ExperimentRun> => {
      const experiment = find(event, paperId);
      const plan: ExperimentCommand = {
        dockerfile: text(rawPlan?.dockerfile, 100_000),
        command: text(rawPlan?.command, 100_000),
      };
      checkExperimentCommand(plan);
      if (correction === true && experiment.correctionsLeft > 0) {
        experiment.correctionsLeft -= 1;
      } else {
        const options = {
          type: "warning" as const,
          buttons: ["Build and Run", "Cancel"],
          defaultId: 1,
          cancelId: 1,
          noLink: true,
          title: "Run This Paper's Experiment",
          message: "Build and run this experiment in Docker?",
          detail:
            `Code:\n${experiment.repository}\n\n` +
            `Command:\n${plan.command}\n\n` +
            `Environment:\n${shorten(plan.dockerfile)}\n\n` +
            `The AI assistant wrote this plan. If it fails, the assistant may correct it and try again, up to ${maxCorrections} times, without asking.\n\n` +
            "Docker is started if needed. Building can download packages and data. The experiment then runs without network access or your files. Docker lowers the risk of running unknown code but cannot remove it.",
        } satisfies Electron.MessageBoxOptions;
        const window = BrowserWindow.fromWebContents(event.sender);
        const { response } = window
          ? await dialog.showMessageBox(window, options)
          : await dialog.showMessageBox(options);
        if (response !== 0) return { status: "cancelled" };
        // The paper may have been closed while the question was open.
        if (find(event, paperId) !== experiment) return { status: "cancelled" };
        experiment.correctionsLeft = maxCorrections;
      }
      const { onProgress, flush } = progressSender(event.sender);
      try {
        return await experiment.run(plan, onProgress);
      } finally {
        flush();
      }
    },
  );

  ipcMain.handle("experiment:cancel", async (event): Promise<boolean> => {
    return experiments.get(event.sender)?.experiment.cancel() ?? false;
  });
  ipcMain.handle("experiment:close", async (event): Promise<void> => {
    forget(event.sender);
  });
}
