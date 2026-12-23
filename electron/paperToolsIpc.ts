// The windows' side of paperTools.ts and hotcrp.ts.

import { createHash } from "node:crypto";
import { BrowserWindow, dialog, type IpcMain, type IpcMainInvokeEvent } from "electron";
import {
  deleteCredential,
  getCredential,
  hasCredential,
  setCredential,
} from "./ai/secretStorage.js";
import {
  hotcrpPid,
  hotcrpSite,
  readHotcrpPaper,
  uploadHotcrpPdf,
  type HotcrpField,
  type HotcrpPaper,
  type HotcrpResult,
} from "./hotcrp.js";
import { Http } from "./library/http.js";
import {
  checkLinks,
  maxCheckedLinks,
  readPaperText,
  readWebText,
  type LinkReport,
  type WebText,
} from "./paperTools.js";

export interface HotcrpCheck extends HotcrpResult {
  paper: HotcrpPaper;
}
export type HotcrpUpload =
  | { status: "cancelled" }
  | ({ status: "uploaded" | "refused" } & HotcrpResult);

interface Dependencies {
  ipcMain: Pick<IpcMain, "handle">;
  appVersion: string;
  fetch?: typeof fetch;
}

function urlList(value: unknown, max: number): string[] {
  if (
    !Array.isArray(value) ||
    value.length > max ||
    value.some((url) => typeof url !== "string" || url.length > 4096)
  )
    throw new Error("That request is not valid.");
  return value as string[];
}

const credentialFor = (site: string) =>
  `hotcrp.${createHash("sha256").update(site).digest("hex").slice(0, 32)}`;

function target(rawSite: unknown, rawPid: unknown, rawField: unknown) {
  if (rawField !== "submission" && rawField !== "final") {
    throw new Error("That request is not valid.");
  }
  return {
    site: hotcrpSite(rawSite),
    pid: hotcrpPid(rawPid),
    field: rawField as HotcrpField,
  };
}

async function tokenFor(site: string): Promise<string> {
  const token = await getCredential(credentialFor(site));
  if (!token) throw new Error("Save your API token for this site first.");
  return token;
}

function pdfBytes(value: unknown): Uint8Array {
  if (!(value instanceof Uint8Array)) {
    throw new Error("Compile the paper first: there is no PDF to upload.");
  }
  return value;
}

async function confirmUpload(
  event: IpcMainInvokeEvent,
  site: string,
  paper: HotcrpPaper,
  field: HotcrpField,
  pdf: Uint8Array,
  warnings: HotcrpResult["messages"],
): Promise<boolean> {
  const options = {
    type: "warning" as const,
    buttons: ["Upload", "Cancel"],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
    title: "Upload a New Version",
    message: `Replace the PDF of submission #${paper.pid}?`,
    detail:
      `${paper.title || "(no title)"}\n${site}\n\n` +
      `The ${field === "final" ? "final version" : "submission"} is replaced by the PDF you just compiled (${(pdf.byteLength / 1024 / 1024).toFixed(1)} MB). Its title, authors and other fields stay as they are.` +
      (warnings.length
        ? `\n\nThe site warns:\n${warnings.map(({ text }) => `- ${text}`).join("\n")}`
        : ""),
  } satisfies Electron.MessageBoxOptions;
  const window = BrowserWindow.fromWebContents(event.sender);
  const { response } = window
    ? await dialog.showMessageBox(window, options)
    : await dialog.showMessageBox(options);
  return response === 0;
}

export function registerPaperToolsIpc({
  ipcMain,
  appVersion,
  fetch: fetcher = fetch,
}: Dependencies): void {
  // A plain product name: no personal details travel with requests.
  const http = new Http({ userAgent: `LatexDo/${appVersion} (+https://latexdo.org)` });

  ipcMain.handle(
    "paper-tools:paper-text",
    async (_event, urls: unknown): Promise<WebText | null> =>
      await readPaperText(http, urlList(urls, 8)),
  );
  ipcMain.handle(
    "paper-tools:web-text",
    async (_event, url: unknown): Promise<WebText> => await readWebText(http, url),
  );
  ipcMain.handle(
    "paper-tools:check-links",
    async (_event, urls: unknown): Promise<LinkReport[]> =>
      await checkLinks(http, urlList(urls, maxCheckedLinks)),
  );

  ipcMain.handle(
    "hotcrp:has-token",
    async (_event, site: unknown): Promise<boolean> =>
      await hasCredential(credentialFor(hotcrpSite(site))),
  );
  ipcMain.handle(
    "hotcrp:save-token",
    async (_event, rawSite: unknown, rawToken: unknown): Promise<void> => {
      const id = credentialFor(hotcrpSite(rawSite));
      if (rawToken === null) return await deleteCredential(id);
      const token = typeof rawToken === "string" ? rawToken.trim() : "";
      if (!/^[\w.~+/=-]{8,500}$/.test(token)) {
        throw new Error("That does not look like a HotCRP API token.");
      }
      await setCredential(id, token);
    },
  );
  ipcMain.handle(
    "hotcrp:check",
    async (
      _event,
      rawSite: unknown,
      rawPid: unknown,
      rawField: unknown,
      rawPdf: unknown,
    ): Promise<HotcrpCheck> => {
      const { site, pid, field } = target(rawSite, rawPid, rawField);
      const pdf = pdfBytes(rawPdf);
      const token = await tokenFor(site);
      const paper = await readHotcrpPaper(fetcher, site, pid, token);
      return {
        paper,
        ...(await uploadHotcrpPdf(fetcher, site, token, paper, field, pdf, true)),
      };
    },
  );
  ipcMain.handle(
    "hotcrp:upload",
    async (
      event,
      rawSite: unknown,
      rawPid: unknown,
      rawField: unknown,
      rawPdf: unknown,
    ): Promise<HotcrpUpload> => {
      const { site, pid, field } = target(rawSite, rawPid, rawField);
      const pdf = pdfBytes(rawPdf);
      const token = await tokenFor(site);
      // Read again here, so what the person confirms is what is replaced.
      const paper = await readHotcrpPaper(fetcher, site, pid, token);
      const trial = await uploadHotcrpPdf(
        fetcher,
        site,
        token,
        paper,
        field,
        pdf,
        true,
      );
      if (!trial.accepted) return { status: "refused", ...trial };
      const warnings = trial.messages.filter(({ level }) => level !== "note");
      if (!(await confirmUpload(event, site, paper, field, pdf, warnings))) {
        return { status: "cancelled" };
      }
      const result = await uploadHotcrpPdf(
        fetcher,
        site,
        token,
        paper,
        field,
        pdf,
        false,
      );
      return { status: result.accepted ? "uploaded" : "refused", ...result };
    },
  );
}
