import { useCallback, useEffect, useState } from "react";
import { useExtensions } from "../extensions/useExtensions";
import {
  defaultSettings,
  loadSettings,
  settingsStorageKey,
  type AppSettings,
} from "./settings";

export function useSettings(onStatusMessage: (message: string) => void) {
  const [settings, setSettings] = useState<AppSettings>(loadSettings);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState("editor");
  const extensions = useExtensions(onStatusMessage);

  const updateSetting = useCallback(
    <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => {
      setSettings((current) => ({
        ...current,
        [key]: value,
      }));
    },
    [],
  );

  const resetSetting = useCallback(<K extends keyof AppSettings>(key: K) => {
    setSettings((current) => ({
      ...current,
      [key]: defaultSettings[key],
    }));
  }, []);

  useEffect(() => {
    window.localStorage.setItem(settingsStorageKey, JSON.stringify(settings));
  }, [settings]);

  return {
    settings,
    setSettings,
    updateSetting,
    resetSetting,
    settingsOpen,
    setSettingsOpen,
    settingsTab,
    setSettingsTab,
    extensions,
  };
}
