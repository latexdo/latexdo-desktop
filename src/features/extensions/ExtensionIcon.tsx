import type { PaperExtension } from "../../../electron/extensions";

/**
 * The line icon of an extension. It comes from the internet, so it is used as a
 * stencil and never becomes part of the page.
 */
export function ExtensionIcon({
  extension,
  size = 16,
}: {
  extension: PaperExtension;
  size?: number;
}) {
  const drawing = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="${size > 24 ? 1.5 : 2}" stroke-linecap="round" stroke-linejoin="round">${extension.iconSvg}</svg>`;
  return (
    <span
      className="extension-icon"
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        maskImage: `url("data:image/svg+xml,${encodeURIComponent(drawing)}")`,
      }}
    />
  );
}
