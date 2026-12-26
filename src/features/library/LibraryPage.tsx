import { uiLocale } from "../../uiLocale";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArchiveRestore,
  BookDown,
  BookOpen,
  BookPlus,
  BookOpenCheck,
  ChevronDown,
  ChevronUp,
  CloudDownload,
  CopyCheck,
  Copy,
  FileDown,
  FileText,
  FileUp,
  FileCode2,
  Folder,
  FolderMinus,
  FolderPlus,
  Import,
  Link2,
  List,
  Paperclip,
  Plus,
  Quote,
  Search,
  Sparkles,
  SquarePen,
  Trash2,
  Waypoints,
} from "lucide-react";
import type {
  AddOutcome,
  ExportFormat,
  ImportResult,
  Item,
  LibrarySnapshot,
  SourceKind,
} from "../../../electron/library/types";
import { errorText, IconButton, LoadingLine, Notice } from "./ui";
import {
  collectionTree,
  creatorSummary,
  folderPath,
  folderTrail,
  itemsDragType,
  progressOf,
  tagCounts,
  typeIcons,
  typeLabels,
  viewLibrary,
  visibleItems,
  year,
  type ReadingStatus,
  type SortKey,
  type View,
} from "./view";
import { CommentsRows } from "./CommentsMenu";
import { DuplicatesView } from "./DuplicatesView";
import { PaperChecksPanel } from "./PaperChecksPanel";
import { ProgressRing } from "./ReadingProgress";
import type { PaperCheck, PaperChecks } from "./usePaperChecks";
import { isPastedReference } from "./citeFromLibrary";
import { ItemPane } from "./ItemPane";
import { SourcePanel, sourceOf } from "./SourcePanel";
import type { LibraryDrag, Report } from "./useLibraryDrag";
import type { ShowMenu } from "./LibraryMenu";

/** The table's columns that sort it, and which way round each one starts. */
const columns: Array<{ key: SortKey; label: string; ascending?: boolean }> = [
  { key: "title", label: "Title", ascending: true },
  { key: "creator", label: "Creator", ascending: true },
  { key: "year", label: "Year" },
  { key: "added", label: "Added" },
  { key: "read", label: "Last read" },
];

const shortDate = (time: string) =>
  time ? new Date(time).toLocaleDateString(uiLocale(), { dateStyle: "short" }) : "";

/** Rows drawn at once; a library can hold thousands. */
const pageSize = 300;

export const exportLabels: Record<ExportFormat, string> = {
  bibtex: "BibTeX (.bib)",
  biblatex: "biblatex (.bib)",
  "csl-json": "CSL-JSON",
  ris: "RIS",
};

const importSummary = (verb: string, result: ImportResult) =>
  `${verb} ${result.added} ${result.added === 1 ? "item" : "items"}` +
  (result.duplicates ? `, ${result.duplicates} already in the library` : "") +
  (result.failed ? `, ${result.failed} unreadable` : "") +
  ".";

function viewTitle(snapshot: LibrarySnapshot | null, view: View): string {
  if (view.kind === "collection")
    return (
      snapshot?.collections.find((entry) => entry.id === view.id)?.name ?? "Collection"
    );
  if (view.kind === "all")
    return (
      snapshot?.libraries.find((entry) => entry.id === viewLibrary(view, []))?.name ??
      "My library"
    );
  return {
    unfiled: "Unfiled",
    duplicates: "Duplicates",
    trash: "Trash",
    graph: "Knowledge graph",
  }[view.kind];
}

export function LibraryPage({
  snapshot,
  view,
  active,
  problem,
  onProblem,
  onCite,
  onAskAi,
  onOpen,
  focus,
  onNewFolder,
  onFill,
  onMenu,
  drag,
  onToast,
  projectBibliography = "",
  ownOrcid,
  ownName,
  authorSearch,
  onRead,
  onToLatex,
  onImportPdfs,
  checks,
  duplicates,
}: {
  snapshot: LibrarySnapshot | null;
  view: View;
  active: boolean;
  problem: string;
  onProblem: (message: string) => void;
  onCite?: (items: Item[]) => Promise<void>;
  /** Opens the AI chat, ready to work on the library. */
  onAskAi?: () => void;
  onOpen: (view: View, itemId?: string) => void;
  /** The paper to select; a new `id` for each request. */
  focus?: { itemId: string; id: number };
  /** Starts a collection, with these papers in it. */
  onNewFolder: (ids: string[]) => void;
  /** Picks papers of the library for a collection. */
  onFill: (collectionId: string) => void;
  onMenu: ShowMenu;
  drag: LibraryDrag;
  onToast: Report;
  projectBibliography?: string;
  ownOrcid?: string;
  /** The name in the person's profile. */
  ownName?: string;
  /** Look up this author's papers now; a new `id` for each request. */
  authorSearch?: { name: string; id: number };
  /** Opens an item's PDF in the reader. */
  onRead: (item: Item, attachmentId?: string) => void;
  onToLatex?: (item: Item) => void;
  onImportPdfs: () => void;
  checks: PaperChecks;
  /** Items of this library that are the same paper. */
  duplicates: Item[][];
}) {
  const [search, setSearch] = useState("");
  const [tag, setTag] = useState<string | null>(null);
  const [sort, setSort] = useState<SortKey>("added");
  const [reversed, setReversed] = useState(false);
  const [status, setStatus] = useState<ReadingStatus | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [anchor, setAnchor] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [addText, setAddText] = useState("");
  const [outcomes, setOutcomes] = useState<AddOutcome[]>([]);
  const [busy, setBusy] = useState("");
  const [exportOpen, setExportOpen] = useState(false);
  const [visibleCount, setVisibleCount] = useState(pageSize);
  const [source, setSource] = useState<{
    text: string;
    kind: SourceKind;
    search?: boolean;
  } | null>(null);
  const searchedFor = useRef(0);
  useEffect(() => {
    if (!authorSearch || searchedFor.current === authorSearch.id) return;
    searchedFor.current = authorSearch.id;
    setSource({ text: authorSearch.name, kind: "author", search: true });
  }, [authorSearch]);
  const addRef = useRef<HTMLTextAreaElement>(null);

  const items = useMemo(() => snapshot?.items ?? [], [snapshot]);
  const collections = useMemo(() => snapshot?.collections ?? [], [snapshot]);
  const list = useMemo(() => {
    const sorted = visibleItems(items, collections, view, search, tag, sort, status);
    return reversed ? sorted.reverse() : sorted;
  }, [items, collections, view, search, tag, sort, reversed, status]);
  const libraryId = viewLibrary(view, collections);
  const libraries = snapshot?.libraries ?? [];
  const tags = useMemo(
    () => tagCounts(items.filter((item) => item.libraryId === libraryId)).slice(0, 40),
    [items, libraryId],
  );
  // Papers begun and not finished, the last one opened first.
  const begun = useMemo(
    () =>
      view.kind === "all"
        ? visibleItems(items, collections, view, "", null, "read", "reading").slice(
            0,
            4,
          )
        : [],
    [items, collections, view],
  );
  const collectionId = view.kind === "collection" ? view.id : null;

  // Leaving a view clears what was picked in it.
  useEffect(() => {
    setSelected([]);
    setTag(null);
    setStatus(null);
  }, [view]);

  // A paper asked for elsewhere: selected, and in sight.
  const listRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!focus) return;
    setSearch("");
    setSelected([focus.itemId]);
    setAnchor(focus.itemId);
    const timer = setTimeout(
      () =>
        listRef.current
          ?.querySelector('[aria-selected="true"]')
          ?.scrollIntoView?.({ block: "center" }),
      60,
    );
    return () => clearTimeout(timer);
  }, [focus]);

  // Items that left the view (trashed, removed) are no longer selected.
  useEffect(() => {
    const shown = new Set(list.map((item) => item.id));
    setSelected((current) => {
      const next = current.filter((id) => shown.has(id));
      return next.length === current.length ? current : next;
    });
  }, [list]);

  useEffect(
    () => setVisibleCount(pageSize),
    [view, search, tag, sort, reversed, status],
  );

  const run = async (label: string, work: () => Promise<unknown>) => {
    setBusy(label);
    onProblem("");
    try {
      await work();
    } catch (reason) {
      onProblem(errorText(reason));
    } finally {
      setBusy("");
    }
  };

  const add = (text: string) => {
    // An ORCID iD or a list's address names many papers: show them first.
    const kind = sourceOf(text);
    if (kind) {
      setSource({ text: text.trim(), kind });
      setAddText("");
      setAdding(false);
      return Promise.resolve();
    }
    return run("Looking up…", async () => {
      const result = await window.latexdo.library.add(text, collectionId, libraryId);
      setOutcomes(result);
      const added = result.filter((outcome) => outcome.itemId);
      if (added.length) setSelected([added[0].itemId!]);
      if (result.every((outcome) => outcome.status !== "failed")) {
        setAddText("");
        setAdding(false);
      }
    });
  };

  // A DOI or link pasted anywhere on the page is added, no field needed first.
  const pasteRef = useRef<(text: string) => boolean>(() => false);
  pasteRef.current = (text) => {
    if (view.kind === "trash" || busy || !(isPastedReference(text) || sourceOf(text)))
      return false;
    void add(text);
    return true;
  };
  useEffect(() => {
    if (!active) return;
    const paste = (event: ClipboardEvent) => {
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable || target.closest("input, textarea, select"))
      )
        return;
      if (pasteRef.current(event.clipboardData?.getData("text/plain") ?? ""))
        event.preventDefault();
    };
    window.addEventListener("paste", paste);
    return () => window.removeEventListener("paste", paste);
  }, [active]);

  const select = (item: Item, event: React.MouseEvent | React.KeyboardEvent) => {
    if (event.shiftKey && anchor) {
      const from = list.findIndex((entry) => entry.id === anchor);
      const to = list.findIndex((entry) => entry.id === item.id);
      if (from >= 0 && to >= 0) {
        const [start, end] = from < to ? [from, to] : [to, from];
        setSelected(list.slice(start, end + 1).map((entry) => entry.id));
        return;
      }
    }
    if (event.metaKey || event.ctrlKey) {
      setSelected((current) =>
        current.includes(item.id)
          ? current.filter((id) => id !== item.id)
          : [...current, item.id],
      );
    } else {
      setSelected([item.id]);
    }
    setAnchor(item.id);
  };

  const filtered = Boolean(search || tag || status);
  const exported = selected.length
    ? list.filter((item) => selected.includes(item.id))
    : list;
  const exportName = viewTitle(snapshot, view);

  const acceptMatches = (accepted: PaperCheck[], writeToPdf: boolean) =>
    run("Saving…", async () => {
      const unwritten: string[] = [];
      for (const { itemId, match, imported } of accepted) {
        if (!match) continue;
        await window.latexdo.library.update(itemId, match.details);
        // A paper already in the library may be cited by its key.
        if (imported) await window.latexdo.library.regenerateKey(itemId);
        checks.dismiss(itemId);
        const pdf = items
          .find((item) => item.id === itemId)
          ?.attachments.find(
            (entry) =>
              entry.kind === "stored" && entry.contentType === "application/pdf",
          );
        if (writeToPdf && pdf)
          await window.latexdo.library
            .writePdfInfo(itemId, pdf.id)
            // Signed and protected PDFs are left alone; the item has it all.
            .catch((reason: unknown) => unwritten.push(errorText(reason)));
      }
      onToast(
        `Updated ${accepted.length} ${accepted.length === 1 ? "paper" : "papers"}.` +
          (unwritten.length
            ? ` ${unwritten.length === 1 ? "One PDF" : `${unwritten.length} PDFs`} kept as it was: ${unwritten[0]}`
            : ""),
      );
    });

  const exportItems = (format: ExportFormat, target: "copy" | "file") =>
    run("Exporting…", async () => {
      setExportOpen(false);
      const ids = exported.map((item) => item.id);
      if (target === "copy") {
        await navigator.clipboard.writeText(
          await window.latexdo.library.exportText(ids, format),
        );
        onToast(
          `Copied ${ids.length} ${ids.length === 1 ? "reference" : "references"} as ${exportLabels[format]}.`,
        );
      } else {
        const file = await window.latexdo.library.exportFile(ids, format, exportName);
        if (file) onToast(`Saved ${file}`);
      }
    });

  const importReferences = (source: () => Promise<ImportResult | null>) =>
    run("Importing…", async () => {
      const result = await source();
      if (result) {
        onToast(importSummary("Imported", result));
      }
    });

  const selectedItems = list.filter((item) => selected.includes(item.id));
  const single = selectedItems.length === 1 ? selectedItems[0] : null;
  const trash = view.kind === "trash";
  const trail = collectionId ? folderTrail(collections, collectionId) : [];
  // Like a file manager: the folders in here come before the items.
  const folders =
    (view.kind === "all" || collectionId) && !filtered
      ? collections
          .filter(
            (folder) =>
              folder.parentId === collectionId && folder.libraryId === libraryId,
          )
          .sort((a, b) => a.name.localeCompare(b.name))
      : [];
  /** The right-click menu of papers: above all, which collections they are in. */
  const itemMenu = (event: React.MouseEvent<HTMLElement>, item: Item) => {
    const ids = selected.includes(item.id) ? selected : [item.id];
    if (ids !== selected) setSelected(ids);
    const chosen = list.filter((entry) => ids.includes(entry.id));
    const label = chosen.length > 1 ? `${chosen.length} papers` : item.title;
    if (trash)
      return onMenu(event, label, [
        {
          label: "Restore",
          icon: ArchiveRestore,
          run: () =>
            void run("Restoring…", () => window.latexdo.library.trash(ids, false)),
        },
      ]);
    onMenu(event, label, [
      ...(chosen.length === 1 && item.attachments.length
        ? [
            { label: "Read", icon: BookOpen, run: () => onRead(item) },
            ...(onToLatex
              ? [
                  {
                    label: "Turn into LaTeX",
                    icon: FileCode2,
                    run: () => onToLatex(item),
                  },
                ]
              : []),
          ]
        : []),
      ...(onCite
        ? [
            {
              label: "Cite in paper",
              icon: Quote,
              run: () => void run("Citing…", () => onCite(chosen)),
            },
          ]
        : []),
      { heading: "In collections" },
      ...collectionTree(collections)
        .filter(({ collection }) => collection.libraryId === libraryId)
        .map(({ collection: { id, name } }) => {
          const missing = chosen
            .filter((entry) => !entry.collections.includes(id))
            .map((entry) => entry.id);
          const add = missing.length > 0;
          const changed = add ? missing : ids;
          const put = () => window.latexdo.library.addToCollection(changed, id);
          const take = () => window.latexdo.library.removeFromCollection(changed, id);
          return {
            label: folderPath(collections, id),
            icon: Folder,
            checked: !add,
            run: () =>
              void run("Saving…", async () => {
                await (add ? put() : take());
                onToast(
                  `${add ? "Added" : "Removed"} ${changed.length} ${changed.length === 1 ? "paper" : "papers"} ${add ? "to" : "from"} ${name}.`,
                  add ? take : put,
                );
              }),
          };
        }),
      {
        label: `New collection with ${chosen.length > 1 ? "these" : "this paper"}…`,
        icon: FolderPlus,
        run: () => onNewFolder(ids),
      },
      { heading: "" },
      {
        label: "Move to trash",
        icon: Trash2,
        danger: true,
        run: () => drag.trashItems(ids),
      },
    ]);
  };

  const exportScope = selected.length
    ? `${selected.length} selected`
    : filtered
      ? `${list.length} shown`
      : exportName;

  return (
    <div
      className="reflib-library"
      {...(view.kind === "duplicates" ? {} : drag.target(view, "page"))}
    >
      <header className="reflib-library-header">
        <div className="reflib-library-title">
          {trail.length ? (
            <nav className="reflib-trail" aria-label="Collection path">
              <button
                type="button"
                className="reflib-link-button"
                onClick={() => onOpen({ kind: "all", library: libraryId })}
              >
                {viewTitle(snapshot, { kind: "all", library: libraryId })}
              </button>
              {trail.slice(0, -1).map((folder) => (
                <span key={folder.id}>
                  /{" "}
                  <button
                    type="button"
                    className="reflib-link-button"
                    aria-label={`Go to ${folder.name}`}
                    onClick={() => onOpen({ kind: "collection", id: folder.id })}
                    {...drag.target({ kind: "collection", id: folder.id }, "trail")}
                  >
                    {folder.name}
                  </button>
                </span>
              ))}
              <span>/</span>
            </nav>
          ) : null}
          <h1>{viewTitle(snapshot, view)}</h1>
          {view.kind === "duplicates" ? null : (
            <span className="reflib-muted">
              {list.length} {list.length === 1 ? "item" : "items"}
            </span>
          )}
        </div>
        {view.kind === "all" || view.kind === "collection" ? (
          <div className="reflib-looks" role="group" aria-label="Show as">
            <button type="button" aria-pressed="true" title="The papers in a table">
              <List size={14} aria-hidden="true" /> List
            </button>
            <button
              type="button"
              aria-pressed="false"
              title="Knowledge graph: how these papers are connected"
              onClick={() =>
                onOpen({
                  kind: "graph",
                  library: libraryId,
                  collection: collectionId ?? undefined,
                })
              }
            >
              <Waypoints size={14} aria-hidden="true" /> Graph
            </button>
          </div>
        ) : null}
        <div className="reflib-toolbar" role="toolbar" aria-label="Library actions">
          {!trash ? (
            <>
              <div className="reflib-tool-group">
                <IconButton
                  icon={Plus}
                  tone="primary"
                  label="Add by identifier or link"
                  hint="Paste a DOI, an arXiv ID, an ISBN or a link"
                  aria-expanded={adding}
                  onClick={() => {
                    setAdding((open) => !open);
                    setTimeout(() => addRef.current?.focus(), 0);
                  }}
                />
                <IconButton
                  icon={FileUp}
                  label="Add PDFs"
                  hint="Copies them from this computer and looks each paper up online"
                  onClick={onImportPdfs}
                />
                <IconButton
                  icon={CloudDownload}
                  label="Get from ORCID, arXiv…"
                  hint="All the papers of an author by name, a topic, a Zotero group or a .bib link"
                  aria-expanded={Boolean(source)}
                  onClick={() =>
                    setSource((open) =>
                      open ? null : { text: ownName ?? "", kind: "author" },
                    )
                  }
                />
                <IconButton
                  icon={Import}
                  label="Import"
                  hint="From a .bib file, CSL-JSON or a LatexDo library"
                  onClick={() =>
                    void importReferences(() =>
                      window.latexdo.library.importFile(collectionId, libraryId),
                    )
                  }
                />
                <IconButton
                  icon={SquarePen}
                  label="New item"
                  hint="An empty item to fill in by hand"
                  onClick={() =>
                    void run("Creating…", async () =>
                      setSelected([
                        await window.latexdo.library.create(collectionId, libraryId),
                      ]),
                    )
                  }
                />
                {projectBibliography.trim() ? (
                  <IconButton
                    icon={BookDown}
                    label="Add this project's references"
                    hint="Saves the open project's references here; its .bib files stay as they are"
                    onClick={() =>
                      void importReferences(() =>
                        window.latexdo.library.importText(
                          projectBibliography,
                          collectionId,
                          libraryId,
                        ),
                      )
                    }
                  />
                ) : null}
              </div>
              <div className="reflib-tool-group">
                {collectionId ? (
                  <IconButton
                    icon={BookPlus}
                    label="Add papers from your library"
                    hint="Puts papers you already have in this collection"
                    onClick={() => onFill(collectionId)}
                  />
                ) : null}
                <IconButton
                  icon={FolderPlus}
                  label="New collection"
                  hint="A folder for papers that belong together"
                  onClick={() => onNewFolder([])}
                />
                {duplicates.length && view.kind !== "duplicates" ? (
                  <IconButton
                    icon={CopyCheck}
                    label="Fix duplicates"
                    hint="Papers that are here more than once: merge them into one"
                    badge={duplicates.length}
                    onClick={() => onOpen({ kind: "duplicates", library: libraryId })}
                  />
                ) : null}
                {onAskAi ? (
                  <IconButton
                    icon={Sparkles}
                    label="Ask AI"
                    hint="Opens the AI chat: it finds papers, adds them and sorts them for you"
                    onClick={onAskAi}
                  />
                ) : null}
              </div>
            </>
          ) : (
            // The one thing here that cannot be undone keeps its words.
            <button
              type="button"
              className="reflib-button reflib-danger"
              disabled={!list.length}
              onClick={() => {
                if (
                  window.confirm(
                    `Delete ${list.length} ${list.length === 1 ? "item" : "items"} for good, with the PDFs kept in the library?`,
                  )
                )
                  void run("Emptying…", () =>
                    // Of this library, and only what is shown.
                    window.latexdo.library.emptyTrash(list.map((item) => item.id)),
                  );
              }}
            >
              Empty trash
            </button>
          )}
          {view.kind === "duplicates" ? null : (
            <div className="reflib-menu-anchor reflib-tool-group">
              <IconButton
                icon={FileDown}
                label={`Bibliography: ${exportScope}`}
                hint="Copy or save it as BibTeX, RIS and more"
                aria-haspopup="menu"
                aria-expanded={exportOpen}
                disabled={!list.length}
                badge={selected.length > 1 ? selected.length : 0}
                onClick={() => setExportOpen((open) => !open)}
              />
              {exportOpen ? (
                <div
                  className="reflib-menu"
                  role="menu"
                  onMouseLeave={() => setExportOpen(false)}
                >
                  <p className="reflib-menu-title">Bibliography: {exportScope}</p>
                  {(Object.keys(exportLabels) as ExportFormat[]).map((format) => (
                    <div className="reflib-menu-row" key={format}>
                      <span>{exportLabels[format]}</span>
                      <button
                        type="button"
                        role="menuitem"
                        className="reflib-link-button"
                        aria-label={`Copy as ${exportLabels[format]}`}
                        onClick={() => void exportItems(format, "copy")}
                      >
                        Copy
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        className="reflib-link-button"
                        aria-label={`Save as ${exportLabels[format]}`}
                        onClick={() => void exportItems(format, "file")}
                      >
                        Save…
                      </button>
                    </div>
                  ))}
                  {exported.some((item) => item.annotations.length) ? (
                    <CommentsRows
                      items={exported}
                      name={exportName}
                      onToast={onToast}
                      onDone={() => setExportOpen(false)}
                    />
                  ) : null}
                </div>
              ) : null}
            </div>
          )}
          {collectionId && libraries.length > 1 ? (
            <select
              className="reflib-input reflib-move-library"
              aria-label="Move this collection to another library"
              value=""
              onChange={(event) =>
                drag.moveFolder(collectionId, null, event.target.value)
              }
            >
              <option value="">Move collection to…</option>
              {libraries
                .filter((entry) => entry.id !== libraryId)
                .map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.name}
                  </option>
                ))}
            </select>
          ) : null}
        </div>
        {view.kind === "duplicates" ? null : (
          <div className="reflib-list-controls">
            {trash ? null : (
              <select
                className="reflib-input reflib-status-filter"
                aria-label="Reading status"
                value={status ?? ""}
                onChange={(event) =>
                  setStatus((event.target.value || null) as ReadingStatus | null)
                }
              >
                <option value="">Read or not</option>
                <option value="new">To read</option>
                <option value="reading">Reading</option>
                <option value="finished">Read</option>
              </select>
            )}
            <label className="reflib-search">
              <Search size={14} aria-hidden="true" />
              <span className="reflib-sr-only">Search</span>
              <input
                className="reflib-input"
                type="search"
                placeholder="Search"
                title="Titles, authors, DOIs, tags, notes"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
          </div>
        )}
      </header>

      {source && !trash ? (
        <SourcePanel
          key={`${source.kind}:${source.text}:${searchedFor.current}`}
          collections={collections}
          collectionId={collectionId}
          libraryId={libraryId}
          ownOrcid={ownOrcid}
          ownName={ownName}
          initial={source}
          onClose={() => setSource(null)}
          onAdded={(result, folder, kind) => {
            setSource(null);
            // Someone's papers are best seen together: their graph is ready.
            if (kind === "author")
              onOpen({
                kind: "graph",
                library: libraryId,
                collection: folder ?? undefined,
              });
            else if (folder) onOpen({ kind: "collection", id: folder });
            onToast(importSummary("Added", result));
          }}
        />
      ) : null}

      {adding ? (
        <form
          className="reflib-add-panel reflib-card"
          onSubmit={(event) => {
            event.preventDefault();
            if (addText.trim() && !busy) void add(addText);
          }}
        >
          <label htmlFor="reflib-add-text">
            Paste DOIs, ISBNs, arXiv IDs, PubMed IDs or links to articles — one or many.
          </label>
          <textarea
            id="reflib-add-text"
            ref={addRef}
            className="reflib-input reflib-add-input"
            rows={3}
            spellCheck={false}
            placeholder={
              "10.1038/nature14539\narXiv:1706.03762\nhttps://www.example.org/article/123"
            }
            value={addText}
            onChange={(event) => setAddText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                event.preventDefault();
                if (addText.trim() && !busy) void add(addText);
              }
            }}
          />
          <div className="reflib-add-actions">
            <button
              type="submit"
              className="reflib-button reflib-primary"
              disabled={!addText.trim() || Boolean(busy)}
            >
              Add to{" "}
              {view.kind === "collection" ? viewTitle(snapshot, view) : "library"}
            </button>
            <span className="reflib-muted">
              Only the metadata and the link to the PDF are saved. ⌘/Ctrl + Enter adds.
            </span>
          </div>
        </form>
      ) : null}

      {outcomes.length ? (
        <ul className="reflib-outcomes" aria-label="Results of the last add">
          {outcomes.map((outcome) => (
            <li
              key={outcome.input}
              className={`reflib-outcome reflib-${outcome.status}`}
            >
              <strong>
                {outcome.status === "added"
                  ? "Added"
                  : outcome.status === "duplicate"
                    ? "Already in the library"
                    : "Not added"}
              </strong>
              <span className="reflib-code">{outcome.input}</span>
              {outcome.title ? <span>— {outcome.title}</span> : null}
              {outcome.status === "added" ? (
                <span className="reflib-muted">
                  {items.find((item) => item.id === outcome.itemId)?.attachments.length
                    ? "· PDF link found"
                    : ""}
                </span>
              ) : null}
              {outcome.error ? (
                <span className="reflib-outcome-error">{outcome.error}</span>
              ) : null}
            </li>
          ))}
          <li>
            <button
              type="button"
              className="reflib-link-button"
              onClick={() => setOutcomes([])}
            >
              Dismiss
            </button>
          </li>
        </ul>
      ) : null}

      {problem ? (
        <Notice
          tone="error"
          title="That did not work"
          action={
            <button
              type="button"
              className="reflib-link-button"
              onClick={() => onProblem("")}
            >
              Dismiss
            </button>
          }
        >
          {problem}
        </Notice>
      ) : null}
      <LoadingLine active={Boolean(busy)} />

      <PaperChecksPanel
        checks={checks.checks}
        items={items}
        busy={Boolean(busy)}
        onAccept={(accepted, writeToPdf) => void acceptMatches(accepted, writeToPdf)}
        onTitle={(check) =>
          void run("Saving…", async () => {
            await window.latexdo.library.update(check.itemId, { title: check.title });
            if (check.imported)
              await window.latexdo.library.regenerateKey(check.itemId);
            checks.dismiss(check.itemId);
          })
        }
        onMerge={(check) =>
          void run("Merging…", async () => {
            await window.latexdo.library.mergeItems(check.match!.duplicateId!, [
              check.itemId,
            ]);
            checks.dismiss(check.itemId);
            onToast("The PDF is now with the paper you already had.");
          })
        }
        onRetry={(item) =>
          void checks.check(
            item,
            item.attachments.find((entry) => entry.kind !== "link")?.id,
            checks.checks.find((check) => check.itemId === item.id)?.imported,
          )
        }
        onDismiss={checks.dismiss}
      />

      {begun.length && !filtered ? (
        <section className="reflib-begun" aria-label="Continue reading">
          <h2>Continue reading</h2>
          <div>
            {begun.map((item) => {
              const progress = progressOf(item);
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-label={`Continue reading ${item.title}`}
                  onClick={() => onRead(item)}
                >
                  <ProgressRing progress={progress} size={34} />
                  <span>
                    <span className="reflib-item-title">{item.title}</span>
                    <span className="reflib-muted">
                      Page {progress.page} of {progress.pages} · {progress.percent}%
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      ) : null}

      {view.kind === "duplicates" ? (
        <DuplicatesView
          groups={duplicates}
          collections={collections}
          busy={Boolean(busy)}
          onMerge={(keep, others) =>
            void run("Merging…", async () => {
              await window.latexdo.library.mergeItems(keep, others);
              onToast(
                `Merged ${others.length + 1} items. The ${others.length === 1 ? "other one is" : "others are"} in the trash.`,
              );
            })
          }
          onMergeAll={(merges) =>
            void run("Merging…", async () => {
              for (const { keep, others } of merges)
                await window.latexdo.library.mergeItems(keep, others);
              onToast(
                `Fixed ${merges.length} ${merges.length === 1 ? "duplicate" : "duplicates"}. The extra copies are in the trash.`,
              );
            })
          }
        />
      ) : (
        <div
          className="reflib-library-body"
          // Nothing to show details of: the message gets the whole width.
          data-empty={(snapshot && !list.length) || undefined}
        >
          <section className="reflib-item-list-pane" aria-label="Items" ref={listRef}>
            {tags.length ? (
              <div
                className="reflib-tag-filter"
                role="group"
                aria-label="Filter by tag"
              >
                {tags.map(({ tag: name, count }) => (
                  <button
                    key={name}
                    type="button"
                    className="reflib-tag-chip"
                    aria-pressed={tag === name}
                    onClick={() => setTag(tag === name ? null : name)}
                  >
                    {name} <span className="reflib-muted">{count}</span>
                  </button>
                ))}
              </div>
            ) : null}

            {folders.length ? (
              <div className="reflib-folders" role="group" aria-label="Collections">
                {folders.map((folder) => (
                  <button
                    key={folder.id}
                    type="button"
                    className="reflib-folder"
                    aria-label={`Open the collection ${folder.name}`}
                    onClick={() => onOpen({ kind: "collection", id: folder.id })}
                    {...drag.folderSource(folder.id)}
                    {...drag.target({ kind: "collection", id: folder.id }, "tile")}
                  >
                    <Folder size={15} aria-hidden="true" />
                    <span className="reflib-collection-name">{folder.name}</span>
                  </button>
                ))}
              </div>
            ) : null}

            {list.length ? (
              <div className="reflib-columns" role="group" aria-label="Sort by">
                {columns.map(({ key, label, ascending }) => {
                  const up = Boolean(ascending) !== reversed;
                  const Arrow = up ? ChevronUp : ChevronDown;
                  return (
                    <button
                      key={key}
                      type="button"
                      data-column={key}
                      aria-pressed={sort === key}
                      aria-label={`Sort by ${label.toLowerCase()}`}
                      title={key === "read" ? "Last read" : undefined}
                      onClick={() => {
                        setReversed(sort === key && !reversed);
                        setSort(key);
                      }}
                    >
                      {key === "read" ? (
                        <BookOpen size={13} aria-hidden="true" />
                      ) : (
                        label
                      )}
                      {sort === key ? <Arrow size={12} aria-hidden="true" /> : null}
                    </button>
                  );
                })}
                <span title="PDF">
                  <Paperclip size={13} aria-hidden="true" />
                </span>
              </div>
            ) : null}
            {!snapshot ? null : list.length ? (
              <ul
                className="reflib-item-list"
                role="listbox"
                aria-multiselectable="true"
                aria-label="Items"
              >
                {list.slice(0, visibleCount).map((item) => {
                  const isSelected = selected.includes(item.id);
                  const pdf = item.attachments.length > 0;
                  const TypeIcon = typeIcons[item.type];
                  return (
                    <li
                      key={item.id}
                      role="option"
                      aria-selected={isSelected}
                      tabIndex={0}
                      className="reflib-item-row"
                      draggable
                      onDragStart={(event) => {
                        const ids = isSelected ? selected : [item.id];
                        event.dataTransfer.setData(itemsDragType, JSON.stringify(ids));
                        event.dataTransfer.effectAllowed = "copyMove";
                      }}
                      onClick={(event) => select(item, event)}
                      onContextMenu={(event) => itemMenu(event, item)}
                      onDoubleClick={() => {
                        if (!trash && pdf) onRead(item);
                      }}
                      onKeyDown={(event) => {
                        const index = list.indexOf(item);
                        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                          event.preventDefault();
                          const next =
                            list[index + (event.key === "ArrowDown" ? 1 : -1)];
                          if (next) {
                            setSelected([next.id]);
                            setAnchor(next.id);
                            (
                              event.currentTarget.parentElement?.children[
                                list.indexOf(next)
                              ] as HTMLElement | undefined
                            )?.focus();
                          }
                        } else if (event.key === " " || event.key === "Enter") {
                          event.preventDefault();
                          select(item, event);
                        }
                      }}
                    >
                      <span className="reflib-item-icon" title={typeLabels[item.type]}>
                        <TypeIcon size={15} aria-hidden="true" />
                      </span>
                      <span className="reflib-item-title">
                        {item.title || "Untitled"}
                      </span>
                      <span data-column="creator">{creatorSummary(item)}</span>
                      <span data-column="year">{year(item)}</span>
                      <span data-column="added">{shortDate(item.addedAt)}</span>
                      <span data-column="read">
                        <ProgressRing progress={progressOf(item)} />
                      </span>
                      <span data-column="pdf">
                        {!pdf ? null : item.attachments.some(
                            (attachment) => attachment.kind !== "link",
                          ) ? (
                          <FileText size={14} aria-label="PDF kept in the library" />
                        ) : (
                          <Link2 size={14} aria-label="PDF link" />
                        )}
                      </span>
                    </li>
                  );
                })}
                {list.length > visibleCount ? (
                  <li>
                    <button
                      type="button"
                      className="reflib-link-button"
                      onClick={() => setVisibleCount((count) => count + pageSize * 3)}
                    >
                      Show more (
                      {(list.length - visibleCount).toLocaleString(uiLocale())} more)
                    </button>
                  </li>
                ) : null}
              </ul>
            ) : search && !trash && isPastedReference(search) ? (
              <div className="reflib-empty-list">
                <p className="reflib-muted">That is not in your library yet.</p>
                <button
                  type="button"
                  className="reflib-button reflib-primary"
                  disabled={Boolean(busy)}
                  onClick={() => {
                    setSearch("");
                    void add(search);
                  }}
                >
                  <Plus size={14} aria-hidden="true" /> Look it up and add it
                </button>
              </div>
            ) : (
              <EmptyState
                view={view}
                filtered={filtered}
                name={viewTitle(snapshot, view)}
                onFill={
                  collectionId &&
                  items.some((item) => item.libraryId === libraryId && !item.deleted)
                    ? () => onFill(collectionId)
                    : undefined
                }
                onImportPdfs={onImportPdfs}
                onFindAuthor={() =>
                  setSource({
                    text: ownName ?? "",
                    kind: "author",
                    search: Boolean(ownName),
                  })
                }
                onAdd={() => {
                  setAdding(true);
                  setTimeout(() => addRef.current?.focus(), 0);
                }}
              />
            )}
          </section>

          <aside className="reflib-item-pane" aria-label="Item details">
            {single ? (
              <ItemPane
                key={single.id}
                item={single}
                collections={collections}
                libraries={libraries}
                inTrash={trash}
                onRead={onRead}
                onShowInGraph={() =>
                  onOpen(
                    {
                      kind: "graph",
                      library: libraryId,
                      collection: collectionId ?? undefined,
                    },
                    single.id,
                  )
                }
                onCheck={checks.check}
                onMoveTo={(target) => drag.moveItems([single.id], null, false, target)}
                onCite={onCite}
                onProblem={onProblem}
                onToast={onToast}
              />
            ) : selectedItems.length > 1 ? (
              <div className="reflib-multi-pane">
                <h2>{selectedItems.length} items selected</h2>
                <p className="reflib-muted">Drag them onto a collection, or:</p>
                <div className="reflib-stack-tight">
                  {trash ? (
                    <>
                      <button
                        type="button"
                        className="reflib-button"
                        onClick={() =>
                          void run("Restoring…", () =>
                            window.latexdo.library.trash(selected, false),
                          )
                        }
                      >
                        <ArchiveRestore size={14} aria-hidden="true" /> Restore
                      </button>
                      <button
                        type="button"
                        className="reflib-button reflib-danger"
                        onClick={() => {
                          if (
                            window.confirm(`Delete ${selected.length} items for good?`)
                          )
                            void run("Deleting…", () =>
                              window.latexdo.library.emptyTrash(selected),
                            );
                        }}
                      >
                        <Trash2 size={14} aria-hidden="true" /> Delete for good
                      </button>
                    </>
                  ) : (
                    <>
                      {onCite ? (
                        <button
                          type="button"
                          className="reflib-button reflib-primary"
                          onClick={() =>
                            void run("Citing…", () => onCite(selectedItems))
                          }
                        >
                          <Quote size={14} aria-hidden="true" /> Cite in paper
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="reflib-button"
                        onClick={() => void exportItems("bibtex", "copy")}
                      >
                        <Copy size={14} aria-hidden="true" /> Copy as BibTeX
                      </button>
                      <button
                        type="button"
                        className="reflib-button"
                        onClick={() => {
                          const keys = selectedItems
                            .map((item) => item.citationKey)
                            .join(",");
                          void navigator.clipboard
                            .writeText(`\\cite{${keys}}`)
                            .then(() => onToast(`Copied \\cite{${keys}}`));
                        }}
                      >
                        <Copy size={14} aria-hidden="true" /> Copy \cite{"{…}"}
                      </button>
                      {collections.length || libraries.length > 1 ? (
                        <select
                          className="reflib-input"
                          aria-label="Move to a collection"
                          value=""
                          onChange={(event) => {
                            const target = event.target.value;
                            if (libraries.some((entry) => entry.id === target))
                              drag.moveItems(selected, null, false, target);
                            else drag.moveItems(selected, target);
                          }}
                        >
                          <option value="">
                            {collectionId
                              ? "Move to collection…"
                              : "Add to collection…"}
                          </option>
                          {libraries.map((entry) => (
                            <optgroup key={entry.id} label={entry.name}>
                              {entry.id !== libraryId ? (
                                <option value={entry.id}>
                                  {entry.name}, no collection
                                </option>
                              ) : null}
                              {collectionTree(collections)
                                .filter(
                                  ({ collection }) =>
                                    collection.libraryId === entry.id &&
                                    collection.id !== collectionId,
                                )
                                .map(({ collection }) => (
                                  <option key={collection.id} value={collection.id}>
                                    {folderPath(collections, collection.id)}
                                  </option>
                                ))}
                            </optgroup>
                          ))}
                        </select>
                      ) : null}
                      <button
                        type="button"
                        className="reflib-button"
                        onClick={() =>
                          void run("Saving…", () =>
                            window.latexdo.library.setFinished(selected, true),
                          )
                        }
                      >
                        <BookOpenCheck size={14} aria-hidden="true" /> Mark as read
                      </button>
                      {duplicates.some(
                        (group) =>
                          selected.filter((id) => group.some((item) => item.id === id))
                            .length > 1,
                      ) ? (
                        <button
                          type="button"
                          className="reflib-link-button"
                          onClick={() =>
                            onOpen({ kind: "duplicates", library: libraryId })
                          }
                        >
                          Some of these are the same paper
                        </button>
                      ) : null}
                      {collectionId ? (
                        <button
                          type="button"
                          className="reflib-button"
                          onClick={() =>
                            void run("Removing…", () =>
                              window.latexdo.library.removeFromCollection(
                                selected,
                                collectionId,
                              ),
                            )
                          }
                        >
                          <FolderMinus size={14} aria-hidden="true" /> Remove from this
                          collection
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="reflib-button reflib-danger"
                        onClick={() =>
                          void run("Moving to trash…", () =>
                            window.latexdo.library.trash(selected),
                          )
                        }
                      >
                        <Trash2 size={14} aria-hidden="true" /> Move to trash
                      </button>
                    </>
                  )}
                </div>
              </div>
            ) : (
              <div className="reflib-pane-empty reflib-muted">
                {list.length ? "Select an item to see and edit its details." : null}
              </div>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}

function EmptyState({
  view,
  filtered,
  name,
  onAdd,
  onFill,
  onFindAuthor,
  onImportPdfs,
}: {
  view: View;
  filtered: boolean;
  name: string;
  onAdd: () => void;
  /** Absent when the library has no papers to choose from. */
  onFill?: () => void;
  /** Fetches all the papers of an author, the person themselves to begin with. */
  onFindAuthor: () => void;
  onImportPdfs: () => void;
}) {
  if (filtered)
    return (
      <p className="reflib-empty-list reflib-muted">Nothing matches that search.</p>
    );
  if (view.kind === "trash")
    return <p className="reflib-empty-list reflib-muted">The trash is empty.</p>;
  if (view.kind === "unfiled")
    return (
      <p className="reflib-empty-list reflib-muted">Every item is in a collection.</p>
    );
  const collection = view.kind === "collection";
  return (
    <div className="reflib-empty-list">
      <h2>{collection ? `No papers in “${name}” yet` : "Your library is empty"}</h2>
      <p className="reflib-muted">
        {onFill
          ? "Choose some you already have, or add new ones. You can also drag papers onto the collection."
          : "Your name is enough to bring in everything you published. Or paste a DOI, an arXiv ID, an ISBN, a PubMed ID or a link to an article anywhere on this page, or drop PDFs on it. Its details are fetched, with a free PDF when there is one, and you can cite it in any project."}
      </p>
      <div className="reflib-empty-actions">
        {onFill ? (
          <button
            type="button"
            className="reflib-button reflib-primary"
            onClick={onFill}
          >
            Choose from your library
          </button>
        ) : (
          <button
            type="button"
            className="reflib-button reflib-primary"
            onClick={onFindAuthor}
          >
            Find my papers
          </button>
        )}
        <button type="button" className="reflib-button" onClick={onAdd}>
          Paste a DOI or link
        </button>
        <button type="button" className="reflib-button" onClick={onImportPdfs}>
          Choose PDFs
        </button>
      </div>
    </div>
  );
}
