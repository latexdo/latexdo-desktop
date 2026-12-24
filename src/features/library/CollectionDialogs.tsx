import { uiLocale } from "../../uiLocale";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { Search } from "lucide-react";
import type { Collection, Item } from "../../../electron/library/types";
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
