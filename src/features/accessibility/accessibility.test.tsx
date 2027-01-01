import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultSettings, monacoThemeFor } from "../settings/settings";
import { accessibilityOptions, type AccessibilitySettings } from "./accessibility";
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

describe("Accessibility", () => {
  it("starts with everything off and turns each choice on by itself", () => {
    const onChange = vi.fn();
    render(<Page onChange={onChange} />);
    expect(screen.getAllByRole("checkbox")).toHaveLength(accessibilityOptions.length);
    for (const { key, label, description } of accessibilityOptions) {
      // In few words to look at, and in full for a screen reader.
      const box = screen.getByRole("checkbox", { name: label });
      expect(box).toHaveAttribute("aria-description", description);
      expect(screen.queryByText(description)).toBeNull();
      expect(box).not.toBeChecked();
      fireEvent.click(box);
      expect(box).toBeChecked();
      expect(onChange).toHaveBeenLastCalledWith(key, true);
    }
    expect(onChange).toHaveBeenCalledTimes(accessibilityOptions.length);
  });

  it("reads the page, and stops when asked or left", () => {
    const { unmount } = render(<Page />);
    const read = () => {
      speech.speak.mockClear();
      fireEvent.click(screen.getByRole("button", { name: "Read this page to me" }));
      return speech.speak.mock.calls.map(([part]) => part.text).join(" ");
    };
    const said = read();
    for (const { label, description } of accessibilityOptions)
      expect(said).toContain(`${label}. ${description}`);
    fireEvent.click(screen.getByRole("button", { name: "Stop reading" }));
    read();
    speech.cancel.mockClear();
    unmount();
    expect(speech.cancel).toHaveBeenCalled();
  });

  it("offers no reading button without a voice, and no text size in a browser", () => {
    vi.stubGlobal("speechSynthesis", undefined);
    Object.assign(window, { latexdo: { runtime: "browser" } });
    render(<Page />);
    expect(screen.queryByRole("button", { name: "Read this page to me" })).toBeNull();
    expect(screen.queryByRole("checkbox", { name: /^Larger text/ })).toBeNull();
    expect(screen.getByRole("checkbox", { name: /^Strong contrast/ })).toBeVisible();
  });

  it("gives the editor a high-contrast theme that follows light and dark", () => {
    expect(monacoThemeFor("sepia", "light", true)).toBe("hc-light");
    expect(monacoThemeFor("sepia", "dark", true)).toBe("hc-black");
    expect(monacoThemeFor("sepia", "light")).toBe("latexdo-light-sepia");
  });
});
