// @vitest-environment node
import { expect, it, vi } from "vitest";
import { registerPaperToolsIpc } from "./paperToolsIpc.js";

it("offers reading and link checks, and refuses what is not a list of addresses", async () => {
  const handlers = new Map<string, (...args: unknown[]) => Promise<unknown>>();
  registerPaperToolsIpc({
    ipcMain: {
      handle: (channel: string, handler: unknown) =>
        void handlers.set(channel, handler as never),
    },
    appVersion: "1",
  });
  expect([...handlers.keys()]).toEqual([
    "paper-tools:paper-text",
    "paper-tools:web-text",
    "paper-tools:check-links",
  ]);
  await expect(handlers.get("paper-tools:check-links")!({}, "x")).rejects.toThrow(
    "valid",
  );
});
