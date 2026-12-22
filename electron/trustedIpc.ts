import { ipcMain as electronIpcMain } from "electron";
import type { IpcMain, IpcMainEvent, IpcMainInvokeEvent, WebContents } from "electron";

const trustedRenderers = new WeakMap<WebContents, string>();

export function trustIpcRenderer(contents: WebContents, entryUrl: string): void {
  trustedRenderers.set(contents, entryUrl);
}

function trustedSender(event: IpcMainEvent | IpcMainInvokeEvent): boolean {
  const expected = trustedRenderers.get(event.sender);
  if (
    !expected ||
    !event.senderFrame ||
    event.sender.isDestroyed() ||
    event.senderFrame !== event.sender.mainFrame
  )
    return false;
  try {
    const actualUrl = new URL(event.senderFrame.url);
    const expectedUrl = new URL(expected);
    // Custom Electron schemes have opaque origins, so compare their components.
    return (
      actualUrl.protocol === expectedUrl.protocol &&
      actualUrl.host === expectedUrl.host &&
      actualUrl.pathname === expectedUrl.pathname &&
      !actualUrl.username &&
      !actualUrl.password
    );
  } catch {
    return false;
  }
}

/**
 * A mistake in LatexDo's code, as opposed to a problem it explains to the
 * person ("That file is gone"). The window shows both as a failed action, so
 * without this a bug in the main process would pass for an ordinary error.
 */
export function isProgrammingError(error: unknown): boolean {
  if (
    !(error instanceof TypeError) &&
    !(error instanceof ReferenceError) &&
    !(error instanceof RangeError)
  )
    return false;
  // The network and what someone typed also surface as a TypeError.
  const code = (error as Error & { code?: unknown }).code;
  return code !== "ERR_INVALID_URL" && !/fetch failed|Invalid URL/i.test(error.message);
}

let reportBug: (channel: string, error: unknown) => void = () => undefined;

/** Where programming errors in request handlers are recorded. */
export function onRequestBug(listener: typeof reportBug): void {
  reportBug = listener;
}

function rethrow(channel: string, error: unknown): never {
  if (isProgrammingError(error)) reportBug(channel, error);
  throw error;
}

export const ipcMain = {
  handle(channel: string, listener: Parameters<IpcMain["handle"]>[1]): void {
    electronIpcMain.handle(channel, (event, ...args) => {
      if (!trustedSender(event)) throw new Error("Untrusted IPC sender.");
      let result: unknown;
      try {
        result = listener(event, ...args);
      } catch (error) {
        rethrow(channel, error);
      }
      return result instanceof Promise
        ? result.catch((error: unknown) => rethrow(channel, error))
        : result;
    });
  },
  on(channel: string, listener: Parameters<IpcMain["on"]>[1]): void {
    electronIpcMain.on(channel, (event, ...args) => {
      if (trustedSender(event)) listener(event, ...args);
    });
  },
};
