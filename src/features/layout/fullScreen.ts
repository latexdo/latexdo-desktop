import { useEffect, useState } from "react";

/** Puts one element, or the whole window, on the full screen; again to leave. */
export async function toggleFullScreen(
  element: Element | null = document.documentElement,
): Promise<void> {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await element?.requestFullscreen();
  } catch {
    // The system may refuse, for instance while another window is full screen.
  }
}

/** Whether something is on the full screen, also after Escape. */
export function useFullScreen(): boolean {
  const [active, setActive] = useState(() => Boolean(document.fullscreenElement));
  useEffect(() => {
    const update = () => setActive(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  }, []);
  return active;
}
