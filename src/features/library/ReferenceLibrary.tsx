import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  Ellipsis,
  FolderOpen,
  BookPlus,
  Folder,
  FolderPlus,
  CopyCheck,
  Inbox,
  LibraryBig,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import {
  mainLibraryId,
  type Collection,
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
  existingView,
  folderTrail,
  itemsDragType,
  loadLastView,
  readableAttachment,
  saveLastView,
  viewLibrary,
  visibleItems,
  type View,
} from "./view";
import { ExportDialog } from "./ExportDialog";
import { completeEntry, isIncomplete, localPdfOf, takeOutEntries } from "./itemActions";
import type { PaperPageId } from "./paperPage";
import { PaperReader } from "./PaperReader";
import { usePaperChecks } from "./usePaperChecks";
import { useLibraryDrag, type Undo } from "./useLibraryDrag";
import { LibraryPage } from "./LibraryPage";
import { LibraryGraph } from "./LibraryGraph";
import { onAuthorRequest, takeAuthorRequest } from "./authorRequest";
import {
  onLibraryRequest,
  takeLibraryRequest,
  type LibraryRequest,
} from "./libraryRequest";
import {
  defaultKnowledgeGraphParams,
  type KnowledgeGraphParams,
} from "../graph/knowledgeGraph";
import { LibraryMenu, menuAt, type OpenMenu, type ShowMenu } from "./LibraryMenu";
import {
  AddPapersDialog,
  NewCollectionDialog,
  NewLibraryDialog,
} from "./CollectionDialogs";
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

export interface PaperPage {
  id: PaperPageId;
  label: string;
  icon: LucideIcon;
  count?: number;
  content: React.ReactNode;
}

/** A graph is another way to look at a list: the same place in the sidebar. */
const listOf = (view: View): View =>
  view.kind !== "graph"
    ? view
    : view.collection
      ? { kind: "collection", id: view.collection }
      : { kind: "all", library: view.library };

function sameView(shown: View, b: View) {
  const a = listOf(shown);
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
  onToLatex,
  projectBibliography,
  ownOrcid,
  ownName,
  graphParams = defaultKnowledgeGraphParams,
  onGraphParamsChange = () => undefined,
  paper,
  sidebarStyle,
  splitter,
  pdfTheme = "original",
  onPdfThemeChange,
}: {
  /** Whether the tab is the one shown; pasting works only then. */
  active: boolean;
  /** Cites items in the open paper; absent when no project is open. */
  onCite?: (items: Item[]) => Promise<void>;
  /** Sends a request about the library to the AI chat. */
  onAskAi?: () => void;
  /** The open project's .bib files, to save its references here. */
  /** Makes a LaTeX project of a PDF. */
  onToLatex?: (file: File) => void;
  projectBibliography?: string;
  /** The ORCID iD of the person's profile, to fetch their own papers. */
  ownOrcid?: string;
  /** The name in the person's profile, for the same. */
  ownName?: string;
  /** What links papers in the graph, shared with the project's graph. */
  graphParams?: KnowledgeGraphParams;
  onGraphParamsChange?: (params: KnowledgeGraphParams) => void;
  /** The width every environment's sidebar has, and what changes it. */
  sidebarStyle?: React.CSSProperties;
  splitter?: React.ReactNode;
  /** What there is of the paper being written; absent without a project. */
  paper?: {
    pages: PaperPage[];
    shown: PaperPageId | null;
    onShow: (page: PaperPageId | null) => void;
    /** The assistant beside it all. */
    chat?: { open: boolean; onToggle: () => void };
  };
  /** The background PDFs are read on, shared with the paper's preview. */
  pdfTheme?: PdfReadingTheme;
  onPdfThemeChange?: (theme: PdfReadingTheme) => void;
}) {
  const [view, setView] = useState<View>(loadLastView);
  const paperPage = paper?.pages.find(({ id }) => id === paper.shown);
  /** Whatever is asked of the library is shown, also over a page of the paper. */
  const leavePaper = useRef(() => undefined as void);
  leavePaper.current = () => paper?.onShow(null);
  const [snapshot, setSnapshot] = useState<LibrarySnapshot | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [newCollection, setNewCollection] = useState<{
    parentId: string | null;
    libraryId: string;
    /** Papers to put in it. */
    ids: string[];
  } | null>(null);
  const [filling, setFilling] = useState<string | null>(null);
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const [newLibrary, setNewLibrary] = useState(false);
  const [exporting, setExporting] = useState<{
    items: readonly Item[];
    name: string;
  } | null>(null);
  const [reading, setReading] = useState<{ itemId: string; pdf: string } | null>(null);
  const checks = usePaperChecks();
  const [closed, setClosed] = useState(loadClosedFolders);
  const [toast, setToast] = useState<{ message: string; undo?: Undo } | null>(null);
  const springRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [problem, setProblem] = useState("");

  const snapshotRef = useRef<LibrarySnapshot | null>(null);
  /** Takes in the library as it is now, whoever changed it. */
  const receive = useCallback((next: LibrarySnapshot) => {
    const before = snapshotRef.current;
    snapshotRef.current = next;
    setSnapshot(next);
    setView((current) => existingView(current, before, next));
  }, []);
  const refresh = useCallback(() => {
    void window.latexdo.library
      .snapshot()
      .then((next) => {
        receive(next);
        setProblem("");
      })
      .catch((reason: unknown) => setProblem(errorText(reason)));
  }, [receive]);
  useEffect(() => saveLastView(view), [view]);

  useEffect(() => {
    refresh();
    return window.latexdo.library.onChanged(refresh);
  }, [refresh]);

  /** The paper to have selected in the list or the graph that opens. */
  const [focus, setFocus] = useState<{ itemId: string; id: number }>();
  const open = (next: View, itemId?: string) => {
    leavePaper.current();
    setReading(null);
    setFocus((last) => (itemId ? { itemId, id: (last?.id ?? 0) + 1 } : undefined));
    setView(next);
  };
  /** From the sidebar: whoever looks at a graph gets the next one as a graph. */
  const openPlace = (next: View) =>
    open(
      view.kind !== "graph"
        ? next
        : next.kind === "all"
          ? { kind: "graph", library: next.library }
          : next.kind === "collection"
            ? {
                kind: "graph",
                library: viewLibrary(next, collections),
                collection: next.id,
              }
            : next,
    );

  // "Find my papers", asked for elsewhere in LatexDo.
  const [authorSearch, setAuthorSearch] = useState<{ name: string; id: number }>();
  const searchAuthor = useCallback((name: string) => {
    leavePaper.current();
    setReading(null);
    setView((current) =>
      current.kind === "all" || current.kind === "graph"
        ? { kind: "all", library: current.library }
        : {
            kind: "all",
            library: viewLibrary(current, snapshotRef.current?.collections ?? []),
          },
    );
    setAuthorSearch((last) => ({ name, id: (last?.id ?? 0) + 1 }));
  }, []);
  useEffect(() => {
    const take = () => {
      const name = takeAuthorRequest();
      if (name) searchAuthor(name);
    };
    take();
    return onAuthorRequest(take);
  }, [searchAuthor]);

  // Something of the library asked for elsewhere: the account window, the
  // graph of the paper. A library is also unfolded in the list.
  const libraryListRef = useRef<HTMLDivElement>(null);
  const showRequest = useRef<(request: LibraryRequest) => void>(() => undefined);
  showRequest.current = (request) => {
    if (request.show === "graph") return open({ kind: "graph" });
    if (request.show === "library") {
      open({ kind: "all", library: request.id });
      setClosed(
        (current) => new Set([...current].filter((entry) => entry !== request.id)),
      );
      return;
    }
    run(
      window.latexdo.library.snapshot().then((next) => {
        receive(next);
        const item = next.items.find((entry) => entry.id === request.id);
        if (!item) return;
        open({ kind: "all", library: item.libraryId }, item.id);
        if (request.show === "pdf") read(item);
      }),
    );
  };
  useEffect(() => {
    const take = () => {
      const request = takeLibraryRequest();
      if (request) showRequest.current(request);
    };
    take();
    return onLibraryRequest(take);
  }, []);

  const collections = useMemo(() => snapshot?.collections ?? [], [snapshot]);
  // With several libraries the one on show can be far down the list.
  useEffect(() => {
    libraryListRef.current
      ?.querySelector('[aria-current="page"]')
      ?.scrollIntoView?.({ block: "nearest" });
  }, [view, snapshot]);
  const libraries: LibraryInfo[] = snapshot?.libraries ?? [
    { id: mainLibraryId, name: "My library" },
  ];
  const library = viewLibrary(view, collections);
  /** Per library: what is in it, in its trash, and there twice. */
  const totals = useMemo(() => {
    const byLibrary = new Map<string, Item[]>();
    for (const item of snapshot?.items ?? []) {
      const own = byLibrary.get(item.libraryId);
      if (own) own.push(item);
      else byLibrary.set(item.libraryId, [item]);
    }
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
        receive(await window.latexdo.library.snapshot());
        setReading({ itemId: item.id, pdf: kept });
      }),
    );
  };
  const toLatex = (item: Item) => {
    const pdf = readableAttachment(item);
    if (!pdf || !onToLatex) return setProblem("This item has no PDF yet.");
    run(
      (async () => {
        const id =
          pdf.kind === "link"
            ? await window.latexdo.library.keepPdfCopy(item.id, pdf.id)
            : pdf.id;
        const bytes = await window.latexdo.library.readPdf(item.id, id);
        // Named as arXiv names its files, so that its own source is found.
        const name = `${item.arxiv || item.title.slice(0, 80) || "paper"}.pdf`;
        onToLatex(new File([new Uint8Array(bytes)], name, { type: "application/pdf" }));
      })(),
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
    const active = !paperPage && sameView(view, target);
    return (
      <button
        type="button"
        className={`reflib-nav-item ${active ? "reflib-active" : ""}`}
        aria-current={active ? "page" : undefined}
        onClick={() => openPlace(target)}
        {...drag.target(target)}
      >
        <Icon size={16} aria-hidden="true" />
        <span className="reflib-collection-name">{label}</span>
        {count ? <span className="reflib-nav-badge">{count}</span> : null}
      </button>
    );
  };

  const showMenu: ShowMenu = (event, label, entries) =>
    setMenu({ ...menuAt(event), label, entries });
  const startFolder = (
    parentId: string | null,
    libraryId = library,
    ids: string[] = [],
  ) => setNewCollection({ parentId, libraryId, ids });
  const createFolder = async (name: string, parentId: string | null) => {
    const { libraryId, ids } = newCollection!;
    setNewCollection(null);
    const made = await window.latexdo.library.createCollection(
      name,
      parentId,
      libraryId,
    );
    if (ids.length) await window.latexdo.library.addToCollection(ids, made.id);
    receive(await window.latexdo.library.snapshot());
    // Shown in the list, whatever was folded away above it.
    setClosed((current) => {
      const next = new Set(current);
      next.delete(libraryId);
      if (parentId)
        for (const { id } of folderTrail(collections, parentId)) next.delete(id);
      return next;
    });
    open({ kind: "collection", id: made.id });
  };
  const fill = async (ids: string[], id: string) => {
    setFilling(null);
    await window.latexdo.library.addToCollection(ids, id);
    const name = collections.find((entry) => entry.id === id)?.name;
    report(
      `Added ${ids.length} ${ids.length === 1 ? "paper" : "papers"} to ${name}.`,
      () => window.latexdo.library.removeFromCollection(ids, id),
    );
  };
  const takeOut = (target: View, name: string) => {
    const papers = visibleItems(
      snapshot?.items ?? [],
      collections,
      target,
      "",
      null,
      "added",
    );
    const unknown = papers.filter(isIncomplete).slice(0, 25);
    return [
      ...(unknown.length
        ? [
            completeEntry(() => {
              // What is found is shown with the papers.
              open(target);
              for (const item of unknown) void checks.check(item, localPdfOf(item)?.id);
            }),
          ]
        : []),
      ...takeOutEntries(
        papers,
        name,
        (work) => run(work.then((said) => said && report(said))),
        (items) => setExporting({ items, name }),
      ),
    ];
  };
  const collectionMenu = (
    event: React.MouseEvent<HTMLElement>,
    { id, name, parentId, libraryId }: Collection,
  ) =>
    showMenu(event, name, [
      {
        label: "Add papers from your library…",
        icon: BookPlus,
        run: () => setFilling(id),
      },
      {
        label: "New collection inside…",
        icon: FolderPlus,
        run: () => startFolder(id, libraryId),
      },
      ...takeOut({ kind: "collection", id }, name),
      { label: "Rename", icon: Pencil, run: () => setRenaming(id) },
      {
        label: "Delete the collection…",
        icon: Trash2,
        danger: true,
        run: () => {
          if (
            !window.confirm(
              `Delete the collection “${name}”? Its items stay in your library.`,
            )
          )
            return;
          if (view.kind === "collection" && view.id === id)
            open(
              parentId
                ? { kind: "collection", id: parentId }
                : { kind: "all", library: libraryId },
            );
          run(window.latexdo.library.deleteCollection(id));
        },
      },
    ]);
  const libraryMenu = (event: React.MouseEvent<HTMLElement>, entry: LibraryInfo) =>
    showMenu(event, entry.name, [
      {
        label: "New collection…",
        icon: FolderPlus,
        run: () => startFolder(null, entry.id),
      },
      ...takeOut({ kind: "all", library: entry.id }, entry.name),
      { label: "Rename", icon: Pencil, run: () => setRenaming(entry.id) },
      ...(entry.id === mainLibraryId
        ? []
        : [
            {
              label: "Delete the library…",
              icon: Trash2,
              danger: true,
              run: () => {
                if (
                  !window.confirm(
                    `Delete the library “${entry.name}”? Its papers and collections move to “${libraries[0].name}”.`,
                  )
                )
                  return;
                if (library === entry.id) open({ kind: "all" });
                run(window.latexdo.library.deleteLibrary(entry.id));
              },
            },
          ]),
    ]);
  // A deleted collection's graph is the whole library's.
  const graphCollection =
    view.kind === "graph"
      ? collections.find((entry) => entry.id === view.collection)
      : undefined;
  const graphItems = useMemo(
    () =>
      view.kind !== "graph"
        ? []
        : visibleItems(
            snapshot?.items ?? [],
            collections,
            graphCollection
              ? { kind: "collection", id: graphCollection.id }
              : { kind: "all", library: view.library },
            "",
            null,
            "added",
          ),
    [collections, graphCollection, snapshot, view],
  );
  const fillingCollection = collections.find((entry) => entry.id === filling);

  return (
    <div className="reflib-shell">
      <nav
        className="reflib-sidebar"
        data-tour-id="library-list"
        aria-label="Reference library"
        style={sidebarStyle}
      >
        {paper ? (
          <section className="reflib-paper" aria-label="This paper">
            <div className="reflib-nav-section">This paper</div>
            {paper.pages.map(({ id, label, icon: Icon, count }) => (
              <button
                key={id}
                type="button"
                className={`reflib-nav-item ${paperPage?.id === id ? "reflib-active" : ""}`}
                aria-current={paperPage?.id === id ? "page" : undefined}
                onClick={() => paper.onShow(id)}
              >
                <Icon size={16} aria-hidden="true" />
                <span className="reflib-collection-name">{label}</span>
                {count ? (
                  <span className="reflib-nav-badge" aria-hidden="true">
                    {count}
                  </span>
                ) : null}
              </button>
            ))}
            {paper.chat ? (
              <button
                type="button"
                className="reflib-nav-item"
                aria-pressed={paper.chat.open}
                onClick={paper.chat.onToggle}
              >
                <Sparkles size={16} aria-hidden="true" />
                <span className="reflib-collection-name">AI assistant</span>
              </button>
            ) : null}
          </section>
        ) : null}
        <div className="reflib-nav-section reflib-libraries-head">
          {libraries.length > 1 ? "Libraries" : "Library"}
          <button
            type="button"
            className="reflib-icon-button reflib-small"
            aria-label="New library"
            title="New library"
            onClick={() => setNewLibrary(true)}
          >
            <Plus size={15} aria-hidden="true" />
          </button>
        </div>
        <div className="reflib-libraries" ref={libraryListRef}>
          {libraries.map((entry) => {
            const own = totals.get(entry.id);
            const target: View = { kind: "all", library: entry.id };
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
                  <div
                    className="reflib-collection-row reflib-library-row"
                    onContextMenu={(event) => libraryMenu(event, entry)}
                  >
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
                      own?.live,
                    )}
                    <span className="reflib-collection-actions">
                      <button
                        type="button"
                        className="reflib-icon-button reflib-small"
                        aria-label={`More for ${entry.name}`}
                        aria-haspopup="menu"
                        onClick={(event) => libraryMenu(event, entry)}
                      >
                        <Ellipsis size={15} aria-hidden="true" />
                      </button>
                    </span>
                  </div>
                )}
                {shut ? null : (
                  <div className="reflib-collection-list">
                    {folderRows
                      .filter(({ collection }) => collection.libraryId === entry.id)
                      .map(({ collection, depth }) => {
                        const target: View = { kind: "collection", id: collection.id };
                        const active = !paperPage && sameView(view, target);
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
                          <div
                            key={collection.id}
                            onContextMenu={(event) => collectionMenu(event, collection)}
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
                              onClick={() => openPlace(target)}
                              onDoubleClick={() => setRenaming(collection.id)}
                            >
                              <span className="reflib-folder-icon">
                                <Folder size={16} aria-hidden="true" />
                                <FolderOpen size={16} aria-hidden="true" />
                              </span>
                              <span className="reflib-collection-name">
                                {collection.name}
                              </span>
                              {counts.get(collection.id) ? (
                                <span className="reflib-nav-badge" aria-hidden="true">
                                  {counts.get(collection.id)}
                                </span>
                              ) : null}
                            </button>
                            <span className="reflib-collection-actions">
                              <button
                                type="button"
                                className="reflib-icon-button reflib-small"
                                aria-label={`New collection inside ${collection.name}`}
                                title="New collection inside this one"
                                onClick={() => startFolder(collection.id, entry.id)}
                              >
                                <FolderPlus size={14} aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                className="reflib-icon-button reflib-small"
                                aria-label={`More for ${collection.name}`}
                                aria-haspopup="menu"
                                onClick={(event) => collectionMenu(event, collection)}
                              >
                                <Ellipsis size={15} aria-hidden="true" />
                              </button>
                            </span>
                          </div>
                        );
                      })}
                    <NewCollectionRow
                      library={entry.name}
                      takesPapers={library === entry.id && view.kind !== "trash"}
                      onNew={(ids) => startFolder(null, entry.id, ids)}
                    />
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
      </nav>
      {splitter ?? <span />}
      {paperPage ? <div className="reflib-paper-page">{paperPage.content}</div> : null}
      <div className="reflib-main reflib-list-main" hidden={Boolean(paperPage)}>
        {openItem ? (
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
        ) : view.kind === "graph" && snapshot && !problem ? (
          <LibraryGraph
            key={`${graphCollection?.id ?? library}:${focus?.id ?? 0}`}
            selected={focus?.itemId}
            onShowList={() => open(listOf(view))}
            onShowItem={(item) => open(listOf(view), item.id)}
            onRead={read}
            items={graphItems}
            name={
              graphCollection?.name ??
              libraries.find((entry) => entry.id === library)?.name ??
              "My library"
            }
            libraryId={library}
            params={graphParams}
            onParamsChange={onGraphParamsChange}
            onCite={onCite}
            discover={view.discover}
            trail={
              graphCollection
                ? [
                    {
                      name:
                        libraries.find((entry) => entry.id === library)?.name ??
                        "My library",
                      onOpen: () => open({ kind: "graph", library }),
                    },
                    ...folderTrail(collections, graphCollection.id)
                      .slice(0, -1)
                      .map(({ id, name }) => ({
                        name,
                        onOpen: () => open({ kind: "graph", library, collection: id }),
                      })),
                  ]
                : undefined
            }
            onFindPapers={() => searchAuthor(ownName ?? "")}
            onProblem={setProblem}
            onToast={report}
          />
        ) : (
          <LibraryPage
            snapshot={snapshot}
            view={view}
            active={active}
            problem={problem}
            onProblem={setProblem}
            onCite={onCite}
            onAskAi={onAskAi}
            onOpen={open}
            focus={focus}
            onNewFolder={(ids) => startFolder(null, library, ids)}
            onExport={(items, name) => setExporting({ items, name })}
            onFill={setFilling}
            onMenu={showMenu}
            onRead={read}
            onToLatex={onToLatex ? toLatex : undefined}
            onImportPdfs={() =>
              importPdfs(null, view.kind === "collection" ? view.id : null, library)
            }
            checks={checks}
            duplicates={totals.get(library)?.groups ?? []}
            drag={drag}
            onToast={report}
            projectBibliography={projectBibliography}
            ownOrcid={ownOrcid}
            ownName={ownName}
            authorSearch={authorSearch}
          />
        )}
      </div>
      {newLibrary ? (
        <NewLibraryDialog
          libraries={libraries}
          onCreate={(name) => {
            setNewLibrary(false);
            run(
              window.latexdo.library
                .createLibrary(name)
                .then(({ id }) => open({ kind: "all", library: id })),
            );
          }}
          onClose={() => setNewLibrary(false)}
        />
      ) : null}
      {newCollection ? (
        <NewCollectionDialog
          collections={collections}
          libraryId={newCollection.libraryId}
          libraryName={
            libraries.find((entry) => entry.id === newCollection.libraryId)?.name ??
            "My library"
          }
          parentId={newCollection.parentId}
          paperCount={newCollection.ids.length}
          onCreate={(name, parentId) => run(createFolder(name, parentId))}
          onClose={() => setNewCollection(null)}
        />
      ) : null}
      {fillingCollection ? (
        <AddPapersDialog
          collection={fillingCollection}
          items={snapshot?.items ?? []}
          collections={collections}
          onAdd={(ids) => run(fill(ids, fillingCollection.id))}
          onClose={() => setFilling(null)}
        />
      ) : null}
      {exporting ? (
        <ExportDialog
          {...exporting}
          onRun={(work) => run(work.then((said) => said && report(said)))}
          onClose={() => setExporting(null)}
        />
      ) : null}
      {menu ? <LibraryMenu menu={menu} onClose={() => setMenu(null)} /> : null}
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

/** Always in sight under the collections; papers can be dropped on it, too. */
function NewCollectionRow({
  library,
  takesPapers,
  onNew,
}: {
  library: string;
  takesPapers: boolean;
  onNew: (ids: string[]) => void;
}) {
  const [over, setOver] = useState(false);
  return (
    <button
      type="button"
      className="reflib-nav-item reflib-new-collection"
      aria-label={`New collection in ${library}`}
      data-drop={over || undefined}
      onClick={() => onNew([])}
      onDragOver={(event) => {
        if (!takesPapers || ![...event.dataTransfer.types].includes(itemsDragType))
          return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        setOver(false);
        const dragged = event.dataTransfer.getData(itemsDragType);
        if (!takesPapers || !dragged) return;
        event.preventDefault();
        onNew(JSON.parse(dragged) as string[]);
      }}
    >
      <Plus size={16} aria-hidden="true" />
      <span className="reflib-collection-name">
        {over ? "New collection with these" : "New collection"}
      </span>
    </button>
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
