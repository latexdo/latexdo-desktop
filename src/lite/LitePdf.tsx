import { useEffect, useRef, useState, type ReactNode } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

/** One page at a time: a long paper costs no more than a short one. */
export function LitePdf({
  data,
  previous,
  next,
}: {
  data: Uint8Array;
  previous: ReactNode;
  next: ReactNode;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [pages, setPages] = useState<PDFDocumentProxy | null>(null);
  const [number, setNumber] = useState(1);
  const [problem, setProblem] = useState("");

  useEffect(() => {
    let current = true;
    let opened: PDFDocumentProxy | null = null;
    // pdf.js is loaded with the first PDF, not with the app.
    void import("pdfjs-dist")
      .then(async ({ GlobalWorkerOptions, getDocument }) => {
        GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
        opened = await getDocument({ data: data.slice() }).promise;
        if (!current) return void opened.destroy();
        setProblem("");
        setPages(opened);
        setNumber((now) => Math.min(now, opened!.numPages));
      })
      .catch(() => current && setProblem("This PDF could not be shown."));
    return () => {
      current = false;
      void opened?.destroy();
    };
  }, [data]);

  useEffect(() => {
    const target = canvas.current;
    if (!pages || !target) return;
    let current = true;
    let drawing: { cancel: () => void } | null = null;
    void pages
      .getPage(Math.min(number, pages.numPages))
      .then((page) => {
        if (!current) return;
        const width = target.parentElement!.clientWidth - 24;
        // Sharp enough to read, without four times the pixels.
        const sharp = Math.min(window.devicePixelRatio || 1, 1.5);
        const viewport = page.getViewport({
          scale: (width / page.getViewport({ scale: 1 }).width) * sharp,
        });
        target.width = viewport.width;
        target.height = viewport.height;
        const task = page.render({
          canvasContext: target.getContext("2d")!,
          viewport,
        });
        drawing = task;
        return task.promise;
      })
      // A page that was turned before it was drawn.
      .catch(() => undefined);
    return () => {
      current = false;
      drawing?.cancel();
    };
  }, [pages, number]);

  if (problem) return <p role="alert">{problem}</p>;
  return (
    <>
      <div className="lite-page">
        <canvas ref={canvas} role="img" aria-label={`Page ${number}`} />
      </div>
      {pages && pages.numPages > 1 ? (
        <div className="lite-turn">
          <button
            type="button"
            aria-label="Previous page"
            disabled={number <= 1}
            onClick={() => setNumber(number - 1)}
          >
            {previous}
          </button>
          {number} / {pages.numPages}
          <button
            type="button"
            aria-label="Next page"
            disabled={number >= pages.numPages}
            onClick={() => setNumber(number + 1)}
          >
            {next}
          </button>
        </div>
      ) : null}
    </>
  );
}
