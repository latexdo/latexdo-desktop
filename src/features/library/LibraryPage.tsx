import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArchiveRestore,
  BookDown,
  ChevronDown,
  Copy,
  FileDown,
  FilePlus2,
  Folder,
  FolderPlus,
  FileText,
  FolderMinus,
  Library,
  Link2,
  Plus,
  Quote,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import type {
  AddOutcome,
  ExportFormat,
  ImportResult,
  Item,
  LibrarySnapshot,
  SourceKind,
} from "../../../electron/library/types";
import { errorText, LoadingLine, Notice } from "./ui";
import {
  collectionTree,
  creatorSummary,
  folderPath,
  folderTrail,
  itemsDragType,
  tagCounts,
  typeLabels,
  visibleItems,
  year,
  type SortKey,
  type View,
} from "./view";
import { isPastedReference } from "./citeFromLibrary";
import { ItemPane } from "./ItemPane";
import { SourcePanel, sourceOf } from "./SourcePanel";
import type { LibraryDrag, Report } from "./useLibraryDrag";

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
  if (view.kind === "all") return "My library";
  if (view.kind === "unfiled") return "Unfiled";
  if (view.kind === "trash") return "Trash";
  return snapshot?.collections.find((entry) => entry.id === view.id)?.name ?? "Folder";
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
  onNewFolder,
  drag,
  onToast,
  projectBibliography = "",
  ownOrcid,
}: {
  snapshot: LibrarySnapshot | null;
  view: View;
  active: boolean;
  problem: string;
  onProblem: (message: string) => void;
  onCite?: (items: Item[]) => Promise<void>;
  onAskAi?: (request: string) => Promise<void>;
  onOpen: (view: View) => void;
  onNewFolder: () => void;
  drag: LibraryDrag;
  onToast: Report;
  projectBibliography?: string;
  ownOrcid?: string;
}) {
  const [search, setSearch] = useState("");
  const [tag, setTag] = useState<string | null>(null);
  const [sort, setSort] = useState<SortKey>("added");
  const [selected, setSelected] = useState<string[]>([]);
  const [anchor, setAnchor] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [addText, setAddText] = useState("");
  const [outcomes, setOutcomes] = useState<AddOutcome[]>([]);
  const [busy, setBusy] = useState("");
  const [exportOpen, setExportOpen] = useState(false);
  const [visibleCount, setVisibleCount] = useState(pageSize);
  const [asking, setAsking] = useState(false);
  const [source, setSource] = useState<{ text: string; kind: SourceKind } | null>(null);
  const [askText, setAskText] = useState("");
  const addRef = useRef<HTMLTextAreaElement>(null);

  const items = useMemo(() => snapshot?.items ?? [], [snapshot]);
  const collections = useMemo(() => snapshot?.collections ?? [], [snapshot]);
  const list = useMemo(
    () => visibleItems(items, collections, view, search, tag, sort),
    [items, collections, view, search, tag, sort],
  );
  const tags = useMemo(() => tagCounts(items).slice(0, 40), [items]);
  const collectionId = view.kind === "collection" ? view.id : null;

  // Leaving a view clears what was picked in it.
  useEffect(() => {
    setSelected([]);
    setTag(null);
  }, [view]);

  // Items that left the view (trashed, removed) are no longer selected.
  useEffect(() => {
    const shown = new Set(list.map((item) => item.id));
    setSelected((current) => {
      const next = current.filter((id) => shown.has(id));
      return next.length === current.length ? current : next;
    });
  }, [list]);

  useEffect(() => setVisibleCount(pageSize), [view, search, tag, sort]);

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
      const result = await window.latexdo.library.add(text, collectionId);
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

  const exportItems = (format: ExportFormat, target: "copy" | "file") =>
    run("Exporting…", async () => {
      setExportOpen(false);
      const ids = selected.length ? selected : list.map((item) => item.id);
      if (target === "copy") {
        await navigator.clipboard.writeText(
          await window.latexdo.library.exportText(ids, format),
        );
        onToast(
          `Copied ${ids.length} ${ids.length === 1 ? "reference" : "references"} as ${exportLabels[format]}.`,
        );
      } else {
        const file = await window.latexdo.library.exportFile(ids, format);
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
    (view.kind === "all" || collectionId) && !search && !tag
      ? collections
          .filter((folder) => folder.parentId === collectionId)
          .sort((a, b) => a.name.localeCompare(b.name))
      : [];
  const ask = (request: string) =>
    run("Asking…", async () => {
      await onAskAi!(request);
      setAskText("");
      setAsking(false);
    });

  return (
    <div className="reflib-library">
      <header className="reflib-library-header">
        <div className="reflib-library-title">
          {trail.length ? (
            <nav className="reflib-trail" aria-label="Folder path">
              <button
                type="button"
                className="reflib-link-button"
                onClick={() => onOpen({ kind: "all" })}
              >
                Library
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
          <span className="reflib-muted">
            {list.length} {list.length === 1 ? "item" : "items"}
          </span>
        </div>
        <div className="reflib-toolbar">
          {!trash ? (
            <>
              <button
                type="button"
                className="reflib-button reflib-primary"
                onClick={() => {
                  setAdding((open) => !open);
                  setTimeout(() => addRef.current?.focus(), 0);
                }}
                aria-expanded={adding}
              >
                <Plus size={14} aria-hidden="true" />
                Add by identifier or link
              </button>
              <button
                type="button"
                className="reflib-button"
                aria-expanded={Boolean(source)}
                title="All the papers of an ORCID record, an arXiv author or topic, HAL, a Zotero group or a .bib link"
                onClick={() =>
                  setSource((open) => (open ? null : { text: "", kind: "orcid" }))
                }
              >
                <Library size={14} aria-hidden="true" />
                Get from ORCID, arXiv…
              </button>
              {onAskAi ? (
                <button
                  type="button"
                  className="reflib-button"
                  aria-expanded={asking}
                  title="The assistant can search for papers, add them and sort them into folders"
                  onClick={() => setAsking((open) => !open)}
                >
                  <Sparkles size={14} aria-hidden="true" />
                  Ask AI
                </button>
              ) : null}
              <button type="button" className="reflib-button" onClick={onNewFolder}>
                <FolderPlus size={14} aria-hidden="true" />
                New folder
              </button>
              <button
                type="button"
                className="reflib-button"
                title="An empty item to fill in by hand"
                onClick={() =>
                  void run("Creating…", async () =>
                    setSelected([await window.latexdo.library.create(collectionId)]),
                  )
                }
              >
                <FilePlus2 size={14} aria-hidden="true" />
                New item
              </button>
              <button
                type="button"
                className="reflib-button"
                title="A .bib file, CSL-JSON, or the library.json of LatexDo Library"
                onClick={() =>
                  void importReferences(() =>
                    window.latexdo.library.importFile(collectionId),
                  )
                }
              >
                <Upload size={14} aria-hidden="true" />
                Import
              </button>
              {projectBibliography.trim() ? (
                <button
                  type="button"
                  className="reflib-button"
                  title="Save the references of the open project here; its .bib files are not changed"
                  onClick={() =>
                    void importReferences(() =>
                      window.latexdo.library.importText(
                        projectBibliography,
                        collectionId,
                      ),
                    )
                  }
                >
                  <BookDown size={14} aria-hidden="true" />
                  Add this project's references
                </button>
              ) : null}
            </>
          ) : (
            <button
              type="button"
              className="reflib-button reflib-danger"
              disabled={!list.length}
              onClick={() => {
                if (
                  window.confirm(
                    `Delete ${list.length} items for good, with the PDFs kept in the library?`,
                  )
                )
                  void run("Emptying…", () => window.latexdo.library.emptyTrash(null));
              }}
            >
              <Trash2 size={14} aria-hidden="true" />
              Empty trash
            </button>
          )}
          <div className="reflib-menu-anchor">
            <button
              type="button"
              className="reflib-button"
              aria-haspopup="menu"
              aria-expanded={exportOpen}
              disabled={!list.length}
              onClick={() => setExportOpen((open) => !open)}
            >
              <FileDown size={14} aria-hidden="true" />
              Export {selected.length ? `${selected.length} selected` : "all shown"}
              <ChevronDown size={13} aria-hidden="true" />
            </button>
            {exportOpen ? (
              <div
                className="reflib-menu"
                role="menu"
                onMouseLeave={() => setExportOpen(false)}
              >
                {(Object.keys(exportLabels) as ExportFormat[]).map((format) => (
                  <div className="reflib-menu-row" key={format}>
                    <span>{exportLabels[format]}</span>
                    <button
                      type="button"
                      role="menuitem"
                      className="reflib-link-button"
                      onClick={() => void exportItems(format, "copy")}
                    >
                      Copy
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="reflib-link-button"
                      onClick={() => void exportItems(format, "file")}
                    >
                      Save…
                    </button>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      </header>

      {source && !trash ? (
        <SourcePanel
          key={`${source.kind}:${source.text}`}
          collections={collections}
          collectionId={collectionId}
          ownOrcid={ownOrcid}
          initial={source}
          onClose={() => setSource(null)}
          onAdded={(result, folder) => {
            setSource(null);
            if (folder) onOpen({ kind: "collection", id: folder });
            onToast(importSummary("Added", result));
          }}
        />
      ) : null}

      {asking && onAskAi && !trash ? (
        <form
          className="reflib-add-panel reflib-card"
          onSubmit={(event) => {
            event.preventDefault();
            if (askText.trim() && !busy) void ask(askText.trim());
          }}
        >
          <label htmlFor="reflib-ask-text">
            What should the assistant do in your library?
          </label>
          <input
            id="reflib-ask-text"
            className="reflib-input"
            autoFocus
            placeholder="Find 5 key papers on graph neural networks and put them in a new folder"
            value={askText}
            onChange={(event) => setAskText(event.target.value)}
          />
          <div className="reflib-add-actions">
            <button
              type="submit"
              className="reflib-button reflib-primary"
              disabled={!askText.trim() || Boolean(busy)}
            >
              Ask
            </button>
            {items.some((item) => !item.deleted) ? (
              <button
                type="button"
                className="reflib-button"
                disabled={Boolean(busy)}
                onClick={() =>
                  void ask(
                    "Sort my library into folders by topic. Reuse the folders that fit and create the ones that are missing.",
                  )
                }
              >
                Sort my library into folders
              </button>
            ) : null}
            <span className="reflib-muted">
              It answers in the AI chat and asks before it changes what you have.
            </span>
          </div>
        </form>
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

      <div className="reflib-library-body">
        <section className="reflib-item-list-pane" aria-label="Items">
          <div className="reflib-list-controls">
            <label className="reflib-search">
              <Search size={14} aria-hidden="true" />
              <span className="reflib-sr-only">Search</span>
              <input
                className="reflib-input"
                type="search"
                placeholder="Search titles, authors, DOIs, tags…"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
            <label className="reflib-sort">
              <span className="reflib-sr-only">Sort by</span>
              <select
                className="reflib-input"
                value={sort}
                onChange={(event) => setSort(event.target.value as SortKey)}
              >
                <option value="added">Newest first</option>
                <option value="title">Title</option>
                <option value="creator">Author</option>
                <option value="year">Year</option>
              </select>
            </label>
          </div>
          {tags.length ? (
            <div className="reflib-tag-filter" role="group" aria-label="Filter by tag">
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
            <div className="reflib-folders" role="group" aria-label="Folders">
              {folders.map((folder) => (
                <button
                  key={folder.id}
                  type="button"
                  className="reflib-folder"
                  aria-label={`Open the folder ${folder.name}`}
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
                    onKeyDown={(event) => {
                      const index = list.indexOf(item);
                      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                        event.preventDefault();
                        const next = list[index + (event.key === "ArrowDown" ? 1 : -1)];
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
                    <span
                      className="reflib-item-icon"
                      title={pdf ? "Has a PDF" : typeLabels[item.type]}
                    >
                      {pdf ? (
                        item.attachments.some(
                          (attachment) => attachment.kind !== "link",
                        ) ? (
                          <FileText size={15} aria-label="PDF kept in the library" />
                        ) : (
                          <Link2 size={15} aria-label="PDF link" />
                        )
                      ) : (
                        <span className="reflib-item-dot" aria-hidden="true" />
                      )}
                    </span>
                    <span className="reflib-item-main">
                      <span className="reflib-item-title">
                        {item.title || "Untitled"}
                      </span>
                      <span className="reflib-item-meta">
                        {[
                          creatorSummary(item),
                          year(item),
                          item.containerTitle || typeLabels[item.type],
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                    <span className="reflib-item-key reflib-code" title="Citation key">
                      {item.citationKey}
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
                    Show more ({(list.length - visibleCount).toLocaleString()} more)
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
              filtered={Boolean(search || tag)}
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
              inTrash={trash}
              onCite={onCite}
              onProblem={onProblem}
              onToast={onToast}
            />
          ) : selectedItems.length > 1 ? (
            <div className="reflib-multi-pane">
              <h2>{selectedItems.length} items selected</h2>
              <p className="reflib-muted">Drag them onto a folder, or:</p>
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
                        if (window.confirm(`Delete ${selected.length} items for good?`))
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
                        onClick={() => void run("Citing…", () => onCite(selectedItems))}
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
                    {collections.length ? (
                      <select
                        className="reflib-input"
                        aria-label="Move to a folder"
                        value=""
                        onChange={(event) =>
                          drag.moveItems(selected, event.target.value)
                        }
                      >
                        <option value="">
                          {collectionId ? "Move to folder…" : "Add to folder…"}
                        </option>
                        {collectionTree(collections)
                          .filter(({ collection }) => collection.id !== collectionId)
                          .map(({ collection }) => (
                            <option key={collection.id} value={collection.id}>
                              {folderPath(collections, collection.id)}
                            </option>
                          ))}
                      </select>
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
                        folder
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
    </div>
  );
}

function EmptyState({
  view,
  filtered,
  onAdd,
}: {
  view: View;
  filtered: boolean;
  onAdd: () => void;
}) {
  if (filtered)
    return (
      <p className="reflib-empty-list reflib-muted">Nothing matches that search.</p>
    );
  if (view.kind === "trash")
    return <p className="reflib-empty-list reflib-muted">The trash is empty.</p>;
  if (view.kind === "unfiled")
    return <p className="reflib-empty-list reflib-muted">Every item is in a folder.</p>;
  return (
    <div className="reflib-empty-list">
      <h2>
        {view.kind === "collection" ? "This folder is empty" : "Your library is empty"}
      </h2>
      <p className="reflib-muted">
        Paste a DOI, an arXiv ID, an ISBN, a PubMed ID or a link to an article anywhere
        on this page. Its details are fetched, with a free PDF when there is one, and
        you can cite it in any project.
        {view.kind === "collection" ? " You can also drag items onto the folder." : ""}
      </p>
      <button type="button" className="reflib-button reflib-primary" onClick={onAdd}>
        <Plus size={14} aria-hidden="true" />{" "}
        {view.kind === "collection" ? "Add an item" : "Add the first item"}
      </button>
    </div>
  );
}
