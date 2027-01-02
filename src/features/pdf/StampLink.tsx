import { useEffect, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import "./stampLink.css";

const site = /^https:\/\/latexdo\.org\/?$/;

/**
 * The stamp opens the website here too, as it does in other PDF readers.
 * Elsewhere on the page a click goes to the LaTeX.
 */
export function StampLink({
  document,
  rotation,
}: {
  document: PDFDocumentProxy;
  rotation: number;
}) {
  const [place, setPlace] = useState<Record<string, string> | null>(null);
  useEffect(() => {
    let left = false;
    setPlace(null);
    void (async () => {
      const page = await document.getPage(1);
      const links = await page.getAnnotations();
      const stamp = links.find(
        ({ url, contentsObj }) =>
          site.test(url ?? "") && contentsObj?.str === "Done in LatexDo",
      );
      if (left || !stamp) return;
      const view = page.getViewport({ scale: 1, rotation });
      const [x1, y1, x2, y2] = view.convertToViewportRectangle(stamp.rect) as number[];
      const part = (value: number, whole: number) => `${(100 * value) / whole}%`;
      setPlace({
        left: part(Math.min(x1!, x2!), view.width),
        top: part(Math.min(y1!, y2!), view.height),
        width: part(Math.abs(x2! - x1!), view.width),
        height: part(Math.abs(y2! - y1!), view.height),
      });
    })().catch(() => undefined);
    return () => {
      left = true;
    };
  }, [document, rotation]);
  return place ? (
    <button
      type="button"
      className="pdf-stamp-link"
      style={place}
      title="latexdo.org"
      aria-label="Done in LatexDo: open latexdo.org"
      onClick={(event) => {
        event.stopPropagation();
        void window.latexdo.openExternalUrl("https://latexdo.org");
      }}
    />
  ) : null;
}
