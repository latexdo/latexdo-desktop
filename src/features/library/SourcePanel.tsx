import { useMemo, useState } from "react";
import {
  mainLibraryId,
  type Collection,
  type ImportResult,
  type SourceKind,
  type SourceListing,
} from "../../../electron/library/types";
import { collectionTree } from "./view";
import { errorText, Notice } from "./ui";

const sources: Array<{
  kind: SourceKind;
  label: string;
  field: string;
  placeholder: string;
  hint: string;
}> = [
  {
    kind: "orcid",
    label: "ORCID",
    field: "ORCID iD or link",
    placeholder: "0000-0002-1825-0097",
    hint: "All the works on a public ORCID record: yours or anyone's.",
  },
  {
    kind: "arxiv-author",
    label: "arXiv author",
    field: "Author's full name, or their arXiv author page",
    placeholder: "Ashish Vaswani",
    hint: "People with the same name are listed together: untick what is not theirs.",
  },
  {
    kind: "arxiv-topic",
    label: "arXiv topic",
    field: "Words, or a category such as cat:cs.SE",
    placeholder: "program repair language models",
    hint: "The 200 papers that fit best, or the newest of a category.",
  },
  {
    kind: "link",
    label: "HAL, Zotero or .bib link",
    field: "Web address",
    placeholder: "https://cv.hal.science/first-last",
    hint: "A HAL author page, a public Zotero group, or a BibTeX file on the web.",
  },
];

/** Text that names a whole list of papers rather than one. */
export function sourceOf(text: string): SourceKind | null {
  const value = text.trim();
  if (/\s/.test(value)) return null;
  if (
    /^(?:https?:\/\/)?(?:www\.)?(?:orcid\.org\/)?\d{4}-\d{4}-\d{4}-\d{3}[\dX]\/?$/i.test(
      value,
    )
  )
    return "orcid";
  return /^https?:\/\/(?:(?:www\.)?arxiv\.org\/(?:a|list|search)\/|cv\.hal\.science\/|(?:www\.)?zotero\.org\/groups\/\d|[^?#]+\.bib(?:[?#]|$))/i.test(
    value,
  )
    ? "link"
    : null;
}

const inLibrary = "library";
const newFolder = "new";

/** Lists the papers of a person, topic or file, and adds the ticked ones. */
export function SourcePanel({
  collections,
  collectionId,
  libraryId,
  ownOrcid,
  initial,
  onAdded,
  onClose,
}: {
  collections: Collection[];
  /** The folder being looked at. */
  collectionId: string | null;
  /** The library being looked at. */
  libraryId?: string;
  /** The ORCID iD of the person's profile, if they connected one. */
  ownOrcid?: string;
  initial?: { text: string; kind: SourceKind };
  onAdded: (result: ImportResult, folder: string | null) => void;
  onClose: () => void;
}) {
  const [kind, setKind] = useState<SourceKind>(initial?.kind ?? "orcid");
  const [text, setText] = useState(initial?.text ?? "");
  const [listing, setListing] = useState<SourceListing | null>(null);
  const [picked, setPicked] = useState<ReadonlySet<number>>(new Set());
  const [filter, setFilter] = useState("");
  const [target, setTarget] = useState(collectionId ?? newFolder);
  const [busy, setBusy] = useState("");
  const [problem, setProblem] = useState("");
  const source = sources.find((entry) => entry.kind === kind)!;

  const work = async (label: string, task: () => Promise<void>) => {
    setBusy(label);
    setProblem("");
    try {
      await task();
    } catch (reason) {
      setProblem(errorText(reason));
    } finally {
      setBusy("");
    }
  };
  const look = (query: string, from: SourceKind) =>
    work("Looking…", async () => {
      setListing(null);
      const found = await window.latexdo.library.listSource(query, from, libraryId);
      setListing(found);
      setFilter("");
      setPicked(
        new Set(found.entries.flatMap((entry, index) => (entry.itemId ? [] : [index]))),
      );
    });
  const add = () =>
    work("Adding…", async () => {
      if (!listing) return;
      let folder = target === inLibrary || target === newFolder ? null : target;
      if (target === newFolder) {
        const same = collections.find(
          (entry) =>
            entry.parentId === null &&
            entry.name === listing.name &&
            entry.libraryId === (libraryId ?? mainLibraryId),
        );
        folder =
          same?.id ??
          (await window.latexdo.library.createCollection(listing.name, null, libraryId))
            .id;
      }
      const result = await window.latexdo.library.addFromSource(
        listing.id,
        [...picked],
        folder,
        libraryId,
      );
      onAdded(result, folder);
    });

  const shown = useMemo(() => {
    const wanted = filter.toLowerCase().split(/\s+/).filter(Boolean);
    return (listing?.entries ?? []).flatMap((entry, index) => {
      const words =
        `${entry.title} ${entry.authors} ${entry.venue} ${entry.year}`.toLowerCase();
      return wanted.every((word) => words.includes(word)) ? [{ entry, index }] : [];
    });
  }, [listing, filter]);
  const choosable = shown.filter(({ entry }) => !entry.itemId);
  const allPicked =
    choosable.length > 0 && choosable.every(({ index }) => picked.has(index));
  const known = listing?.entries.filter((entry) => entry.itemId).length ?? 0;
  const toggle = (indexes: number[], on: boolean) =>
    setPicked((current) => {
      const next = new Set(current);
      for (const index of indexes) {
        if (on) next.add(index);
        else next.delete(index);
      }
      return next;
    });

  return (
    <section
      className="reflib-add-panel reflib-card"
      aria-label="Get papers from a source"
    >
      <div className="reflib-source-kinds" role="group" aria-label="Source">
        {sources.map((entry) => (
          <button
            key={entry.kind}
            type="button"
            className="reflib-button"
            aria-pressed={entry.kind === kind}
            disabled={Boolean(busy)}
            onClick={() => {
              setKind(entry.kind);
              setListing(null);
              setProblem("");
            }}
          >
            {entry.label}
          </button>
        ))}
      </div>
      <form
        className="reflib-source-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (text.trim() && !busy) void look(text.trim(), kind);
        }}
      >
        <label htmlFor="reflib-source-text">{source.field}</label>
        <div className="reflib-add-actions">
          <input
            id="reflib-source-text"
            className="reflib-input"
            autoFocus
            spellCheck={false}
            placeholder={source.placeholder}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          <button
            type="submit"
            className="reflib-button reflib-primary"
            disabled={!text.trim() || Boolean(busy)}
          >
            {busy === "Looking…" ? busy : "Show papers"}
          </button>
          {kind === "orcid" && ownOrcid ? (
            <button
              type="button"
              className="reflib-button"
              disabled={Boolean(busy)}
              onClick={() => {
                setText(ownOrcid);
                void look(ownOrcid, "orcid");
              }}
            >
              My own papers
            </button>
          ) : null}
          <button type="button" className="reflib-link-button" onClick={onClose}>
            Close
          </button>
        </div>
        <span className="reflib-muted">{source.hint}</span>
      </form>

      {problem ? (
        <Notice tone="error" title="That did not work">
          {problem}
        </Notice>
      ) : null}

      {listing ? (
        <>
          <p className="reflib-source-summary">
            <strong>{listing.name}</strong> · {listing.service} ·{" "}
            {listing.entries.length}
            {listing.total > listing.entries.length ? ` of ${listing.total}` : ""}{" "}
            {listing.entries.length === 1 ? "paper" : "papers"}
            {known ? ` · ${known} already in your library` : ""}
          </p>
          <div className="reflib-add-actions">
            <label className="reflib-source-all">
              <input
                type="checkbox"
                checked={allPicked}
                disabled={!choosable.length || Boolean(busy)}
                onChange={(event) =>
                  toggle(
                    choosable.map(({ index }) => index),
                    event.target.checked,
                  )
                }
              />
              {filter.trim() ? "All that match" : "All new papers"}
            </label>
            <input
              className="reflib-input reflib-source-filter"
              aria-label="Filter these papers"
              placeholder="Filter by title, author, year…"
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
            />
          </div>
          <ul className="reflib-source-list" aria-label={`Papers from ${listing.name}`}>
            {shown.map(({ entry, index }) => (
              <li key={index}>
                <label>
                  <input
                    type="checkbox"
                    checked={!entry.itemId && picked.has(index)}
                    disabled={Boolean(entry.itemId) || Boolean(busy)}
                    onChange={(event) => toggle([index], event.target.checked)}
                  />
                  <span>
                    <span className="reflib-source-title">{entry.title}</span>
                    <span className="reflib-muted">
                      {[entry.authors, entry.year, entry.venue]
                        .filter(Boolean)
                        .join(" · ")}
                      {entry.itemId ? " · Already in your library" : ""}
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <div className="reflib-add-actions">
            <label htmlFor="reflib-source-folder">Put them in</label>
            <select
              id="reflib-source-folder"
              className="reflib-input"
              value={target}
              onChange={(event) => setTarget(event.target.value)}
            >
              <option value={newFolder}>A collection named “{listing.name}”</option>
              <option value={inLibrary}>This library, no collection</option>
              {collectionTree(collections)
                .filter(
                  ({ collection }) =>
                    collection.libraryId === (libraryId ?? mainLibraryId),
                )
                .map(({ collection, depth }) => (
                  <option key={collection.id} value={collection.id}>
                    {`${"\u00A0\u00A0".repeat(depth)}${collection.name}`}
                  </option>
                ))}
            </select>
            <button
              type="button"
              className="reflib-button reflib-primary"
              disabled={!picked.size || Boolean(busy)}
              onClick={() => void add()}
            >
              {busy === "Adding…"
                ? busy
                : `Add ${picked.size} ${picked.size === 1 ? "paper" : "papers"}`}
            </button>
            {busy === "Adding…" ? (
              <span className="reflib-muted" role="status">
                Getting the full details. A long list can take a minute.
              </span>
            ) : null}
          </div>
        </>
      ) : null}
    </section>
  );
}
