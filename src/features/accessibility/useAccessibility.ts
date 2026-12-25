import { useEffect, useRef } from "react";
import { largeTextScale, type AccessibilitySettings } from "./accessibility";

/** Applies the choices to the whole window, dialogs outside the app included. */
export function useAccessibility(settings: AccessibilitySettings): void {
  const {
    clearFocus,
    easyReading,
    highContrast,
    largeControls,
    largePointer,
    largeText,
    reduceMotion,
  } = settings;

  useEffect(() => {
    const root = document.documentElement;
    root.toggleAttribute("data-easy-reading", easyReading);
    root.toggleAttribute("data-high-contrast", highContrast);
    root.toggleAttribute("data-reduce-motion", reduceMotion);
    root.toggleAttribute("data-large-controls", largeControls);
    root.toggleAttribute("data-clear-focus", clearFocus);
    root.toggleAttribute("data-large-pointer", largePointer);
  }, [
    clearFocus,
    easyReading,
    highContrast,
    largeControls,
    largePointer,
    reduceMotion,
  ]);

  // Zoom In and Zoom Out in the View menu keep working: the size is only set
  // when this choice changes.
  const scaled = useRef(false);
  useEffect(() => {
    if (largeText === scaled.current) return;
    scaled.current = largeText;
    window.latexdo?.setTextScale?.(largeText ? largeTextScale : 1);
  }, [largeText]);
}
