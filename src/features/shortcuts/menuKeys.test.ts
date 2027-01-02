import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  leaveMenuKeysToMenu,
  menuCommandForKey,
  menuOwnsKeys,
  refreshMenuKeys,
} from "./menuKeys";

const menu = [
  { id: "file.save", accelerator: "CmdOrCtrl+S" },
  { id: "File/New Window", accelerator: "CmdOrCtrl+Shift+N" },
  { id: "File/PDF", accelerator: "CmdOrCtrl+Alt+P" },
  { id: "edit.find", accelerator: "CmdOrCtrl+F" },
  { id: "view.toggleSidebar", accelerator: "CmdOrCtrl+B" },
  { id: "go.file", accelerator: "CmdOrCtrl+P" },
  { id: "file.saveAll", accelerator: "" },
  { accelerator: "CmdOrCtrl+D" },
];

function setPlatform(platform: string) {
  vi.spyOn(window.navigator, "platform", "get").mockReturnValue(platform);
}

function press(target: Element | Window, init: KeyboardEventInit) {
  const event = new KeyboardEvent("keydown", {
    bubbles: true,
    cancelable: true,
    ...init,
  });
  target.dispatchEvent(event);
  return event;
}

describe("menu keys", () => {
  const getMenuShortcuts = vi.fn();
  let stop: () => void = () => undefined;
  const seen = vi.fn();

  beforeEach(() => {
    setPlatform("MacIntel");
    getMenuShortcuts.mockResolvedValue(menu);
    window.latexdo = { getMenuShortcuts } as never;
    document.body.innerHTML =
      '<div class="monaco-editor"><textarea></textarea></div><div class="xterm"><textarea></textarea></div><input>';
    document.body.addEventListener("keydown", seen);
  });
  afterEach(() => {
    stop();
    document.body.removeEventListener("keydown", seen);
    seen.mockReset();
    vi.restoreAllMocks();
  });

  async function start() {
    stop = leaveMenuKeysToMenu();
    await vi.waitFor(() => expect(menuOwnsKeys()).toBe(true));
  }

  it("keeps the menu's keys from the page without cancelling them", async () => {
    await start();
    const editor = document.querySelector(".monaco-editor textarea")!;
    for (const init of [
      { key: "s", code: "KeyS", metaKey: true },
      { key: "N", code: "KeyN", metaKey: true, shiftKey: true },
      { key: "π", code: "KeyP", metaKey: true, altKey: true },
    ]) {
      expect(press(editor, init).defaultPrevented).toBe(false);
    }
    expect(seen).not.toHaveBeenCalled();
  });

  it("leaves other keys, Find, and Bold in the editor to the page", async () => {
    await start();
    const editor = document.querySelector(".monaco-editor textarea")!;
    press(editor, { key: "a", code: "KeyA" });
    press(editor, { key: "f", code: "KeyF", metaKey: true });
    press(editor, { key: "b", code: "KeyB", metaKey: true });
    press(editor, { key: "d", code: "KeyD", metaKey: true });
    expect(seen).toHaveBeenCalledTimes(4);
    press(document.querySelector("input")!, { key: "b", code: "KeyB", metaKey: true });
    expect(seen).toHaveBeenCalledTimes(4);
  });

  it("leaves Ctrl keys to a shell on Windows", async () => {
    setPlatform("Win32");
    await start();
    const init = { key: "p", code: "KeyP", ctrlKey: true };
    press(document.querySelector(".xterm textarea")!, init);
    expect(seen).toHaveBeenCalledTimes(1);
    press(document.querySelector("input")!, init);
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it("follows a key the user changed, and survives a failed read", async () => {
    await start();
    const key = { key: "S", code: "KeyS", metaKey: true, shiftKey: true };
    expect(menuCommandForKey(new KeyboardEvent("keydown", key))).toBeNull();
    getMenuShortcuts.mockResolvedValue([
      { id: "file.saveAll", accelerator: "CmdOrCtrl+Shift+S" },
    ]);
    await refreshMenuKeys();
    expect(menuCommandForKey(new KeyboardEvent("keydown", key))).toBe("file.saveAll");
    getMenuShortcuts.mockRejectedValue(new Error("gone"));
    await refreshMenuKeys();
    expect(menuCommandForKey(new KeyboardEvent("keydown", key))).toBe("file.saveAll");
  });

  it("leaves everything to the page in the browser version", async () => {
    getMenuShortcuts.mockResolvedValue([]);
    await refreshMenuKeys();
    expect(menuOwnsKeys()).toBe(false);
  });
});
