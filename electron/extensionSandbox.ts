// The page extensions run in. Nothing of LatexDo is reachable from it.

import { session, WebContentsView } from "electron";
import { extensionTimeLimitMs, type ExtensionPaper } from "./extensions.js";

// The extension itself runs in a worker, which cannot navigate or open windows.
const page = `<!doctype html><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' blob:; worker-src blob:">
<script>
const workerCode = \`onmessage = async ({ data }) => {
  try {
    const extension = await import(data.module);
    postMessage({ answer: JSON.stringify((await extension.default(data.paper, data.options)) ?? null) });
  } catch (error) {
    postMessage({ error: String(error?.message ?? error) });
  }
};\`;
const blob = (text) => URL.createObjectURL(new Blob([text], { type: "text/javascript" }));
globalThis.run = ({ code, paper, options }) => new Promise((resolve) => {
  const worker = new Worker(blob(workerCode));
  worker.onmessage = ({ data }) => resolve(data);
  worker.onerror = ({ message }) => resolve({ error: message || "It could not start." });
  worker.postMessage({ module: blob(code), paper, options });
});
</script>`;

export async function runInSandbox(
  code: string,
  paper: ExtensionPaper,
  options: Record<string, string | boolean>,
  timeLimitMs = extensionTimeLimitMs,
): Promise<unknown> {
  // Not "persist:": kept in memory, and apart from LatexDo's own session.
  const apart = session.fromPartition("extensions");
  apart.webRequest.onBeforeRequest(({ url }, answer) =>
    answer({ cancel: !/^(?:data|blob):/.test(url) }),
  );
  apart.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
  const { webContents } = new WebContentsView({
    webPreferences: {
      session: apart,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  let timer: NodeJS.Timeout | undefined;
  try {
    const result = await Promise.race([
      (async () => {
        await webContents.loadURL(
          `data:text/html;charset=utf-8,${encodeURIComponent(page)}`,
        );
        return (await webContents.executeJavaScript(
          `run(${JSON.stringify({ code, paper, options })})`,
        )) as { answer?: string; error?: string };
      })(),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(
          () => reject(new Error("The extension took too long and was stopped.")),
          timeLimitMs,
        );
      }),
    ]);
    if (typeof result.answer !== "string")
      throw new Error(`The extension stopped: ${String(result.error).slice(0, 300)}`);
    return JSON.parse(result.answer) as unknown;
  } finally {
    clearTimeout(timer);
    webContents.close();
  }
}
