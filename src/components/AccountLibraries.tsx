import React from "react";
import { BookOpen, ChevronRight, LibraryBig, Plus, UserSearch } from "lucide-react";
import {
  mainLibraryId,
  type LibraryInfo,
  type LibrarySnapshot,
} from "../../electron/library/types";
import { errorText } from "../features/library/ui";
import { uiLocale } from "../uiLocale";

function summary(library: LibraryInfo, items: LibrarySnapshot["items"]): string {
  const own = items.filter((item) => item.libraryId === library.id && !item.deleted);
  if (!own.length) return "No papers yet";
  const read = own.filter((item) => item.finishedAt).length;
  const papers = `${own.length.toLocaleString(uiLocale())} ${own.length === 1 ? "paper" : "papers"}`;
  return read ? `${papers}, ${read.toLocaleString(uiLocale())} read` : papers;
}

/** The person's libraries: what is in each one, and the way into it. */
export const AccountLibraries: React.FC<{
  onOpen: (libraryId: string) => void;
  /** Looks the author up; absent until there is a name to look for. */
  onFindPapers?: () => void;
}> = ({ onOpen, onFindPapers }) => {
  const [snapshot, setSnapshot] = React.useState<LibrarySnapshot | null>(null);
  const [problem, setProblem] = React.useState("");
  const [name, setName] = React.useState<string | null>(null);
  const [creating, setCreating] = React.useState(false);

  React.useEffect(() => {
    let shown = true;
    const refresh = () =>
      void window.latexdo.library.snapshot().then(
        (next) => {
          if (!shown) return;
          setSnapshot(next);
          setProblem("");
        },
        (reason: unknown) => shown && setProblem(errorText(reason)),
      );
    refresh();
    const stop = window.latexdo.library.onChanged(refresh);
    return () => {
      shown = false;
      stop();
    };
  }, []);

  const create = async () => {
    if (!name?.trim() || creating) return;
    setCreating(true);
    try {
      onOpen((await window.latexdo.library.createLibrary(name.trim())).id);
    } catch (reason) {
      setProblem(errorText(reason));
      setCreating(false);
    }
  };

  return (
    <section className="sheet-group" aria-label="Library">
      <h3>{(snapshot?.libraries.length ?? 1) > 1 ? "Libraries" : "Library"}</h3>
      <ul className="sheet-rows">
        {snapshot?.libraries.map((library) => {
          const Icon = library.id === mainLibraryId ? BookOpen : LibraryBig;
          return (
            <li key={library.id}>
              <button
                type="button"
                className="sheet-row"
                aria-label={`Open ${library.name}`}
                aria-describedby={`account-library-${library.id}`}
                onClick={() => onOpen(library.id)}
              >
                <Icon size={20} strokeWidth={1.7} aria-hidden="true" />
                <span className="sheet-row-text">
                  <strong>{library.name}</strong>
                </span>
                <span className="sheet-row-value" id={`account-library-${library.id}`}>
                  {summary(library, snapshot.items)}
                </span>
                <ChevronRight size={16} className="sheet-chevron" aria-hidden="true" />
              </button>
            </li>
          );
        })}
        <li>
          {name === null ? (
            <button type="button" className="sheet-row" onClick={() => setName("")}>
              <Plus size={20} strokeWidth={1.7} aria-hidden="true" />
              New library
            </button>
          ) : (
            <form
              className="sheet-row"
              onSubmit={(event) => {
                event.preventDefault();
                void create();
              }}
            >
              <input
                className="account-input"
                aria-label="New library name"
                placeholder="Name, such as Teaching"
                autoFocus
                maxLength={200}
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
              <button
                type="submit"
                className="sheet-link"
                disabled={!name.trim() || creating}
              >
                Create
              </button>
              <button
                type="button"
                className="sheet-link"
                onClick={() => setName(null)}
              >
                Cancel
              </button>
            </form>
          )}
        </li>
        <li>
          <button
            type="button"
            className="sheet-row"
            aria-label="Find my papers"
            aria-describedby="account-find-papers"
            disabled={!onFindPapers}
            onClick={onFindPapers}
          >
            <UserSearch size={20} strokeWidth={1.7} aria-hidden="true" />
            <span className="sheet-row-text">
              <strong>Find my papers</strong>
              <small id="account-find-papers">
                {onFindPapers
                  ? "Looks you up on OpenAlex and ORCID. You choose which papers to keep."
                  : "Add your name above first."}
              </small>
            </span>
            <ChevronRight size={16} className="sheet-chevron" aria-hidden="true" />
          </button>
        </li>
      </ul>
      {problem ? (
        <p className="account-problem" role="alert">
          {problem}
        </p>
      ) : null}
    </section>
  );
};
