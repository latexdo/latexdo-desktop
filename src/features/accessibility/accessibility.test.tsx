import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultSettings, loadSettings, monacoThemeFor } from "../settings/settings";
import { accessibilityOptions, type AccessibilitySettings } from "./accessibility";
import { useAlone } from "./useAlone";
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
  it("keeps what is behind a page silent, and gives it back", () => {
    const Alone = () => <div ref={useAlone<HTMLDivElement>()}>Page</div>;
    const Window = ({ open }: { open: boolean }) => (
      <>
        <main>Behind</main>
        <section inert>Was silent</section>
        <div>{open ? <Alone /> : null}</div>
      </>
    );
    const { rerender } = render(<Window open />);
    expect(screen.getByText("Behind")).toHaveAttribute("inert");
    expect(screen.getByText("Page").closest("[inert]")).toBeNull();
    rerender(<Window open={false} />);
    expect(screen.getByText("Behind")).not.toHaveAttribute("inert");
    expect(screen.getByText("Was silent")).toHaveAttribute("inert");
  });

  it("starts with everything off and turns each choice on by itself", () => {
    const onChange = vi.fn();
    render(<Page onChange={onChange} />);
    expect(screen.getAllByRole("checkbox")).toHaveLength(accessibilityOptions.length);
    for (const { key, label, description } of accessibilityOptions) {
      const box = screen.getByRole("checkbox", { name: label });
      expect(box).toHaveAccessibleDescription(description);
      // Explained to the eye as well, one at a time.
      fireEvent.focus(box);
      expect(document.querySelectorAll("p[data-shown]")).toHaveLength(1);
      expect(screen.getByText(description)).toHaveAttribute("data-shown");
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

  it("starts as the computer is set, and then as chosen here", () => {
    localStorage.clear();
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: /reduced-motion: reduce|contrast: more/.test(query),
    }));
    expect(loadSettings()).toMatchObject({ reduceMotion: true, highContrast: true });
    localStorage.setItem(
      "latexdo.settings",
      JSON.stringify({ reduceMotion: false, highContrast: false }),
    );
    expect(loadSettings()).toMatchObject({ reduceMotion: false, highContrast: false });
    localStorage.clear();
  });

  it("gives the editor a high-contrast theme that follows light and dark", () => {
    expect(monacoThemeFor("sepia", "light", true)).toBe("hc-light");
    expect(monacoThemeFor("sepia", "dark", true)).toBe("hc-black");
    expect(monacoThemeFor("sepia", "light")).toBe("latexdo-light-sepia");
  });
});
