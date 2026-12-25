// The windows' side of paperTools.ts.

import type { IpcMain } from "electron";
import { Http } from "./library/http.js";
import {
  checkLinks,
  maxCheckedLinks,
  readPaperText,
  readWebText,
  type LinkReport,
  type WebText,
} from "./paperTools.js";

interface Dependencies {
  ipcMain: Pick<IpcMain, "handle">;
  appVersion: string;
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

export function registerPaperToolsIpc({ ipcMain, appVersion }: Dependencies): void {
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
}
