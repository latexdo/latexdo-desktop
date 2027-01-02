// What the window may ask of extensions. It names one by its id; the code comes
// from the catalog, and what is saved or applied from the last run.

import { BrowserWindow, dialog } from "electron";
import { readFile, writeFile } from "node:fs/promises";
import {
  createExtensionStore,
  describeRun,
  packDownload,
  readAnswer,
  readPaperFolder,
  type ExtensionAnswer,
  type ExtensionPaper,
} from "./extensions.js";
import { runInSandbox } from "./extensionSandbox.js";
import { ipcMain } from "./trustedIpc.js";

interface LastRun {
  projectId: string;
  answer: ExtensionAnswer;
  paper: ExtensionPaper;
  places: ReadonlyMap<string, string>;
}

export function registerExtensionsIpc(host: {
  copyPath: () => string;
  fetchCatalog: () => Promise<unknown>;
  projectRoot: (projectId: string) => string;
  /** The file inside the paper, or an error when it is not inside. */
  resolvePath: (root: string, relativePath: string) => Promise<string>;
  write: (place: string, text: string) => Promise<void>;
}): void {
  const store = createExtensionStore(host);
  const lastRuns = new WeakMap<object, LastRun>();
  const text = (value: unknown): string => {
    if (typeof value !== "string" || !value || value.length > 1_000)
      throw new Error("Invalid request to an extension.");
    return value;
  };
  const lastRun = (sender: object, projectId: unknown): LastRun => {
    const last = lastRuns.get(sender);
    if (!last || last.projectId !== projectId) throw new Error("Run it again first.");
    return last;
  };

  ipcMain.handle("extensions:get-catalog", () => store.list());

  ipcMain.handle("extensions:files", async (_event, projectId, main) => {
    const root = host.projectRoot(text(projectId));
    return (await readPaperFolder(root, text(main))).paper.files.map(
      (file) => file.path,
    );
  });

  ipcMain.handle("extensions:run", async (event, projectId, id, main, options) => {
    const project = text(projectId);
    const chosen = Object.fromEntries(
      Object.entries((options ?? {}) as Record<string, unknown>).filter(
        (entry): entry is [string, string | boolean] =>
          typeof entry[1] === "boolean" ||
          (typeof entry[1] === "string" && entry[1].length < 10_000),
      ),
    );
    const extension = await store.get(text(id));
    const { paper, places } = await readPaperFolder(
      host.projectRoot(project),
      text(main),
    );
    const answer = readAnswer(await runInSandbox(extension.code, paper, chosen), paper);
    lastRuns.set(event.sender, { projectId: project, answer, paper, places });
    return describeRun(answer, paper);
  });

  ipcMain.handle("extensions:apply", async (event, projectId) => {
    const { answer, paper } = lastRun(event.sender, projectId);
    const root = host.projectRoot(text(projectId));
    const seen = new Map(paper.files.map((file) => [file.path, file.text]));
    const writes = await Promise.all(
      Object.entries(answer.edits).map(async ([name, after]) => {
        const place = await host.resolvePath(root, name);
        const now = await readFile(place, "utf8").catch(() => undefined);
        if (now !== seen.get(name))
          throw new Error(`${name} has changed since. Run it again.`);
        return { place, after };
      }),
    );
    for (const { place, after } of writes) await host.write(place, after);
    lastRuns.delete(event.sender);
    return Object.keys(answer.edits);
  });

  ipcMain.handle("extensions:save", async (event, projectId) => {
    const { answer, places } = lastRun(event.sender, projectId);
    if (!answer.download) return null;
    const window = BrowserWindow.fromWebContents(event.sender);
    const question = { defaultPath: answer.download.name };
    const { canceled, filePath } = window
      ? await dialog.showSaveDialog(window, question)
      : await dialog.showSaveDialog(question);
    if (canceled || !filePath) return null;
    await writeFile(filePath, await packDownload(answer.download, places));
    return filePath;
  });
}
