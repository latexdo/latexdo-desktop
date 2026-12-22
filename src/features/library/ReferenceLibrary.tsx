import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  Folder,
  FolderPlus,
  CopyCheck,
  Inbox,
  LibraryBig,
  Pencil,
  Plus,
  Settings as SettingsIcon,
  Trash2,
  X,
} from "lucide-react";
import {
  mainLibraryId,
  type Item,
  type LibraryInfo,
  type LibrarySnapshot,
  type PdfImport,
} from "../../../electron/library/types";
import { duplicateGroups } from "../../../electron/library/duplicates";
import type { PdfReadingTheme } from "../pdf/readingThemes";
import { errorText } from "./ui";
import {
  collectionTree,
  descendants,
  folderTrail,
  readableAttachment,
  viewLibrary,
  type View,
} from "./view";
import { PaperReader } from "./PaperReader";
import { usePaperChecks } from "./usePaperChecks";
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
    (a.kind === "collection"
      ? b.kind === "collection" && a.id === b.id
      : b.kind !== "collection" &&
        (a.library ?? mainLibraryId) === (b.library ?? mainLibraryId))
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
  pdfTheme = "original",
  onPdfThemeChange,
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
  /** The background PDFs are read on, shared with the paper's preview. */
  pdfTheme?: PdfReadingTheme;
  onPdfThemeChange?: (theme: PdfReadingTheme) => void;
}) {
  const [page, setPage] = useState<"library" | "settings">("library");
  const [view, setView] = useState<View>({ kind: "all" });
  const [snapshot, setSnapshot] = useState<LibrarySnapshot | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [newCollection, setNewCollection] = useState<{
    parentId: string | null;
    libraryId: string;
  } | null>(null);
  const [newLibrary, setNewLibrary] = useState(false);
  const [reading, setReading] = useState<{ itemId: string; pdf: string } | null>(null);
  const checks = usePaperChecks();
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
    setReading(null);
    setView(next);
    setPage("library");
  };

  const collections = useMemo(() => snapshot?.collections ?? [], [snapshot]);
  const libraries: LibraryInfo[] = snapshot?.libraries ?? [
    { id: mainLibraryId, name: "My library" },
  ];
  const library = viewLibrary(view, collections);
  /** Per library: what is in it, in its trash, and there twice. */
  const totals = useMemo(() => {
    const byLibrary = new Map<string, Item[]>();
    for (const item of snapshot?.items ?? [])
      byLibrary.set(item.libraryId, [...(byLibrary.get(item.libraryId) ?? []), item]);
    return new Map(
      [...byLibrary].map(([id, own]) => {
        const live = own.filter((item) => !item.deleted);
        return [
          id,
          {
            live: live.length,
            trashed: own.length - live.length,
            groups: duplicateGroups(live),
          },
        ];
      }),
    );
  }, [snapshot]);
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
          !closed.has(collection.libraryId) &&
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
  const describeImport = (imports: PdfImport[]) => {
    if (!imports.length) return;
    checks.checkImports(imports);
    const count = (status: PdfImport["status"]) =>
      imports.filter((entry) => entry.status === status).length;
    const added = count("added");
    report(
      `Added ${added} ${added === 1 ? "PDF" : "PDFs"}` +
        (count("duplicate") ? `, ${count("duplicate")} already in the library` : "") +
        ".",
    );
    const failed = imports.filter((entry) => entry.status === "failed");
    if (failed.length)
      setProblem(failed.map((entry) => `${entry.file}: ${entry.error}`).join("\n"));
  };
  const importPdfs = (
    files: File[] | null,
    folderId: string | null,
    libraryId: string,
  ) =>
    run(
      window.latexdo.library
        .importPdfs(files, folderId, libraryId)
        .then(describeImport),
    );
  const read = (item: Item, attachmentId?: string) => {
    const pdf = attachmentId
      ? item.attachments.find((entry) => entry.id === attachmentId)
      : readableAttachment(item);
    if (!pdf) return setProblem("This item has no PDF to read yet.");
    if (pdf.kind !== "link") return setReading({ itemId: item.id, pdf: pdf.id });
    // Only a link so far: reading needs the file, and a place to keep it.
    report("Downloading the PDF…");
    run(
      window.latexdo.library.keepPdfCopy(item.id, pdf.id).then(async (kept) => {
        setSnapshot(await window.latexdo.library.snapshot());
        setReading({ itemId: item.id, pdf: kept });
      }),
    );
  };
  const openItem = reading
    ? snapshot?.items.find(
        (item) =>
          item.id === reading.itemId &&
          item.attachments.some((entry) => entry.id === reading.pdf),
      )
    : undefined;
  const drag = useLibraryDrag({
    snapshot,
    view,
    run,
    report,
    onFiles: importPdfs,
    onAdd: (text, folderId, libraryId) =>
      run(
        window.latexdo.library.add(text, folderId, libraryId).then((outcomes) => {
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
        <span className="reflib-collection-name">{label}</span>
        {count ? <span className="reflib-nav-badge">{count}</span> : null}
      </button>
    );
  };

  const newFolderField = (depth: number) => (
    <NameField
      depth={depth}
      initial=""
      label="New collection name"
      onDone={(name) => {
        const parentId = newCollection?.parentId ?? null;
        const libraryId = newCollection?.libraryId;
        setNewCollection(null);
        if (name)
          run(
            window.latexdo.library
              .createCollection(name, parentId, libraryId)
              .then((collection) => open({ kind: "collection", id: collection.id })),
          );
      }}
    />
  );
  const startFolder = (parentId: string | null, libraryId = library) => {
    setClosed((current) => {
      const next = new Set(current);
      next.delete(libraryId);
      if (parentId) next.delete(parentId);
      return next;
    });
    setNewCollection({ parentId, libraryId });
  };

  return (
    <div className="reflib-shell">
      <nav className="reflib-sidebar" aria-label="Reference library">
        <div className="reflib-nav-section reflib-nav-section-row">
          Libraries
          <button
            type="button"
            className="reflib-icon-button reflib-small"
            aria-label="New library"
            title="New library"
            onClick={() => setNewLibrary(true)}
          >
            <Plus size={14} aria-hidden="true" />
          </button>
        </div>
        <div className="reflib-libraries">
          {newLibrary ? (
            <NameField
              depth={0}
              initial=""
              label="New library name"
              onDone={(name) => {
                setNewLibrary(false);
                if (name)
                  run(
                    window.latexdo.library
                      .createLibrary(name)
                      .then(({ id }) => open({ kind: "all", library: id })),
                  );
              }}
            />
          ) : null}
          {libraries.map((entry) => {
            const own = totals.get(entry.id);
            const target: View = { kind: "all", library: entry.id };
            const here = page === "library" && library === entry.id;
            const shut = closed.has(entry.id);
            return (
              <section key={entry.id} aria-label={entry.name}>
                {renaming === entry.id ? (
                  <NameField
                    depth={0}
                    initial={entry.name}
                    label="Library name"
                    onDone={(name) => {
                      setRenaming(null);
                      if (name && name !== entry.name)
                        run(window.latexdo.library.renameLibrary(entry.id, name));
                    }}
                  />
                ) : (
                  <div className="reflib-collection-row reflib-library-row">
                    <button
                      type="button"
                      className="reflib-folder-toggle"
                      aria-label={`${shut ? "Expand" : "Collapse"} ${entry.name}`}
                      aria-expanded={!shut}
                      onClick={() => toggle(entry.id)}
                    >
                      {shut ? (
                        <ChevronRight size={13} aria-hidden="true" />
                      ) : (
                        <ChevronDown size={13} aria-hidden="true" />
                      )}
                    </button>
                    {navButton(
                      target,
                      entry.name,
                      entry.id === mainLibraryId ? BookOpen : LibraryBig,
                      here ? undefined : own?.live,
                    )}
                    {here ? (
                      <span className="reflib-collection-actions">
                        <button
                          type="button"
                          className="reflib-icon-button reflib-small"
                          aria-label={`New collection in ${entry.name}`}
                          title="New collection"
                          onClick={() => startFolder(null, entry.id)}
                        >
                          <FolderPlus size={13} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="reflib-icon-button reflib-small"
                          aria-label={`Rename ${entry.name}`}
                          title="Rename"
                          onClick={() => setRenaming(entry.id)}
                        >
                          <Pencil size={13} aria-hidden="true" />
                        </button>
                        {entry.id !== mainLibraryId ? (
                          <button
                            type="button"
                            className="reflib-icon-button reflib-small"
                            aria-label={`Delete ${entry.name}`}
                            title={`Delete the library (what is in it moves to ${libraries[0].name})`}
                            onClick={() => {
                              if (
                                window.confirm(
                                  `Delete the library “${entry.name}”? Its papers and collections move to “${libraries[0].name}”.`,
                                )
                              ) {
                                open({ kind: "all" });
                                run(window.latexdo.library.deleteLibrary(entry.id));
                              }
                            }}
                          >
                            <X size={13} aria-hidden="true" />
                          </button>
                        ) : null}
                      </span>
                    ) : null}
                  </div>
                )}
                {shut ? null : (
                  <div className="reflib-collection-list">
                    {folderRows
                      .filter(({ collection }) => collection.libraryId === entry.id)
                      .map(({ collection, depth }) => {
                        const target: View = { kind: "collection", id: collection.id };
                        const active = page === "library" && sameView(view, target);
                        if (renaming === collection.id) {
                          return (
                            <NameField
                              key={collection.id}
                              depth={depth + 1}
                              initial={collection.name}
                              label="Collection name"
                              onDone={(name) => {
                                setRenaming(null);
                                if (name && name !== collection.name)
                                  run(
                                    window.latexdo.library.renameCollection(
                                      collection.id,
                                      name,
                                    ),
                                  );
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
                              style={{ paddingLeft: 14 + depth * 14 }}
                              {...drag.folderSource(collection.id)}
                              {...drag.target(target)}
                              onDragEnter={() => {
                                // Waiting over a closed folder opens it.
                                clearTimeout(springRef.current);
                                if (shut)
                                  springRef.current = setTimeout(
                                    () => toggle(collection.id),
                                    700,
                                  );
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
                                <span className="reflib-collection-name">
                                  {collection.name}
                                </span>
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
                                    aria-label={`New collection inside ${collection.name}`}
                                    title="New collection inside this one"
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
                                    title="Delete the collection (its items stay in the library)"
                                    onClick={() => {
                                      if (
                                        window.confirm(
                                          `Delete the collection “${collection.name}”? Its items stay in your library.`,
                                        )
                                      ) {
                                        open({ kind: "all" });
                                        run(
                                          window.latexdo.library.deleteCollection(
                                            collection.id,
                                          ),
                                        );
                                      }
                                    }}
                                  >
                                    <X size={13} aria-hidden="true" />
                                  </button>
                                </span>
                              ) : null}
                            </div>
                            {newCollection?.parentId === collection.id
                              ? newFolderField(depth + 2)
                              : null}
                          </Fragment>
                        );
                      })}
                    {newCollection &&
                    !newCollection.parentId &&
                    newCollection.libraryId === entry.id
                      ? newFolderField(1)
                      : null}
                    {!newCollection && !collections.length ? (
                      <p className="reflib-sidebar-hint">
                        Make a collection, then drag items onto it.
                      </p>
                    ) : null}
                    {navButton(
                      { kind: "unfiled", library: entry.id },
                      "Unfiled",
                      Inbox,
                    )}
                    {own?.groups.length
                      ? navButton(
                          { kind: "duplicates", library: entry.id },
                          "Duplicates",
                          CopyCheck,
                          own.groups.length,
                        )
                      : null}
                    {navButton(
                      { kind: "trash", library: entry.id },
                      "Trash",
                      Trash2,
                      own?.trashed,
                    )}
                  </div>
                )}
              </section>
            );
          })}
        </div>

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
        {page === "library" && openItem ? (
          <PaperReader
            key={reading!.pdf}
            item={openItem}
            attachmentId={reading!.pdf}
            active={active}
            theme={pdfTheme}
            onThemeChange={onPdfThemeChange}
            onClose={() => setReading(null)}
            onToast={report}
          />
        ) : page === "library" ? (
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
            onRead={read}
            onImportPdfs={() =>
              importPdfs(null, view.kind === "collection" ? view.id : null, library)
            }
            checks={checks}
            duplicates={totals.get(library)?.groups ?? []}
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
