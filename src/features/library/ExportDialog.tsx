import { Copy, FileText, Folder } from "lucide-react";
import { useState } from "react";
import type { ExportFormat, ExportLayout, Item } from "../../../electron/library/types";
import { Dialog } from "./CollectionDialogs";
import {
  exportFolder,
  exportLabels,
  exportReferences,
  localPdfOf,
} from "./itemActions";
import "../../components/switch.css";
import "./exportDialog.css";

const layouts: { id: ExportLayout; label: string; picture: string }[] = [
  {
    id: "merged",
    label: "One file",
    picture: "M22 5h13l7 7v23H22zM35 5v7h7M27 19h10M27 24h10M27 29h6",
  },
  {
    id: "files",
    label: "A file each",
    picture:
      "M5 10h9l4 4v16H5zM14 10v4h4M9 20h5M9 24h5M25.5 10h9l4 4v16h-13zM34.5 10v4h4M29.5 20h5M29.5 24h5M46 10h9l4 4v16H46zM55 10v4h4M50 20h5M50 24h5",
  },
  {
    id: "folders",
    label: "A folder each",
    picture:
      "M4 12h9l3 3h13v16H4zM35 12h9l3 3h13v16H35zM11 21h11M11 25h7M42 21h11M42 25h7",
  },
];
const extensions: Record<ExportFormat, string> = {
  bibtex: "bib",
  biblatex: "bib",
  "csl-json": "json",
  ris: "ris",
};
/** Papers shown as an example of what comes out. */
const shownPapers = 2;

/** How the papers are wanted, with the files it makes. */
export function ExportDialog({
  items,
  name,
  onRun,
  onClose,
}: {
  items: readonly Item[];
  name: string;
  onRun: (work: Promise<string>) => void;
  onClose: () => void;
}) {
  const [layout, setLayout] = useState<ExportLayout>("merged");
  const [format, setFormat] = useState<ExportFormat>("bibtex");
  const [pdfs, setPdfs] = useState(false);
  const [comments, setComments] = useState(false);
  const withPdf = items.filter(localPdfOf).length;
  const withComments = items.filter(({ annotations }) => annotations.length).length;
  // Only the references, in one file: that can be copied, too.
  const single = layout === "merged" && !pdfs && !comments;
  const several = items.length > 1;
  const finish = (work: Promise<string>) => {
    onRun(work);
    onClose();
  };

  const extension = extensions[format];
  const shown = items.slice(0, shownPapers);
  const filesOf = (item: Item) => [
    ...(layout === "merged" ? [] : [`${item.citationKey}.${extension}`]),
    ...(pdfs && localPdfOf(item) ? [`${item.citationKey}.pdf`] : []),
    ...(comments && item.annotations.length ? [`${item.citationKey}-comments.md`] : []),
  ];
  const more = items.length - shown.length;
  const line = (file: string, depth: number, folder = false) => (
    <li key={`${depth}-${file}`} style={{ paddingInlineStart: depth * 18 }}>
      {folder ? (
        <Folder size={13} aria-hidden="true" />
      ) : (
        <FileText size={13} aria-hidden="true" />
      )}
      <span>{file}</span>
    </li>
  );
  const depth = single ? 0 : 1;

  return (
    <Dialog
      title={several ? `Export ${items.length} papers` : "Export"}
      onClose={onClose}
      onSubmit={() =>
        finish(
          single
            ? exportReferences(items, format, name)
            : exportFolder(items, { layout, format, pdfs, comments }, name),
        )
      }
    >
      <div className="export-layouts" role="radiogroup" aria-label="Files">
        {layouts
          .filter(({ id }) => several || id !== "files")
          .map(({ id, label, picture }) => {
            const text = !several && id === "folders" ? "A folder" : label;
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={layout === id}
                onClick={() => {
                  setLayout(id);
                  // A folder for one paper is there to hold its PDF.
                  if (id === "folders" && withPdf) setPdfs(true);
                }}
              >
                <svg viewBox="0 0 64 40" aria-hidden="true">
                  <path d={picture} />
                </svg>
                {text}
              </button>
            );
          })}
      </div>
      <div className="export-formats" role="radiogroup" aria-label="Format">
        {(Object.keys(exportLabels) as ExportFormat[]).map((id) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={format === id}
            onClick={() => setFormat(id)}
          >
            {exportLabels[id]}
          </button>
        ))}
      </div>
      <div className="export-extras">
        <label>
          PDFs
          <small>{several ? `${withPdf} of ${items.length}` : ""}</small>
          <input
            type="checkbox"
            role="switch"
            className="switch-input"
            aria-label="PDFs"
            checked={pdfs}
            disabled={!withPdf}
            onChange={(event) => setPdfs(event.target.checked)}
          />
        </label>
        <label>
          Comments
          <small>{several ? `${withComments} of ${items.length}` : ""}</small>
          <input
            type="checkbox"
            role="switch"
            className="switch-input"
            aria-label="Comments"
            checked={comments}
            disabled={!withComments}
            onChange={(event) => setComments(event.target.checked)}
          />
        </label>
      </div>
      <ul className="export-preview" role="group" aria-label="What you get">
        {single ? null : line(name, 0, true)}
        {layout === "merged" ? line(`${name}.${extension}`, depth) : null}
        {shown.flatMap((item) => [
          ...(layout === "folders" ? [line(item.citationKey, 1, true)] : []),
          ...filesOf(item).map((file) => line(file, layout === "folders" ? 2 : 1)),
        ])}
        {more > 0 && !single ? (
          <li className="export-more" style={{ paddingInlineStart: 18 }}>
            {`and ${more} more`}
          </li>
        ) : null}
      </ul>
      <div className="reflib-dialog-actions">
        {single ? (
          <button
            type="button"
            className="reflib-button export-copy"
            onClick={() => finish(exportReferences(items, format))}
          >
            <Copy size={14} aria-hidden="true" /> Copy
          </button>
        ) : null}
        <button type="button" className="reflib-button" onClick={onClose}>
          Cancel
        </button>
        <button type="submit" className="reflib-button reflib-primary" autoFocus>
          Save…
        </button>
      </div>
    </Dialog>
  );
}
