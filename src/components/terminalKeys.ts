export type TerminalPlatform = "mac" | "windows" | "linux";
export type TerminalKeyAction = "clear" | "copy" | "paste";

export function terminalPlatform(platform = navigator.platform): TerminalPlatform {
  const name = platform.toLowerCase();
  if (name.startsWith("win")) return "windows";
  return name.includes("linux") ? "linux" : "mac";
}

type Key = Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey">;

/**
 * The shortcuts the terminal handles itself, as other terminals of the same
 * system do. Everything else goes to the shell.
 */
export function terminalKeyAction(
  event: Key,
  platform: TerminalPlatform,
  hasSelection: boolean,
): TerminalKeyAction | null {
  const key = event.key.toLowerCase();
  if (platform === "mac") {
    return key === "k" && (event.metaKey || event.ctrlKey) ? "clear" : null;
  }
  if (!event.ctrlKey || event.altKey || event.metaKey) return null;
  if (event.shiftKey) {
    // Never sent on: without a selection it would reach the shell as Ctrl+C.
    return key === "c" ? "copy" : key === "v" ? "paste" : null;
  }
  if (platform === "windows") {
    if (key === "k") return "clear";
    if (key === "v") return "paste";
    if (key === "c" && hasSelection) return "copy";
  }
  return null;
}
