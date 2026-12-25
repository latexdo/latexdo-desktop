import { useLayoutEffect, useMemo, type CSSProperties } from "react";
import {
  chosenColor,
  customColorStyle,
  customLook,
} from "../features/settings/customColor";
import type { AppSettings } from "../features/settings/settings";
import { useAppIconColor } from "./appIcon";
import { monaco } from "./appShared";
import { setCustomEditorLook } from "./editorThemes";

/** Puts the person's color in the app, the editor and the icon. */
export function useCustomColor(
  settings: AppSettings,
  appearance: "light" | "dark",
): CSSProperties | undefined {
  const color = chosenColor(settings);
  const { colorTheme } = settings;
  const look = useMemo(
    () => (color ? customLook(color, colorTheme, appearance) : null),
    [appearance, color, colorTheme],
  );
  useLayoutEffect(
    () => setCustomEditorLook(monaco, look, appearance),
    [appearance, look],
  );
  useAppIconColor(settings.colorIcon ? color : null);
  return useMemo(() => customColorStyle(look), [look]);
}
