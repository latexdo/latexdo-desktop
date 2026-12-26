import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultSettings, monacoThemeFor } from "../settings/settings";
import {
  accessibilityGroups,
  accessibilityOptions,
  type AccessibilitySettings,
} from "./accessibility";
import { SetupAccessibilityStep } from "./SetupAccessibilityStep";

const speech = { cancel: vi.fn(), speak: vi.fn(), getVoices: vi.fn(() => []) };
class Utterance {
  lang = "";
  onend?: () => void;
  onerror?: () => void;
  constructor(public text: string) {}
}

function Page({ onChange = vi.fn() }) {
  const [settings, setSettings] = useState<AccessibilitySettings>(defaultSettings);
  return (
    <SetupAccessibilityStep
      settings={settings}
      onChange={(key, on) => {
        onChange(key, on);
        setSettings((current) => ({ ...current, [key]: on }));
      }}
    />
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("speechSynthesis", speech);
  vi.stubGlobal("SpeechSynthesisUtterance", Utterance);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(window, "latexdo");
});

const openGroup = (label: string) =>
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${label}`) }));
const goBack = () =>
  fireEvent.click(screen.getByRole("button", { name: "Accessibility" }));

describe("Accessibility", () => {
  it("starts with everything off and turns each choice on by itself", () => {
    const onChange = vi.fn();
    render(<Page onChange={onChange} />);
    expect(screen.queryByRole("checkbox")).toBeNull();
    for (const { id, label: groupLabel } of accessibilityGroups) {
      openGroup(groupLabel);
      const options = accessibilityOptions.filter(({ group }) => group === id);
      expect(screen.getAllByRole("checkbox")).toHaveLength(options.length);
      for (const { key, label } of options) {
        const box = screen.getByRole("checkbox", { name: new RegExp(`^${label}`) });
        expect(box).not.toBeChecked();
        fireEvent.click(box);
        expect(box).toBeChecked();
        expect(onChange).toHaveBeenLastCalledWith(key, true);
      }
      goBack();
      expect(
        screen.getByRole("button", { name: new RegExp(`^${groupLabel}`) }),
      ).toHaveTextContent(`${options.length} on`);
    }
    expect(onChange).toHaveBeenCalledTimes(accessibilityOptions.length);
  });

  it("keeps the keyboard where it was when a group opens and closes", () => {
    render(<Page />);
    openGroup("Motor");
    expect(screen.getByRole("button", { name: "Accessibility" })).toHaveFocus();
    goBack();
    expect(screen.getByRole("button", { name: /^Motor/ })).toHaveFocus();
  });

  it("reads the page that is open, and stops when asked or left", () => {
    const { unmount } = render(<Page />);
    const read = () => {
      speech.speak.mockClear();
      fireEvent.click(screen.getByRole("button", { name: "Read this page to me" }));
      return speech.speak.mock.calls.map(([part]) => part.text).join(" ");
    };
    const overview = read();
    for (const { label } of accessibilityGroups) expect(overview).toContain(label);
    fireEvent.click(screen.getByRole("button", { name: "Stop reading" }));
    read();
    openGroup("Motor");
    const motor = read();
    expect(motor).toContain("Bigger buttons.");
    expect(motor).toContain("microphone");
    expect(motor).not.toContain("Larger text");
    speech.cancel.mockClear();
    unmount();
    expect(speech.cancel).toHaveBeenCalled();
  });

  it("offers no reading button without a voice, and no text size in a browser", () => {
    vi.stubGlobal("speechSynthesis", undefined);
    Object.assign(window, { latexdo: { runtime: "browser" } });
    render(<Page />);
    expect(screen.queryByRole("button", { name: "Read this page to me" })).toBeNull();
    openGroup("Vision");
    expect(screen.queryByRole("checkbox", { name: /^Larger text/ })).toBeNull();
    expect(screen.getByRole("checkbox", { name: /^Strong contrast/ })).toBeVisible();
  });

  it("gives the editor a high-contrast theme that follows light and dark", () => {
    expect(monacoThemeFor("sepia", "light", true)).toBe("hc-light");
    expect(monacoThemeFor("sepia", "dark", true)).toBe("hc-black");
    expect(monacoThemeFor("sepia", "light")).toBe("latexdo-light-sepia");
  });
});
