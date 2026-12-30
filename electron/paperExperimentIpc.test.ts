import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PaperExperiment } from "./paperExperiment.js";
import {
  cancelAllPaperExperiments,
  registerPaperExperimentIpc,
} from "./paperExperimentIpc.js";

const { showMessageBox, showOpenDialog, downloadPdf } = vi.hoisted(() => ({
  showMessageBox: vi.fn(),
  showOpenDialog: vi.fn(),
  downloadPdf: vi.fn(),
}));
vi.mock("electron", () => ({
  BrowserWindow: { fromWebContents: () => null },
  dialog: { showMessageBox, showOpenDialog },
}));
vi.mock("./library/http.js", () => ({
  Http: class {
    downloadPdf = downloadPdf;
  },
}));
vi.mock("./paperExperiment.js", async (original) => ({
  ...(await original<typeof import("./paperExperiment.js")>()),
  readPaper: async () => ({ text: "paper", repositories: [] }),
}));

type Handler = (event: unknown, ...args: unknown[]) => Promise<never>;
const handlers = new Map<string, Handler>();
const listeners = new Map<string, () => void>();
const sender = {
  isDestroyed: () => false,
  send: vi.fn(),
  once: (name: string, run: () => void) => listeners.set(name, run),
  on: (name: string, run: () => void) => listeners.set(name, run),
};
const invoke = (channel: string, ...args: unknown[]) =>
  handlers.get(`experiment:${channel}`)!({ sender }, ...args) as Promise<unknown>;
const plan = { dockerfile: "FROM a\n".padEnd(8) + "RUN b\n".repeat(40), command: "go" };
let root: string;

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "latexdo-experiment-ipc-"));
  vi.clearAllMocks();
  registerPaperExperimentIpc({
    ipcMain: {
      handle: (channel: string, handler: unknown) =>
        void handlers.set(channel, handler as Handler),
    },
    workspaceRoot: () => root,
    appVersion: "1",
  });
  downloadPdf.mockImplementation(async (_url: string, target: string) => {
    const { writeFile } = await import("node:fs/promises");
    await writeFile(target, "%PDF-");
  });
});
afterEach(async () => {
  vi.restoreAllMocks();
  await rm(root, { recursive: true, force: true });
});

it("gets a paper from arXiv, or a file, and nothing else", async () => {
  await expect(invoke("open-paper", "https://example.org/a.pdf")).rejects.toThrow(
    "arXiv",
  );
  expect(downloadPdf).not.toHaveBeenCalled();
  expect(
    await invoke("open-paper", "https://arxiv.org/abs/1902.07153v2"),
  ).toMatchObject({
    fileName: "arXiv 1902.07153",
    text: "paper",
  });
  expect(downloadPdf.mock.calls[0]![0]).toBe("https://arxiv.org/pdf/1902.07153");
  showOpenDialog.mockResolvedValueOnce({ canceled: true, filePaths: [] });
  expect(await invoke("open-paper", null)).toBeNull();
});

it("takes a PDF that is open in the window already", async () => {
  expect(await invoke("use-paper", "mine.pdf", new Uint8Array([1, 2]))).toMatchObject({
    fileName: "mine.pdf",
    text: "paper",
  });
  expect(downloadPdf).not.toHaveBeenCalled();
  for (const data of [new Uint8Array(), "/etc/passwd", null])
    await expect(invoke("use-paper", "mine.pdf", data)).rejects.toThrow("PDF");
});

it("asks before running, and again once the corrections are used up", async () => {
  const run = vi
    .spyOn(PaperExperiment.prototype, "run")
    .mockResolvedValue({ status: "done", output: "" });
  const { paperId } = (await invoke("open-paper", "1902.07153")) as { paperId: string };
  await expect(invoke("run", "other", plan, false)).rejects.toThrow("again");

  showMessageBox.mockResolvedValue({ response: 1 });
  // Calling the first run a correction does not avoid the question.
  expect(await invoke("run", paperId, plan, true)).toEqual({ status: "cancelled" });
  expect(run).not.toHaveBeenCalled();
  expect(showMessageBox.mock.calls[0]![0].detail).toContain("more lines");

  showMessageBox.mockResolvedValue({ response: 0 });
  await invoke("run", paperId, plan, false);
  for (let correction = 0; correction < 3; correction += 1) {
    await invoke("run", paperId, plan, true);
  }
  expect(showMessageBox).toHaveBeenCalledTimes(2);
  await invoke("run", paperId, plan, true);
  expect(showMessageBox).toHaveBeenCalledTimes(3);
  await expect(
    invoke("run", paperId, { ...plan, command: "a\nb" }, true),
  ).rejects.toThrow("one-line");
});

it("stops everything when the window goes away", async () => {
  const dispose = vi.spyOn(PaperExperiment.prototype, "dispose");
  const cancel = vi.spyOn(PaperExperiment.prototype, "cancel");
  await invoke("open-paper", "1902.07153");
  cancelAllPaperExperiments();
  expect(cancel).toHaveBeenCalled();
  listeners.get("did-navigate")!();
  expect(dispose).toHaveBeenCalled();
  expect(await invoke("cancel")).toBe(false);
});
