import { useEscape } from "../../useEscape";
import { useState } from "react";
import { FileDown } from "lucide-react";
import type { CommentFormat, Item } from "../../../electron/library/types";
import type { Report } from "./useLibraryDrag";
import { errorText, IconButton } from "./ui";

const formats: Record<CommentFormat, string> = {
  markdown: "Markdown (.md)",
  text: "Plain text (.txt)",
};

/** Takes the highlights and comments out of papers: to the clipboard or a file. */
export function CommentsRows({
  items,
  name,
  onToast,
  onDone,
}: {
  items: Item[];
  name: string;
  onToast: Report;
  onDone: () => void;
}) {
  const ids = items.map((item) => item.id);
  const count = items.reduce((total, item) => total + item.annotations.length, 0);
  const run = (work: Promise<unknown>) => {
    onDone();
    void work.catch((reason: unknown) => onToast(errorText(reason)));
  };
  return (Object.keys(formats) as CommentFormat[]).map((format) => (
    <div className="reflib-menu-row" key={format}>
      <span>Comments: {formats[format]}</span>
      <button
        type="button"
        role="menuitem"
        className="reflib-link-button"
        aria-label={`Copy comments as ${formats[format]}`}
        onClick={() =>
          run(
            window.latexdo.library
              .commentsText(ids, format)
              .then((text) => navigator.clipboard.writeText(text))
              .then(() =>
                onToast(`Copied ${count} ${count === 1 ? "comment" : "comments"}.`),
              ),
          )
        }
      >
        Copy
      </button>
      <button
        type="button"
        role="menuitem"
        className="reflib-link-button"
        aria-label={`Save comments as ${formats[format]}`}
        onClick={() =>
          run(
            window.latexdo.library
              .commentsFile(ids, format, `${name} - comments`.slice(-300))
              .then((file) => file && onToast(`Saved ${file}`)),
          )
        }
      >
        Save…
      </button>
    </div>
  ));
}

export function CommentsMenu({
  items,
  name,
  onToast,
}: {
  items: Item[];
  name: string;
  onToast: Report;
}) {
  const [open, setOpen] = useState(false);
  useEscape(open && (() => setOpen(false)));
  return (
    <div className="reflib-menu-anchor">
      <IconButton
        icon={FileDown}
        label="Extract comments"
        hint="Copy or save them as Markdown or text"
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={!items.some((item) => item.annotations.length)}
        onClick={() => setOpen((shown) => !shown)}
      />
      {open ? (
        <div className="reflib-menu" role="menu" onMouseLeave={() => setOpen(false)}>
          <CommentsRows
            items={items}
            name={name}
            onToast={onToast}
            onDone={() => setOpen(false)}
          />
        </div>
      ) : null}
    </div>
  );
}
