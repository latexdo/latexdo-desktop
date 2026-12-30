import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  ChevronRight,
  Folder,
  IdCard,
  Link2,
  LoaderCircle,
  Search,
  Tags,
  UserRound,
  UserRoundPen,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  mainLibraryId,
  type AuthorMatch,
  type AuthorSearch,
  type Collection,
  type ImportResult,
  type SourceKind,
  type SourceListing,
} from "../../../electron/library/types";
import { collectionTree } from "./view";
import { errorText, Notice } from "./ui";

interface Source {
  kind: SourceKind;
  label: string;
  field: string;
  placeholder: string;
  hint: string;
  icon: LucideIcon;
}

const sources: Source[] = [
  {
    kind: "author",
    icon: UserRound,
    label: "Author",
    field: "Author's name",
    placeholder: "First name Last name",
    hint: "Everything they published, from OpenAlex and ORCID.",
  },
  {
    kind: "orcid",
    icon: IdCard,
    label: "ORCID",
    field: "ORCID iD or link",
    placeholder: "0000-0000-0000-0000",
    hint: "Every work on a public ORCID record.",
  },
  {
    kind: "arxiv-author",
    icon: UserRoundPen,
    label: "arXiv author",
    field: "Author's full name, or their arXiv author page",
    placeholder: "First name Last name",
    hint: "People with the same name are listed together.",
  },
  {
    kind: "arxiv-topic",
    icon: Tags,
    label: "arXiv topic",
    field: "Words, or a category such as cat:cs.SE",
    placeholder: "program repair language models",
    hint: "Words, or a category such as cat:cs.SE. Up to 200 papers.",
  },
  {
    kind: "link",
    icon: Link2,
    label: "Link",
    field: "Web address",
    placeholder: "https://cv.hal.science/first-last",
    hint: "A HAL page, a public Zotero group or a .bib file.",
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

interface SourcePanelProps {
  collections: Collection[];
  /** The folder being looked at. */
  collectionId: string | null;
  /** The library being looked at. */
  libraryId?: string;
  /** The ORCID iD of the person's profile, if they connected one. */
  ownOrcid?: string;
  /** The name in the person's profile. */
  ownName?: string;
  /** `search` looks it up at once. */
  initial?: { text: string; kind: SourceKind; search?: boolean };
  onAdded: (result: ImportResult, folder: string | null, kind: SourceKind) => void;
  onClose: () => void;
}

/** The places to look in. Each keeps what was typed and found there. */
export function SourcePanel({ initial, ...props }: SourcePanelProps) {
  const [kind, setKind] = useState<SourceKind>(initial?.kind ?? "orcid");
  const [visited, setVisited] = useState<readonly SourceKind[]>([kind]);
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
            aria-pressed={entry.kind === kind}
            onClick={() => {
              setKind(entry.kind);
              setVisited((all) =>
                all.includes(entry.kind) ? all : [...all, entry.kind],
              );
            }}
          >
            <entry.icon size={14} aria-hidden />
            {entry.label}
          </button>
        ))}
      </div>
      {sources
        .filter((entry) => visited.includes(entry.kind))
        .map((entry) => (
          <SourceSearch
            key={entry.kind}
            {...props}
            source={entry}
            shown={entry.kind === kind}
            initial={initial?.kind === entry.kind ? initial : undefined}
          />
        ))}
    </section>
  );
}

/** Lists the papers of a person, topic or file, and adds the ticked ones. */
function SourceSearch({
  source,
  shown: inSight,
  collections,
  collectionId,
  libraryId,
  ownOrcid,
  ownName,
  initial,
  onAdded,
  onClose,
}: SourcePanelProps & { source: Source; shown: boolean }) {
  const { kind } = source;
  const [text, setText] = useState(initial?.text ?? "");
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (inSight) field.current?.focus();
  }, [inSight]);
  const [listing, setListing] = useState<SourceListing | null>(null);
  const [people, setPeople] = useState<AuthorSearch | null>(null);
  const [picked, setPicked] = useState<ReadonlySet<number>>(new Set());
  const [filter, setFilter] = useState("");
  const [target, setTarget] = useState(collectionId ?? newFolder);
  const [busy, setBusy] = useState("");
  const [problem, setProblem] = useState("");
  const own = kind === "author" ? ownName : kind === "orcid" ? ownOrcid : undefined;
  // A click elsewhere closes the rest; what was looked up needs a button.
  const close = (
    <button
      type="button"
      className="reflib-source-close"
      aria-label="Close"
      title="Close"
      onClick={onClose}
    >
      <X size={15} aria-hidden />
    </button>
  );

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
  const lookFor = (person: AuthorMatch) =>
    look([person.id, person.orcid].filter(Boolean).join(" "), "author");
  const search = async (query: string, from: SourceKind) => {
    setPeople(null);
    if (from !== "author" || sourceOf(query) === "orcid") return look(query, from);
    let only: AuthorMatch | undefined;
    await work("Looking…", async () => {
      setListing(null);
      const found = await window.latexdo.library.findAuthors(query);
      if (!found.matches.length)
        throw new Error(
          found.partial
            ? "OpenAlex did not answer, and ORCID knows nobody by that name. Try again later, or paste an ORCID iD."
            : `Nobody called ${query} was found. Check the spelling, or paste an ORCID iD.`,
        );
      // Never a guess between two people: someone else's papers are worse
      // than one more click.
      if (found.matches.length === 1) only = found.matches[0];
      else setPeople(found);
    });
    if (only) await lookFor(only);
  };
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !initial?.search || !initial.text.trim()) return;
    started.current = true;
    void search(initial.text.trim(), initial.kind);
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
      onAdded(result, folder, kind);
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
    <div
      className="reflib-source"
      hidden={!inSight}
      data-keep-open={busy || listing || people ? "" : undefined}
    >
      <form
        className="reflib-source-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (text.trim() && !busy) void search(text.trim(), kind);
        }}
      >
        <div className="reflib-source-field">
          <source.icon size={16} aria-hidden />
          <input
            ref={field}
            aria-label={source.field}
            spellCheck={false}
            placeholder={source.placeholder}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          <button
            type="submit"
            aria-label="Show papers"
            title="Show papers"
            disabled={!text.trim() || Boolean(busy)}
          >
            {busy === "Looking…" ? (
              <LoaderCircle size={15} className="spin" aria-hidden />
            ) : (
              <ArrowRight size={15} aria-hidden />
            )}
          </button>
        </div>
        <div className="reflib-source-hint">
          <span role="status">{busy === "Looking…" ? busy : source.hint}</span>
          {own && text.trim() !== own ? (
            <button
              type="button"
              disabled={Boolean(busy)}
              onClick={() => {
                setText(own);
                void search(own, kind);
              }}
            >
              <UserRound size={13} aria-hidden />
              My own papers
            </button>
          ) : null}
        </div>
      </form>

      {problem ? (
        <Notice tone="error" title="That did not work">
          {problem}
        </Notice>
      ) : null}

      {people && !listing ? (
        <>
          <p className="reflib-source-summary">
            <strong>
              {people.matches.length}
              {people.more ? " or more" : ""} people have this name.
            </strong>{" "}
            Choose the right one.
            {close}
          </p>
          <ul className="reflib-source-list" aria-label="People with this name">
            {people.matches.map((person) => (
              <li key={person.id || person.orcid}>
                <button
                  type="button"
                  className="reflib-source-person"
                  disabled={Boolean(busy)}
                  onClick={() => void lookFor(person)}
                >
                  <UserRound size={16} aria-hidden />
                  <span className="reflib-source-title">{person.name}</span>
                  <ChevronRight size={14} aria-hidden />
                  <span className="reflib-muted">
                    {[
                      person.institution,
                      person.papers === null
                        ? ""
                        : `${person.papers} ${person.papers === 1 ? "paper" : "papers"}`,
                      person.orcid && `ORCID ${person.orcid}`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                  {person.topics.length ? (
                    <span className="reflib-muted">{person.topics.join(", ")}</span>
                  ) : null}
                </button>
              </li>
            ))}
          </ul>
          <p className="reflib-muted">
            {people.partial
              ? "OpenAlex did not answer, so this list is from ORCID alone. "
              : ""}
            Not in the list? Paste an ORCID iD instead of the name.
          </p>
        </>
      ) : null}

      {listing ? (
        <>
          {people ? (
            <button
              type="button"
              className="reflib-link-button reflib-source-back"
              disabled={Boolean(busy)}
              onClick={() => setListing(null)}
            >
              Someone else with this name
            </button>
          ) : null}
          <header className="reflib-source-head">
            <div>
              <h2>{listing.name}</h2>
              <p>
                {listing.entries.length}
                {listing.total > listing.entries.length
                  ? ` of ${listing.total}`
                  : ""}{" "}
                {listing.entries.length === 1 ? "paper" : "papers"}
                {known ? ` · ${known} already in your library` : ""}
                {` · ${listing.service}`}
              </p>
            </div>
            {close}
          </header>
          {kind === "author" && listing.total > listing.entries.length ? (
            <p className="reflib-muted">
              The list is not complete. Add these, then look again later for the rest.
            </p>
          ) : null}
          <div className="reflib-source-bar">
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
            <label className="reflib-source-filter">
              <Search size={14} aria-hidden />
              <input
                aria-label="Filter these papers"
                placeholder="Title, author, year"
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
              />
            </label>
          </div>
          <ul className="reflib-source-list" aria-label={`Papers from ${listing.name}`}>
            {shown.map(({ entry, index }) => (
              <li key={index}>
                <label data-known={entry.itemId ? "" : undefined}>
                  <input
                    type="checkbox"
                    checked={!entry.itemId && picked.has(index)}
                    disabled={Boolean(entry.itemId) || Boolean(busy)}
                    onChange={(event) => toggle([index], event.target.checked)}
                  />
                  <span>
                    <span className="reflib-source-title">{entry.title}</span>
                    <span className="reflib-muted">
                      {[
                        entry.itemId ? "Already in your library" : "",
                        entry.authors,
                        // Said once above, when it is the same for all.
                        entry.venue === listing.service ? "" : entry.venue,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                  <time>{entry.year}</time>
                </label>
              </li>
            ))}
            {shown.length ? null : (
              <li className="reflib-source-none">Nothing matches.</li>
            )}
          </ul>
          <div className="reflib-source-end">
            <label className="reflib-source-folder">
              <Folder size={15} aria-hidden />
              <select
                aria-label="Put them in"
                value={target}
                onChange={(event) => setTarget(event.target.value)}
              >
                <option value={newFolder}>New collection “{listing.name}”</option>
                <option value={inLibrary}>No collection</option>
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
            </label>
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
    </div>
  );
}
