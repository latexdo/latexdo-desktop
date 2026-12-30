import { uiLocale } from "../../uiLocale";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { BookOpen, ChevronDown, Folder, LibraryBig, Search } from "lucide-react";
import {
  mainLibraryId,
  type Collection,
  type Item,
  type LibraryInfo,
} from "../../../electron/library/types";
import { collectionTree, creatorSummary, visibleItems, year } from "./view";

/** Papers drawn at once; the search narrows down the rest. */
const shownAtOnce = 200;

function Dialog({
  title,
  onClose,
  onSubmit,
  children,
}: {
  title: string;
  onClose: () => void;
  onSubmit: () => void;
  children: ReactNode;
}) {
  const titleId = useId();
  const before = useRef(document.activeElement);
  useEffect(() => {
    const opener = before.current;
    return () => {
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, []);
  return (
    <div
      className="reflib-layer reflib-backdrop"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <form
        className="reflib-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.stopPropagation();
            onClose();
          }
          if (event.key !== "Tab") return;
          // The keyboard stays in the dialog while it is open.
          const all = event.currentTarget.querySelectorAll<HTMLElement>(
            "input, select, button:not(:disabled)",
          );
          const [first, last] = [all[0], all[all.length - 1]];
          if (document.activeElement === (event.shiftKey ? first : last)) {
            event.preventDefault();
            (event.shiftKey ? last : first).focus();
          }
        }}
      >
        <h2 id={titleId}>{title}</h2>
        {children}
      </form>
    </div>
  );
}

const papers = (count: number) => `${count} ${count === 1 ? "paper" : "papers"}`;

export function NewCollectionDialog({
  collections,
  libraryId,
  libraryName,
  parentId,
  paperCount,
  onCreate,
  onClose,
}: {
  collections: Collection[];
  libraryId: string;
  libraryName: string;
  parentId: string | null;
  /** Papers that go into it at once. */
  paperCount: number;
  onCreate: (name: string, parentId: string | null) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [parent, setParent] = useState(parentId ?? "");
  const places = collectionTree(collections).filter(
    ({ collection }) => collection.libraryId === libraryId,
  );
  return (
    <Dialog
      title={
        paperCount ? `New collection with ${papers(paperCount)}` : "New collection"
      }
      onClose={onClose}
      onSubmit={() => {
        if (name.trim()) onCreate(name.trim(), parent || null);
      }}
    >
      <SidebarPreview
        libraries={[
          {
            id: libraryId,
            name: libraryName,
            rows: rowsAround(collections, {
              id: newId,
              name: name.trim() || "New collection",
              parentId: parent || null,
              libraryId,
            }),
          },
        ]}
      />
      <input
        className="reflib-input"
        aria-label="New collection name"
        placeholder="Name, such as Related work"
        autoFocus
        maxLength={200}
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      {places.length ? (
        <label className="reflib-dialog-field">
          Create it in
          <select
            className="reflib-input"
            value={parent}
            onChange={(event) => setParent(event.target.value)}
          >
            <option value="">{libraryName}</option>
            {places.map(({ collection, depth }) => (
              <option key={collection.id} value={collection.id}>
                {"\u2003".repeat(depth + 1) + collection.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <div className="reflib-dialog-actions">
        <button type="button" className="reflib-button" onClick={onClose}>
          Cancel
        </button>
        <button
          type="submit"
          className="reflib-button reflib-primary"
          disabled={!name.trim()}
        >
          Create
        </button>
      </div>
    </Dialog>
  );
}

interface PreviewLibrary extends LibraryInfo {
  fresh?: boolean;
  rows?: { id: string; name: string; depth: number; fresh?: boolean }[];
}

/** The sidebar as it will be: what is new stands out, in its own place. */
function SidebarPreview({ libraries }: { libraries: PreviewLibrary[] }) {
  return (
    <div className="reflib-preview" aria-hidden="true">
      {libraries.map(({ id, name, fresh, rows = [] }) => {
        const Icon = id === mainLibraryId ? BookOpen : LibraryBig;
        return (
          <div key={id} className="reflib-preview-library">
            <span className="reflib-preview-row" data-new={fresh || undefined}>
              <ChevronDown size={12} />
              <Icon size={15} />
              <strong>{name}</strong>
            </span>
            {rows.map((row) => (
              <span
                key={row.id}
                className="reflib-preview-row"
                data-new={row.fresh || undefined}
                style={{ marginLeft: 18 + Math.min(row.depth, 6) * 14 }}
              >
                <Folder size={15} />
                <span>{row.name}</span>
              </span>
            ))}
          </div>
        );
      })}
    </div>
  );
}

const newId = "new";

/** The new collection with what stands around it. */
function rowsAround(collections: Collection[], fresh: Collection) {
  const rows = collectionTree([...collections, fresh]).filter(
    ({ collection }) => collection.libraryId === fresh.libraryId,
  );
  const at = rows.findIndex(({ collection }) => collection === fresh);
  const above = new Set<string>();
  for (let parent = fresh.parentId; parent && !above.has(parent); ) {
    above.add(parent);
    parent = collections.find(({ id }) => id === parent)?.parentId ?? null;
  }
  return rows
    .filter(
      ({ collection }, index) => Math.abs(index - at) <= 2 || above.has(collection.id),
    )
    .map(({ collection, depth }) => ({
      id: collection.id,
      name: collection.name,
      depth,
      fresh: collection === fresh,
    }));
}

export function NewLibraryDialog({
  libraries,
  onCreate,
  onClose,
}: {
  libraries: LibraryInfo[];
  onCreate: (name: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  return (
    <Dialog
      title="New library"
      onClose={onClose}
      onSubmit={() => {
        if (name.trim()) onCreate(name.trim());
      }}
    >
      <SidebarPreview
        libraries={[
          ...libraries.slice(-2),
          { id: newId, name: name.trim() || "New library", fresh: true },
        ]}
      />
      <p className="reflib-dialog-lead">With its own papers, collections and trash.</p>
      <input
        className="reflib-input"
        aria-label="New library name"
        placeholder="Name, such as Teaching"
        autoFocus
        maxLength={200}
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <div className="reflib-dialog-actions">
        <button type="button" className="reflib-button" onClick={onClose}>
          Cancel
        </button>
        <button
          type="submit"
          className="reflib-button reflib-primary"
          disabled={!name.trim()}
        >
          Create
        </button>
      </div>
    </Dialog>
  );
}

/** Picks papers already in the library to put in a collection. */
export function AddPapersDialog({
  collection,
  items,
  collections,
  onAdd,
  onClose,
}: {
  collection: Collection;
  items: Item[];
  collections: Collection[];
  onAdd: (ids: string[]) => void;
  onClose: () => void;
}) {
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const list = useMemo(
    () =>
      visibleItems(
        items.filter((item) => !item.collections.includes(collection.id)),
        collections,
        { kind: "all", library: collection.libraryId },
        search,
        null,
        "added",
      ),
    [items, collections, collection, search],
  );
  return (
    <Dialog
      title={`Add papers to “${collection.name}”`}
      onClose={onClose}
      onSubmit={() => {
        if (picked.size) onAdd([...picked]);
      }}
    >
      <label className="reflib-search">
        <Search size={14} aria-hidden="true" />
        <input
          className="reflib-input"
          type="search"
          aria-label="Search your library"
          placeholder="Search your library…"
          autoFocus
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          onKeyDown={(event) => {
            // Enter ends a search here; it should not add what was picked.
            if (event.key === "Enter") event.preventDefault();
          }}
        />
      </label>
      <div className="reflib-pick-list">
        {list.slice(0, shownAtOnce).map((item) => (
          <label key={item.id} className="reflib-pick">
            <input
              type="checkbox"
              checked={picked.has(item.id)}
              onChange={() =>
                setPicked((current) => {
                  const next = new Set(current);
                  if (!next.delete(item.id)) next.add(item.id);
                  return next;
                })
              }
            />
            <span className="reflib-item-main">
              <span className="reflib-item-title">{item.title || "Untitled"}</span>
              <span className="reflib-item-meta">
                {[creatorSummary(item), year(item)].filter(Boolean).join(" · ")}
              </span>
            </span>
          </label>
        ))}
        {list.length > shownAtOnce ? (
          <p className="reflib-muted">
            {(list.length - shownAtOnce).toLocaleString(uiLocale())} more: search to
            find them.
          </p>
        ) : null}
        {!list.length ? (
          <p className="reflib-muted">
            {search
              ? "Nothing matches that search."
              : "Every paper of this library is already in it."}
          </p>
        ) : null}
      </div>
      <div className="reflib-dialog-actions">
        <button type="button" className="reflib-button" onClick={onClose}>
          Cancel
        </button>
        <button
          type="submit"
          className="reflib-button reflib-primary"
          disabled={!picked.size}
        >
          {picked.size ? `Add ${papers(picked.size)}` : "Add"}
        </button>
      </div>
    </Dialog>
  );
}
