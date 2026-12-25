import { expect, it } from "vitest";
import { terminalKeyAction, terminalPlatform } from "./terminalKeys";

const press = (keys: string) => {
  const parts = keys.split("+");
  return {
    key: parts.at(-1)!,
    ctrlKey: parts.includes("Ctrl"),
    shiftKey: parts.includes("Shift"),
    altKey: parts.includes("Alt"),
    metaKey: parts.includes("Meta"),
  };
};

it.each([
  ["MacIntel", "mac"],
  ["Win32", "windows"],
  ["Linux x86_64", "linux"],
])("recognises %s", (name, platform) => {
  expect(terminalPlatform(name)).toBe(platform);
});

it.each([
  ["mac", "Meta+k", false, "clear"],
  ["mac", "Ctrl+k", false, "clear"],
  ["mac", "Ctrl+c", true, null],
  ["windows", "Ctrl+k", false, "clear"],
  ["windows", "Ctrl+c", false, null],
  ["windows", "Ctrl+c", true, "copy"],
  ["windows", "Ctrl+v", false, "paste"],
  ["windows", "Ctrl+Shift+V", false, "paste"],
  ["windows", "Ctrl+Alt+v", false, null],
  ["windows", "Ctrl+a", false, null],
  ["windows", "v", false, null],
  // The shell's own keys on Linux: delete to the end, stop, type literally.
  ["linux", "Ctrl+k", false, null],
  ["linux", "Ctrl+c", true, null],
  ["linux", "Ctrl+v", false, null],
  ["linux", "Ctrl+Shift+C", true, "copy"],
  ["linux", "Ctrl+Shift+C", false, "copy"],
  ["linux", "Ctrl+Shift+V", false, "paste"],
  ["linux", "Ctrl+Shift+T", false, null],
] as const)(
  "on %s, %s with selection %s does %s",
  (platform, keys, selected, action) => {
    expect(terminalKeyAction(press(keys), platform, selected)).toBe(action);
  },
);
