import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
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
import { collectionTree, descendants, folderTrail, type View } from "./view";
import { useLibraryDrag, type Undo } from "./useLibraryDrag";
import { LibraryPage } from "./LibraryPage";
import { LibrarySettings } from "./LibrarySettings";
import "./referenceLibrary.css";

const closedFoldersKey = "latexdo.library.closed-folders";
function loadClosedFolders(): Set<string> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(closedFoldersKey) ?? "[]");
    return new Set(Array.isArray(saved) ? saved.map(String) : []);
  } catch {
    return new Set();
  }
}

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
  onAskAi,
  projectBibliography,
  ownOrcid,
}: {
  /** Whether the tab is the one shown; pasting works only then. */
  active: boolean;
  /** Cites items in the open paper; absent when no project is open. */
  onCite?: (items: Item[]) => Promise<void>;
  /** Sends a request about the library to the AI chat. */
  onAskAi?: (request: string) => Promise<void>;
  /** The open project's .bib files, to save its references here. */
  projectBibliography?: string;
  /** The ORCID iD of the person's profile, to fetch their own papers. */
  ownOrcid?: string;
}) {
  const [page, setPage] = useState<"library" | "settings">("library");
  const [view, setView] = useState<View>({ kind: "all" });
  const [snapshot, setSnapshot] = useState<LibrarySnapshot | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [newCollection, setNewCollection] = useState<{
    parentId: string | null;
  } | null>(null);
  const [closed, setClosed] = useState(loadClosedFolders);
  const [toast, setToast] = useState<{ message: string; undo?: Undo } | null>(null);
  const springRef = useRef<ReturnType<typeof setTimeout>>(undefined);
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
  const collections = useMemo(() => snapshot?.collections ?? [], [snapshot]);
  const counts = useMemo(
    () =>
      new Map(
        collections.map(({ id }) => {
          const inside = descendants(collections, id);
          const own = (snapshot?.items ?? []).filter(
            (item) =>
              !item.deleted && item.collections.some((entry) => inside.has(entry)),
          );
          return [id, own.length];
        }),
      ),
    [collections, snapshot],
  );
  // Folders inside a closed one are not listed.
  const folderRows = useMemo(
    () =>
      collectionTree(collections).filter(
        ({ collection }) =>
          !folderTrail(collections, collection.id)
            .slice(0, -1)
            .some(({ id }) => closed.has(id)),
      ),
    [collections, closed],
  );
  const toggle = (id: string) =>
    setClosed((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  useEffect(() => {
    localStorage.setItem(closedFoldersKey, JSON.stringify([...closed]));
  }, [closed]);
  useEffect(() => () => clearTimeout(springRef.current), []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), toast.undo ? 8000 : 3500);
    return () => clearTimeout(timer);
  }, [toast]);

  const run = (work: Promise<unknown>) =>
    void work.catch((reason: unknown) => setProblem(errorText(reason)));

  const report = useCallback(
    (message: string, undo?: Undo) => setToast({ message, undo }),
    [],
  );
  const drag = useLibraryDrag({
    snapshot,
    view,
    run,
    report,
    onAdd: (text, folderId) =>
      run(
        window.latexdo.library.add(text, folderId).then((outcomes) => {
          const failed = outcomes.find((outcome) => outcome.status === "failed");
          if (failed) setProblem(failed.error ?? "That could not be added.");
          else report(`Added ${outcomes.map(({ title }) => title).join(", ")}.`);
        }),
      ),
  });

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
        {...drag.target(target)}
      >
        <Icon size={16} aria-hidden="true" />
        {label}
        {count ? <span className="reflib-nav-badge">{count}</span> : null}
      </button>
    );
  };

  const newFolderField = (depth: number) => (
    <NameField
      depth={depth}
      initial=""
      label="New folder name"
      onDone={(name) => {
        const parentId = newCollection?.parentId ?? null;
        setNewCollection(null);
        if (name)
          run(
            window.latexdo.library
              .createCollection(name, parentId)
              .then((collection) => open({ kind: "collection", id: collection.id })),
          );
      }}
    />
  );
  const startFolder = (parentId: string | null) => {
    if (parentId && closed.has(parentId)) toggle(parentId);
    setNewCollection({ parentId });
  };

  return (
    <div className="reflib-shell">
      <nav className="reflib-sidebar" aria-label="Reference library">
        {navButton({ kind: "all" }, "My library", BookOpen, live.length)}
        {navButton({ kind: "unfiled" }, "Unfiled", Inbox)}

        <div className="reflib-nav-section reflib-nav-section-row">
          Folders
          <button
            type="button"
            className="reflib-icon-button reflib-small"
            aria-label="New top-level folder"
            title="New folder"
            onClick={() => startFolder(null)}
          >
            <FolderPlus size={14} aria-hidden="true" />
          </button>
        </div>
        <div className="reflib-collection-list">
          {folderRows.map(({ collection, depth }) => {
            const target: View = { kind: "collection", id: collection.id };
            const active = page === "library" && sameView(view, target);
            if (renaming === collection.id) {
              return (
                <NameField
                  key={collection.id}
                  depth={depth}
                  initial={collection.name}
                  label="Folder name"
                  onDone={(name) => {
                    setRenaming(null);
                    if (name && name !== collection.name)
                      run(window.latexdo.library.renameCollection(collection.id, name));
                  }}
                />
              );
            }
            const inside = collections.some(
              (entry) => entry.parentId === collection.id,
            );
            const shut = closed.has(collection.id);
            return (
              <Fragment key={collection.id}>
                <div
                  className="reflib-collection-row"
                  style={{ paddingLeft: depth * 14 }}
                  {...drag.folderSource(collection.id)}
                  {...drag.target(target)}
                  onDragEnter={() => {
                    // Waiting over a closed folder opens it.
                    clearTimeout(springRef.current);
                    if (shut)
                      springRef.current = setTimeout(() => toggle(collection.id), 700);
                  }}
                >
                  <button
                    type="button"
                    className="reflib-folder-toggle"
                    aria-label={`${shut ? "Expand" : "Collapse"} ${collection.name}`}
                    aria-expanded={!shut}
                    style={{ visibility: inside ? "visible" : "hidden" }}
                    onClick={() => toggle(collection.id)}
                  >
                    {shut ? (
                      <ChevronRight size={13} aria-hidden="true" />
                    ) : (
                      <ChevronDown size={13} aria-hidden="true" />
                    )}
                  </button>
                  <button
                    type="button"
                    className={`reflib-nav-item ${active ? "reflib-active" : ""}`}
                    aria-current={active ? "page" : undefined}
                    title={collection.name}
                    onClick={() => open(target)}
                    onDoubleClick={() => setRenaming(collection.id)}
                  >
                    <Folder size={15} aria-hidden="true" />
                    <span className="reflib-collection-name">{collection.name}</span>
                    {!active && counts.get(collection.id) ? (
                      <span className="reflib-nav-badge" aria-hidden="true">
                        {counts.get(collection.id)}
                      </span>
                    ) : null}
                  </button>
                  {active ? (
                    <span className="reflib-collection-actions">
                      <button
                        type="button"
                        className="reflib-icon-button reflib-small"
                        aria-label={`New folder inside ${collection.name}`}
                        title="New folder inside this one"
                        onClick={() => startFolder(collection.id)}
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
                        title="Delete the folder (its items stay in the library)"
                        onClick={() => {
                          if (
                            window.confirm(
                              `Delete the folder “${collection.name}”? Its items stay in your library.`,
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
                {newCollection?.parentId === collection.id
                  ? newFolderField(depth + 1)
                  : null}
              </Fragment>
            );
          })}
          {newCollection && !newCollection.parentId ? newFolderField(0) : null}
          {!newCollection && !collections.length ? (
            <p className="reflib-sidebar-hint">
              Make a folder, then drag items onto it.
            </p>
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
            onAskAi={onAskAi}
            onOpen={open}
            onNewFolder={() => startFolder(view.kind === "collection" ? view.id : null)}
            drag={drag}
            onToast={report}
            projectBibliography={projectBibliography}
            ownOrcid={ownOrcid}
          />
        ) : (
          <LibrarySettings />
        )}
      </div>
      {toast ? (
        <div className="reflib-toast" role="status">
          {toast.message}
          {toast.undo ? (
            <button
              type="button"
              onClick={() => {
                run(toast.undo!());
                setToast(null);
              }}
            >
              Undo
            </button>
          ) : null}
        </div>
      ) : null}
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
