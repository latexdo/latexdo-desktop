import { Plus, RefreshCw, Trash2 } from "lucide-react";
import { useState } from "react";
import type { PaperExtension } from "../../../electron/extensions";
import { ExtensionIcon } from "./ExtensionIcon";
import type { Extensions } from "./useExtensions";
import "./extensions.css";

const website = "https://latexdo.github.io/latexdo-extensions/";

/** Every extension there is: install, open or remove it. */
export function ExtensionsSettings({
  extensions,
  onOpen,
  onOpenExternal,
}: {
  extensions: Extensions;
  onOpen: (extension: PaperExtension) => void;
  onOpenExternal: (url: string) => void;
}) {
  const [query, setQuery] = useState("");
  const { all, installed, loading, failed, refresh, install, remove } = extensions;
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = all.filter(({ name, description, author }) => {
    const text = `${name} ${description} ${author}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
  return (
    <div className="extensions-settings">
      <div className="extensions-bar">
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search"
          aria-label="Search extensions"
          spellCheck={false}
        />
        <button
          type="button"
          className="small-icon"
          onClick={() => void refresh()}
          disabled={loading}
          title="Refresh"
          aria-label="Refresh extensions"
        >
          <RefreshCw size={14} className={loading ? "spin" : ""} />
        </button>
        <button
          type="button"
          className="extension-install"
          onClick={() => onOpenExternal(`${website}create/`)}
        >
          <Plus size={13} aria-hidden="true" /> Create
        </button>
      </div>
      {failed ? (
        <p className="extensions-empty" role="alert">
          The extensions could not be loaded. Check your internet connection.
        </p>
      ) : !shown.length && !loading ? (
        <p className="extensions-empty">Nothing found.</p>
      ) : null}
      <ul className="extensions-list" aria-label="Extensions">
        {shown.map((extension) => {
          const has = installed.includes(extension);
          const { id, name, description, author } = extension;
          return (
            <li key={id}>
              <span className="extension-tile">
                <ExtensionIcon extension={extension} size={26} />
              </span>
              <span className="extension-words">
                <strong>{name}</strong>
                <span>{description}</span>
                <button
                  type="button"
                  className="extension-author"
                  title="See the page of this extension"
                  onClick={() => onOpenExternal(`${website}${id}/`)}
                >
                  {author}
                </button>
              </span>
              {has ? (
                <>
                  <button
                    type="button"
                    className="small-icon"
                    onClick={() => remove(extension)}
                    title="Remove"
                    aria-label={`Remove ${name}`}
                  >
                    <Trash2 size={14} />
                  </button>
                  <button
                    type="button"
                    className="extension-install"
                    onClick={() => onOpen(extension)}
                    aria-label={`Open ${name}`}
                  >
                    Open
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="extension-install"
                  onClick={() => install(extension)}
                  aria-label={`Install ${name}`}
                >
                  Install
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
