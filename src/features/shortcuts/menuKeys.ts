import {
  acceleratorFromInput,
  acceleratorSignature,
} from "../../../electron/menuShortcuts";

/**
 * The application menu owns its shortcuts, but the page sees every key press
 * first and the menu only gets what the page leaves alone. This keeps the page
 * (and Monaco, which binds many of the same keys) away from the menu's keys,
 * so every shortcut in the menu, including one the user chose, really runs.
 */
const commandsByKey = new Map<string, string>();

function isMacKeyboard(): boolean {
  return /mac/i.test(window.navigator.platform);
}

/** Reads the menu's current keys. Call again after the user changes one. */
export async function refreshMenuKeys(): Promise<void> {
  let shortcuts;
  try {
    shortcuts = await window.latexdo.getMenuShortcuts();
  } catch {
    // Keep what is known when the menu cannot be read.
    return;
  }
  commandsByKey.clear();
  const mac = isMacKeyboard();
  for (const { id, accelerator } of shortcuts) {
    if (!id || !accelerator) continue;
    const signature = acceleratorSignature(accelerator, mac);
    if (signature) commandsByKey.set(signature, id);
  }
}

/** False in the browser version, which has no menu: the page handles the keys. */
export function menuOwnsKeys(): boolean {
  return commandsByKey.size > 0;
}

/** The menu command this key press stands for, or null. */
export function menuCommandForKey(event: KeyboardEvent): string | null {
  const mac = isMacKeyboard();
  const accelerator = acceleratorFromInput(
    {
      type: event.type,
      code: event.code,
      key: event.key,
      shift: event.shiftKey,
      control: event.ctrlKey,
      alt: event.altKey,
      meta: event.metaKey,
    },
    mac,
  );
  const signature = accelerator ? acceleratorSignature(accelerator, mac) : null;
  return signature ? (commandsByKey.get(signature) ?? null) : null;
}

/** Whether the page has its own meaning for a menu key at this place. */
function pageKeepsKey(command: string, target: EventTarget | null): boolean {
  // Settings has its own search field for these keys; elsewhere the find panel
  // opens with the selected text.
  if (command === "edit.find") return true;
  if (!(target instanceof Element)) return false;
  // Shells use Ctrl+letter themselves. On a Mac the menu's keys use Cmd.
  if (!isMacKeyboard() && target.closest(".xterm")) return true;
  // Cmd/Ctrl+B is Bold while writing.
  return (
    command === "view.toggleSidebar" &&
    Boolean(target.closest(".monaco-editor, [data-visual-editor]"))
  );
}

/** Leaves the menu's keys to the menu. Returns the function that stops it. */
export function leaveMenuKeysToMenu(): () => void {
  const refresh = () => void refreshMenuKeys();
  const onKeyDown = (event: KeyboardEvent) => {
    const command = menuCommandForKey(event);
    // Not preventDefault: that would keep the key from the menu as well.
    if (command && !pageKeepsKey(command, event.target)) event.stopPropagation();
  };
  refresh();
  window.addEventListener("keydown", onKeyDown, true);
  // Another window may have changed a shortcut.
  window.addEventListener("focus", refresh);
  return () => {
    window.removeEventListener("keydown", onKeyDown, true);
    window.removeEventListener("focus", refresh);
  };
}
