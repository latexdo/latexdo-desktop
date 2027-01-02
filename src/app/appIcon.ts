import { useEffect, useSyncExternalStore } from "react";
import appIconUrl from "../../build/icon.svg";
import appIconSource from "../../build/icon.svg?raw";
import { contrast, mixColors } from "../features/settings/customColor";

/** The logo's own blues, and how each is made from another color. */
const shades: [string, (color: string) => string][] = [
  ["#789FFF", (color) => mixColors(color, "#ffffff", 0.28)],
  ["#5079D4", (color) => color],
  ["#5178CB", (color) => color],
  ["#3155A5", (color) => mixColors(color, "#000000", 0.3)],
  ["#315DB8", (color) => mixColors(color, "#000000", 0.22)],
  ["#244788", (color) => mixColors(color, "#000000", 0.45)],
  ["#142B67", (color) => mixColors(color, "#000000", 0.65)],
  ["#C5D3F1", (color) => mixColors(color, "#ffffff", 0.7)],
  ["#E8EEFA", (color) => mixColors(color, "#ffffff", 0.88)],
];

/** The logo in another color, as an address an <img> can show. */
export function coloredIconUrl(color: string): string {
  // The white page has to stay visible on it.
  let base = color;
  while (contrast(base, "#ffffff") < 1.7) base = mixColors(base, "#000000", 0.1);
  const svg = shades.reduce(
    (source, [from, shade]) => source.replaceAll(from, shade(base)),
    appIconSource,
  );
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

let current = appIconUrl;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** The logo as it looks now: LatexDo's blue, or the person's own color. */
export function useAppIconUrl(): string {
  return useSyncExternalStore(subscribe, () => current);
}

async function pictureOf(url: string): Promise<string> {
  const image = new Image();
  image.src = url;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  canvas.getContext("2d")!.drawImage(image, 0, 0, 512, 512);
  return canvas.toDataURL("image/png");
}

/** Colors the logo in the app, in the browser tab and in the Dock or taskbar. */
export function useAppIconColor(color: string | null): void {
  useEffect(() => {
    const url = color ? coloredIconUrl(color) : appIconUrl;
    if (url === current) return;
    current = url;
    listeners.forEach((listener) => listener());
    const favicon = document.querySelector<HTMLLinkElement>("link[rel='icon']");
    if (favicon) favicon.href = url;
    // The Dock waits until the person stops moving the circle.
    let stale = false;
    const timer = window.setTimeout(async () => {
      try {
        const picture = color ? await pictureOf(url) : null;
        if (!stale) await window.latexdo?.setAppIcon?.(picture);
      } catch {
        // The Dock keeps the icon it has.
      }
    }, 400);
    return () => {
      stale = true;
      window.clearTimeout(timer);
    };
  }, [color]);
}
