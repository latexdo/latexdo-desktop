import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defaultSettings, settingsStorageKey } from "./settings";
import { useSettings } from "./useSettings";

describe("useSettings", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.latexdo = {
      fetchExtensions: vi.fn().mockResolvedValue([]),
    } as unknown as typeof window.latexdo;
  });

  it("keeps what is changed, and goes back to the default", async () => {
    const { result } = renderHook(() => useSettings(vi.fn()));
    await act(async () => {});
    act(() => result.current.updateSetting("editorFontSize", 21));
    expect(result.current.settings.editorFontSize).toBe(21);
    expect(
      JSON.parse(window.localStorage.getItem(settingsStorageKey)!).editorFontSize,
    ).toBe(21);
    act(() => result.current.resetSetting("editorFontSize"));
    expect(result.current.settings.editorFontSize).toBe(defaultSettings.editorFontSize);

    act(() => {
      result.current.setSettingsOpen(true);
      result.current.setSettingsTab("ai");
    });
    expect(result.current.settingsOpen).toBe(true);
    expect(result.current.settingsTab).toBe("ai");
  });
});
