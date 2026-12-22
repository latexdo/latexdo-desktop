import { useCallback, useEffect, useRef, useState } from "react";
import {
  BookOpen,
  Folder,
  FolderPlus,
  Inbox,
  Pencil,
  Settings as SettingsIcon,
  Trash2,
  X,
} from "lucide-react";
import type { Item, LibrarySnapshot } from "../../../electron/library/types";
import { errorText } from "./ui";
import { collectionTree, itemsDragType, type View } from "./view";
import { LibraryPage } from "./LibraryPage";
import { LibrarySettings } from "./LibrarySettings";
import "./referenceLibrary.css";

function sameView(a: View, b: View) {
  return (
    a.kind === b.kind &&
    (a.kind !== "collection" || (b.kind === "collection" && a.id === b.id))
  );
}

/**
 * The person's own reference library, as a workspace tab: the LatexDo Library
 * app inside LatexDo. It is the same in every project and never changes a
 * paper by itself; "Cite in paper" is what writes to one.
 */
export function ReferenceLibrary({
  active,
  onCite,
  projectBibliography,
}: {
  /** Whether the tab is the one shown; pasting works only then. */
  active: boolean;
  /** Cites items in the open paper; absent when no project is open. */
  onCite?: (items: Item[]) => Promise<void>;
  /** The open project's .bib files, to save its references here. */
  projectBibliography?: string;
}) {
  const [page, setPage] = useState<"library" | "settings">("library");
  const [view, setView] = useState<View>({ kind: "all" });
  const [snapshot, setSnapshot] = useState<LibrarySnapshot | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [newCollection, setNewCollection] = useState<{
    parentId: string | null;
  } | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [problem, setProblem] = useState("");

  const refresh = useCallback(() => {
    void window.latexdo.library
      .snapshot()
      .then((next) => {
        setSnapshot(next);
        setProblem("");
      })
      .catch((reason: unknown) => setProblem(errorText(reason)));
  }, []);

  useEffect(() => {
    refresh();
    return window.latexdo.library.onChanged(refresh);
  }, [refresh]);

  const open = (next: View) => {
    setView(next);
    setPage("library");
  };

  const items = snapshot?.items ?? [];
  const live = items.filter((item) => !item.deleted);
  const trashed = items.length - live.length;
  const collections = snapshot?.collections ?? [];

  const run = (work: Promise<unknown>) =>
    void work.catch((reason: unknown) => setProblem(errorText(reason)));

  const navButton = (
    target: View,
    label: string,
    Icon: typeof Inbox,
    count?: number,
  ) => {
    const active = page === "library" && sameView(view, target);
    return (
      <button
        type="button"
        className={`reflib-nav-item ${active ? "reflib-active" : ""}`}
        aria-current={active ? "page" : undefined}
        onClick={() => open(target)}
      >
        <Icon size={16} aria-hidden="true" />
        {label}
        {count ? <span className="reflib-nav-badge">{count}</span> : null}
      </button>
    );
  };

  return (
    <div className="reflib-shell">
      <nav className="reflib-sidebar" aria-label="Reference library">
        {navButton({ kind: "all" }, "My library", BookOpen, live.length)}
        {navButton({ kind: "unfiled" }, "Unfiled", Inbox)}

        <div className="reflib-nav-section reflib-nav-section-row">
          Collections
          <button
            type="button"
            className="reflib-icon-button reflib-small"
            aria-label="New collection"
            title="New collection"
            onClick={() => setNewCollection({ parentId: null })}
          >
            <FolderPlus size={14} aria-hidden="true" />
          </button>
        </div>
        <div className="reflib-collection-list">
          {collectionTree(collections).map(({ collection, depth }) => {
            const target: View = { kind: "collection", id: collection.id };
            const active = page === "library" && sameView(view, target);
            if (renaming === collection.id) {
              return (
                <NameField
                  key={collection.id}
                  depth={depth}
                  initial={collection.name}
                  label="Collection name"
                  onDone={(name) => {
                    setRenaming(null);
                    if (name && name !== collection.name)
                      run(window.latexdo.library.renameCollection(collection.id, name));
                  }}
                />
              );
            }
            return (
              <div
                key={collection.id}
                className={`reflib-collection-row ${dropTarget === collection.id ? "reflib-drop" : ""}`}
                style={{ paddingLeft: depth * 14 }}
                onDragOver={(event) => {
                  if (!event.dataTransfer.types.includes(itemsDragType)) return;
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "copy";
                  setDropTarget(collection.id);
                }}
                onDragLeave={() => setDropTarget(null)}
                onDrop={(event) => {
                  setDropTarget(null);
                  const ids = JSON.parse(
                    event.dataTransfer.getData(itemsDragType) || "[]",
                  ) as string[];
                  if (ids.length)
                    run(window.latexdo.library.addToCollection(ids, collection.id));
                }}
              >
                <button
                  type="button"
                  className={`reflib-nav-item ${active ? "reflib-active" : ""}`}
                  aria-current={active ? "page" : undefined}
                  onClick={() => open(target)}
                  onDoubleClick={() => setRenaming(collection.id)}
                >
                  <Folder size={15} aria-hidden="true" />
                  <span className="reflib-collection-name">{collection.name}</span>
                </button>
                {active ? (
                  <span className="reflib-collection-actions">
                    <button
                      type="button"
                      className="reflib-icon-button reflib-small"
                      aria-label={`New collection inside ${collection.name}`}
                      title="New subcollection"
                      onClick={() => setNewCollection({ parentId: collection.id })}
                    >
                      <FolderPlus size={13} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="reflib-icon-button reflib-small"
                      aria-label={`Rename ${collection.name}`}
                      title="Rename"
                      onClick={() => setRenaming(collection.id)}
                    >
                      <Pencil size={13} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="reflib-icon-button reflib-small"
                      aria-label={`Delete ${collection.name}`}
                      title="Delete the collection (its items stay in the library)"
                      onClick={() => {
                        if (
                          window.confirm(
                            `Delete the collection “${collection.name}”? Its items stay in your library.`,
                          )
                        ) {
                          open({ kind: "all" });
                          run(window.latexdo.library.deleteCollection(collection.id));
                        }
                      }}
                    >
                      <X size={13} aria-hidden="true" />
                    </button>
                  </span>
                ) : null}
              </div>
            );
          })}
          {newCollection ? (
            <NameField
              depth={
                newCollection.parentId
                  ? (collectionTree(collections).find(
                      (row) => row.collection.id === newCollection.parentId,
                    )?.depth ?? 0) + 1
                  : 0
              }
              initial=""
              label="New collection name"
              onDone={(name) => {
                const parentId = newCollection.parentId;
                setNewCollection(null);
                if (name)
                  run(
                    window.latexdo.library
                      .createCollection(name, parentId)
                      .then((collection) =>
                        open({ kind: "collection", id: collection.id }),
                      ),
                  );
              }}
            />
          ) : !collections.length ? (
            <p className="reflib-sidebar-hint">Group items for a paper or a course.</p>
          ) : null}
        </div>

        {navButton({ kind: "trash" }, "Trash", Trash2, trashed)}
        <button
          type="button"
          className={`reflib-nav-item ${page === "settings" ? "reflib-active" : ""}`}
          aria-current={page === "settings" ? "page" : undefined}
          onClick={() => setPage("settings")}
        >
          <SettingsIcon size={16} aria-hidden="true" />
          Settings
        </button>
      </nav>
      <div
        className={page === "library" ? "reflib-main reflib-list-main" : "reflib-main"}
      >
        {page === "library" ? (
          <LibraryPage
            snapshot={snapshot}
            view={view}
            active={active}
            problem={problem}
            onProblem={setProblem}
            onCite={onCite}
            projectBibliography={projectBibliography}
          />
        ) : (
          <LibrarySettings />
        )}
      </div>
    </div>
  );
}

function NameField({
  depth,
  initial,
  label,
  onDone,
}: {
  depth: number;
  initial: string;
  label: string;
  onDone: (name: string | null) => void;
}) {
  const [value, setValue] = useState(initial);
  // Enter and Escape close the field, which can also make it lose focus.
  const finished = useRef(false);
  const finish = (name: string | null) => {
    if (finished.current) return;
    finished.current = true;
    onDone(name);
  };
  return (
    <form
      className="reflib-collection-row"
      style={{ paddingLeft: depth * 14 }}
      onSubmit={(event) => {
        event.preventDefault();
        finish(value.trim() || null);
      }}
    >
      <input
        className="reflib-input reflib-collection-input"
        aria-label={label}
        autoFocus
        value={value}
        maxLength={200}
        onChange={(event) => setValue(event.target.value)}
        onBlur={() => finish(value.trim() || null)}
        onKeyDown={(event) => {
          if (event.key === "Escape") finish(null);
        }}
      />
    </form>
  );
}
