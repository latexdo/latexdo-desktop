import {
  app,
  BrowserWindow,
  dialog,
  net,
  powerMonitor,
  safeStorage,
  shell,
  utilityProcess,
  type WebContents,
} from "electron";
import { stat } from "node:fs/promises";
import path from "node:path";
import { PeerCollabService, type FolderFile, type PeerSocket } from "./peerCollab.js";
import { exportFolderName, writeExportedProject } from "./projectExport.js";
import { ipcMain } from "./trustedIpc.js";
import type {
  ExportSharedProjectResult,
  HostSharingStatus,
  OpenProject,
  SaveSharedProjectResult,
} from "./types.js";

type PeerProjectRegistry = {
  getProjectRoot: (projectId: string) => string;
  registerProject: (rootPath: string) => OpenProject;
};

const maxSocketsPerWindow = 8;
const sockets = new Map<string, PeerSocket>();
let service: PeerCollabService | null = null;
let watchingSleep = false;

function invalid(channel: string): never {
  throw new Error(`Invalid IPC input for ${channel}.`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A shared project's files, as the renderer downloaded them (decrypted). */
function parseFolderFiles(channel: string, value: unknown): FolderFile[] {
  if (!Array.isArray(value) || value.length > 5000) invalid(channel);
  return value.map((file: unknown) => {
    if (!isRecord(file) || typeof file.relativePath !== "string") invalid(channel);
    const bytes =
      typeof file.base64 === "string"
        ? Buffer.from(file.base64, "base64")
        : typeof file.content === "string"
          ? Buffer.from(file.content, "utf8")
          : invalid(channel);
    return { relativePath: parseText(channel, file.relativePath, 512), bytes };
  });
}

function parseText(channel: string, value: unknown, maxLength: number): string {
  if (typeof value !== "string" || !value || value.length > maxLength) {
    invalid(channel);
  }
  return value;
}

function socketKey(senderId: number, socketId: number): string {
  return `${senderId}:${socketId}`;
}

function hostServerEnvironment(env: Record<string, string>): Record<string, string> {
  const inherited: Record<string, string> = {};
  for (const [name, value] of Object.entries(process.env)) {
    // A LATEXDO_COLLAB_* variable in the user's shell must not reconfigure the
    // server that the app hosts on their behalf.
    if (value !== undefined && !name.startsWith("LATEXDO_COLLAB_")) {
      inherited[name] = value;
    }
  }
  return { ...inherited, ...env };
}

function broadcastStatus(status: HostSharingStatus): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send("peer:host-changed", status);
  }
}

/** Ends sharing. Returns a promise while the last edits are still being sent. */
export function disposePeerCollab(): Promise<void> | null {
  for (const socket of sockets.values()) socket.close(1001, "LatexDo is closing");
  sockets.clear();
  const closing = service;
  service = null;
  const sent = closing?.socketsClosed() ?? null;
  closing?.dispose();
  return sent;
}

/** The folder a project was shared from on this computer, if it was. */
export async function sharedProjectSourceFolder(
  projectId: string,
): Promise<string | null> {
  return (await service?.hostedProject(projectId))?.localRoot ?? null;
}

export function registerPeerCollabIpc(projects: PeerProjectRegistry): void {
  const peer = new PeerCollabService({
    dataDirectory: path.join(app.getPath("userData"), "collaboration-host"),
    serverEntryPath: path.join(app.getAppPath(), "collaborations", "server.mjs"),
    cloudOrigin: process.env.LATEXDO_COLLAB_URL?.trim() || "https://collab.latexdo.org",
    // Project encryption keys are kept in the OS keychain.
    keyProtection: {
      available: () => safeStorage.isEncryptionAvailable(),
      encrypt: (value) => safeStorage.encryptString(value),
      decrypt: (value) => safeStorage.decryptString(value),
    },
    spawnServer: (entryPath, env) => {
      const child = utilityProcess.fork(entryPath, [], {
        env: hostServerEnvironment(env),
        stdio: "pipe",
        serviceName: "LatexDo collaboration host",
      });
      child.stderr?.on("data", (chunk: Buffer) => {
        console.error("[latexdo] collaboration-host", chunk.toString().trimEnd());
      });
      return {
        stdout: child.stdout,
        kill: () => child.kill(),
        once: (_event, listener) => child.once("exit", listener),
      };
    },
    fetchRemote: ((input: RequestInfo | URL, init?: RequestInit) =>
      net.fetch(input instanceof URL ? input.toString() : input, init)) as typeof fetch,
    onStatusChange: broadcastStatus,
  });
  service = peer;
  if (!watchingSleep) {
    watchingSleep = true;
    powerMonitor.on("resume", () => service?.reconnectSockets());
  }

  const watched = new WeakSet<WebContents>();
  /** Closes a window's connections when its page goes: nobody else would. */
  const watch = (sender: WebContents) => {
    if (watched.has(sender)) return;
    watched.add(sender);
    const { id } = sender;
    const closeAll = () => {
      for (const [key, socket] of [...sockets]) {
        if (!key.startsWith(`${id}:`)) continue;
        // First, so that a reloaded page never hears of the old page's sockets.
        sockets.delete(key);
        socket.close(1001, "Window closed");
      }
    };
    sender.once("destroyed", closeAll);
    sender.on("did-navigate", closeAll);
    sender.on("render-process-gone", closeAll);
  };

  ipcMain.handle("peer:request", async (_event, ...args: unknown[]) => {
    const channel = "peer:request";
    const [request] = args;
    if (args.length !== 1 || !isRecord(request) || !isRecord(request.headers)) {
      invalid(channel);
    }
    const headers: Record<string, string> = {};
    for (const [name, value] of Object.entries(request.headers)) {
      if (typeof value === "string") headers[name] = value;
    }
    return peer.request({
      origin: parseText(channel, request.origin, 512),
      path: parseText(channel, request.path, 4096),
      method: parseText(channel, request.method, 8),
      headers,
      body: typeof request.body === "string" ? request.body : undefined,
      timeoutMs: typeof request.timeoutMs === "number" ? request.timeoutMs : 15_000,
    });
  });

  ipcMain.handle("peer:socket-open", async (event, ...args: unknown[]) => {
    const channel = "peer:socket-open";
    const [socketId, origin, pathAndQuery] = args;
    if (args.length !== 3 || !Number.isSafeInteger(socketId)) invalid(channel);
    const sender = event.sender;
    const key = socketKey(sender.id, socketId as number);
    const owned = [...sockets.keys()].filter((existing) =>
      existing.startsWith(`${sender.id}:`),
    );
    if (sockets.has(key) || owned.length >= maxSocketsPerWindow) invalid(channel);

    let opened: PeerSocket | null = null;
    const emit = (payload: Record<string, unknown>) => {
      if (!sender.isDestroyed() && (!opened || sockets.get(key) === opened)) {
        sender.send("peer:socket-event", { id: socketId, ...payload });
      }
    };
    const socket = await peer.openSocket(
      parseText(channel, origin, 512),
      parseText(channel, pathAndQuery, 4096),
      {
        onOpen: () => emit({ type: "open" }),
        onMessage: (data) => emit({ type: "message", data }),
        onError: () => emit({ type: "error" }),
        onClose: (code, reason) => {
          emit({ type: "close", code, reason });
          if (sockets.get(key) === opened) sockets.delete(key);
        },
      },
    );
    if (sender.isDestroyed()) {
      socket.close(1001, "Window closed");
      return;
    }
    opened = socket;
    sockets.set(key, socket);
    watch(sender);
  });

  ipcMain.on("peer:socket-send", (event, socketId: unknown, data: unknown) => {
    if (!Number.isSafeInteger(socketId) || !(data instanceof Uint8Array)) return;
    sockets.get(socketKey(event.sender.id, socketId as number))?.send(data);
  });

  ipcMain.on(
    "peer:socket-close",
    (event, socketId: unknown, code: unknown, reason: unknown) => {
      if (!Number.isSafeInteger(socketId)) return;
      sockets
        .get(socketKey(event.sender.id, socketId as number))
        ?.close(
          typeof code === "number" ? code : undefined,
          typeof reason === "string" ? reason.slice(0, 120) : undefined,
        );
    },
  );

  ipcMain.handle("peer:host-status", (_event, ...args: unknown[]) => {
    if (args.length !== 0) invalid("peer:host-status");
    return peer.status();
  });

  ipcMain.handle("peer:host-start", (_event, ...args: unknown[]) => {
    const [mode] = args;
    if (args.length !== 1 || (mode !== "internet" && mode !== "local")) {
      invalid("peer:host-start");
    }
    return peer.startSharing(mode);
  });

  ipcMain.handle("peer:host-stop", (_event, ...args: unknown[]) => {
    if (args.length !== 0) invalid("peer:host-stop");
    return peer.stopSharing();
  });

  ipcMain.handle("peer:host-invite", (_event, ...args: unknown[]) => {
    const channel = "peer:host-invite";
    if (args.length !== 1) invalid(channel);
    return peer.invite(parseText(channel, args[0], 256));
  });

  ipcMain.handle("peer:resolve-invite", (_event, ...args: unknown[]) => {
    const channel = "peer:resolve-invite";
    if (args.length !== 1) invalid(channel);
    return peer.resolveInvite(parseText(channel, args[0], 8192));
  });

  ipcMain.handle("peer:host-register-project", async (_event, ...args: unknown[]) => {
    const channel = "peer:host-register-project";
    const [sharedProjectId, localProjectId, name] = args;
    if (args.length !== 3) invalid(channel);
    await peer.registerHostedProject(
      parseText(channel, sharedProjectId, 80),
      projects.getProjectRoot(parseText(channel, localProjectId, 256)),
      typeof name === "string" ? name.slice(0, 120) : "",
    );
  });

  ipcMain.handle("peer:cloud-invite", (_event, ...args: unknown[]) => {
    const channel = "peer:cloud-invite";
    if (args.length !== 1) invalid(channel);
    return peer.cloudInvite(parseText(channel, args[0], 256));
  });

  // True for the owner's own shared copy of a folder on this computer.
  ipcMain.handle("peer:has-folder", async (_event, ...args: unknown[]) => {
    const channel = "peer:has-folder";
    if (args.length !== 1) invalid(channel);
    return (await peer.hostedProject(parseText(channel, args[0], 80))) !== null;
  });

  ipcMain.handle("peer:forget-shared-project", async (_event, ...args: unknown[]) => {
    const channel = "peer:forget-shared-project";
    if (args.length !== 1) invalid(channel);
    await peer.forgetHostedProject(parseText(channel, args[0], 80));
  });

  ipcMain.handle(
    "peer:cloud-save-project",
    async (event, ...args: unknown[]): Promise<SaveSharedProjectResult> => {
      const channel = "peer:cloud-save-project";
      if (args.length !== 2 && args.length !== 3) invalid(channel);
      const ask = args[2] !== false;
      const projectId = parseText(channel, args[0], 80);
      const rawFiles = args[1];
      if (!Array.isArray(rawFiles) || rawFiles.length > 5000) invalid(channel);
      const files = rawFiles.map((file: unknown) => {
        if (!isRecord(file) || typeof file.relativePath !== "string") invalid(channel);
        const record = file as Record<string, unknown>;
        const bytes =
          typeof record.base64 === "string"
            ? Buffer.from(record.base64, "base64")
            : typeof record.content === "string"
              ? Buffer.from(record.content, "utf8")
              : invalid(channel);
        return { relativePath: parseText(channel, record.relativePath, 512), bytes };
      });
      const hosted = await peer.hostedProject(projectId);
      if (!hosted) {
        throw new Error("This project was not shared from a folder on this computer.");
      }
      // A save the user asks for is confirmed natively. When sharing stops the
      // copy comes home without asking; either way it is only ever written
      // into the folder it was shared from, and nothing is deleted.
      const window = BrowserWindow.fromWebContents(event.sender);
      const options = {
        type: "question" as const,
        buttons: ["Save to Folder", "Cancel"],
        defaultId: 0,
        cancelId: 1,
        message: "Save the shared changes to your folder?",
        detail: `Files in ${hosted.localRoot} are replaced by the shared versions. Nothing is deleted.`,
      };
      if (ask) {
        const { response } = window
          ? await dialog.showMessageBox(window, options)
          : await dialog.showMessageBox(options);
        if (response !== 0) return { saved: false };
      }
      const result = await peer.saveFilesToHostedFolder(projectId, files);
      return {
        saved: true,
        folder: result.folder,
        written: result.written,
        project: projects.registerProject(result.folder),
      };
    },
  );

  // File → Export Shared Project: a local copy of a shared project, in a new
  // folder the person names. Works for guests too, unlike Save to my folder.
  ipcMain.handle(
    "peer:export-project",
    async (event, ...args: unknown[]): Promise<ExportSharedProjectResult> => {
      const channel = "peer:export-project";
      if (args.length !== 2) invalid(channel);
      const name = typeof args[0] === "string" ? args[0].slice(0, 200) : "";
      const files = parseFolderFiles(channel, args[1]);
      if (!files.length) throw new Error("This shared project has no files to export.");
      const window = BrowserWindow.fromWebContents(event.sender);
      const saveOptions = {
        title: "Export Shared Project",
        buttonLabel: "Export",
        message:
          "Choose where to save a copy of this project. A new folder is created.",
        nameFieldLabel: "Folder name:",
        defaultPath: path.join(app.getPath("documents"), exportFolderName(name)),
        properties: ["createDirectory" as const, "showOverwriteConfirmation" as const],
      };
      const choice = window
        ? await dialog.showSaveDialog(window, saveOptions)
        : await dialog.showSaveDialog(saveOptions);
      if (choice.canceled || !choice.filePath) return { exported: false };

      const result = await writeExportedProject(choice.filePath, files);
      const revealLabel =
        process.platform === "darwin"
          ? "Show in Finder"
          : process.platform === "win32"
            ? "Show in Explorer"
            : "Show Folder";
      const doneOptions = {
        type: "info" as const,
        buttons: ["Open in LatexDo", revealLabel, "Done"],
        defaultId: 0,
        cancelId: 2,
        message: `Exported ${result.written} file${result.written === 1 ? "" : "s"}.`,
        detail: `${result.folder}${
          result.skipped.length
            ? `\n\nLeft out ${result.skipped.length} file(s) with unsafe names: ${result.skipped
                .slice(0, 5)
                .join(", ")}${result.skipped.length > 5 ? ", …" : ""}`
            : ""
        }\n\nThis copy is yours: it is not shared, and edits to it stay on this computer.`,
      };
      const { response } = window
        ? await dialog.showMessageBox(window, doneOptions)
        : await dialog.showMessageBox(doneOptions);
      if (response === 1) shell.showItemInFolder(result.folder);
      return {
        exported: true,
        folder: result.folder,
        written: result.written,
        skipped: result.skipped.length,
        ...(response === 0 ? { project: projects.registerProject(result.folder) } : {}),
      };
    },
  );

  // Reopens the folder a hosted project was shared from, without copying.
  ipcMain.handle("peer:host-open-folder", async (_event, ...args: unknown[]) => {
    const channel = "peer:host-open-folder";
    if (args.length !== 1) invalid(channel);
    const hosted = await peer.hostedProject(parseText(channel, args[0], 80));
    if (!hosted || !(await stat(hosted.localRoot).catch(() => null))?.isDirectory()) {
      return null;
    }
    return projects.registerProject(hosted.localRoot);
  });

  ipcMain.handle(
    "peer:host-save-project",
    async (event, ...args: unknown[]): Promise<SaveSharedProjectResult> => {
      const channel = "peer:host-save-project";
      if (args.length !== 1 && args.length !== 2) invalid(channel);
      const ask = args[1] !== false;
      const projectId = parseText(channel, args[0], 80);
      const hosted = await peer.hostedProject(projectId);
      if (!hosted) {
        throw new Error("This project was not shared from a folder on this computer.");
      }
      // A save the user asks for is confirmed natively. When sharing stops the
      // copy comes home without asking; either way it is only ever written
      // into the folder it was shared from, and nothing is deleted.
      const window = BrowserWindow.fromWebContents(event.sender);
      const options = {
        type: "question" as const,
        buttons: ["Save to Folder", "Cancel"],
        defaultId: 0,
        cancelId: 1,
        message: "Save the shared changes to your folder?",
        detail: `Files in ${hosted.localRoot} are replaced by the shared versions. Nothing is deleted.`,
      };
      if (ask) {
        const { response } = window
          ? await dialog.showMessageBox(window, options)
          : await dialog.showMessageBox(options);
        if (response !== 0) return { saved: false };
      }
      const result = await peer.saveHostedProject(projectId);
      return {
        saved: true,
        folder: result.folder,
        written: result.written,
        project: projects.registerProject(result.folder),
      };
    },
  );
}
