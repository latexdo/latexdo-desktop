import {
  type ReactNode,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ChevronDown, ChevronUp, Search, SlidersHorizontal, X } from "lucide-react";
import {
  defaultProjectSearchOptions,
  formatProjectSearchResults,
  searchProjectFiles,
  type ProjectSearchFile,
  type ProjectSearchMatch,
  type ProjectSearchOptions,
} from "../search/projectSearch";
import { fileNameForDisplay, pathForDisplay } from "../pathDisplay";
import "./switch.css";

interface ProjectSearchPanelProps {
  files: ProjectSearchFile[];
  loading?: boolean;
  error?: string;
  activePath?: string;
  onOpenMatch: (match: ProjectSearchMatch) => void;
  /** Query to start with (e.g. the editor selection when opened by Cmd/Ctrl+F). */
  initialQuery?: string;
  /** One file only: its name and the choice of files would say nothing. */
  singleFile?: boolean;
  /** Shown under the search line: where to search. */
  children?: ReactNode;
  onClose: () => void;
}

/** One line for each result; more of the text around it is an option. */
const usualOptions: ProjectSearchOptions = {
  ...defaultProjectSearchOptions,
  contextLines: 0,
};

const switches = [
  ["matchCase", "Match case"],
  ["wholeWord", "Whole words"],
  ["useRegex", "Regular expression"],
] as const;

function updateOption<K extends keyof ProjectSearchOptions>(
  options: ProjectSearchOptions,
  key: K,
  value: ProjectSearchOptions[K],
): ProjectSearchOptions {
  return { ...options, [key]: value };
}

function HighlightedLine({ match }: { match: ProjectSearchMatch }) {
  const start = Math.max(0, match.column - 1);
  const end = Math.max(start, match.endColumn - 1);
  return (
    <>
      {match.lineText.slice(0, start)}
      <mark>{match.lineText.slice(start, end)}</mark>
      {match.lineText.slice(end)}
    </>
  );
}

export function ProjectSearchPanel({
  files,
  loading = false,
  error = "",
  activePath,
  onOpenMatch,
  initialQuery = "",
  singleFile = false,
  children,
  onClose,
}: ProjectSearchPanelProps) {
  const [options, setOptions] = useState<ProjectSearchOptions>(() => ({
    ...usualOptions,
    query: initialQuery,
  }));
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(-1);
  const queryRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    queryRef.current?.focus();
    queryRef.current?.select();
  }, []);
  const [copied, setCopied] = useState(false);
  const deferredQuery = useDeferredValue(options.query);

  const searchOptions = useMemo(
    () => ({
      ...options,
      query: deferredQuery,
      ...(singleFile ? { include: "", exclude: "" } : null),
    }),
    [deferredQuery, options, singleFile],
  );
  const result = useMemo(
    () => searchProjectFiles(files, searchOptions),
    [files, searchOptions],
  );
  const allMatches = useMemo(
    () => result.files.flatMap((file) => file.matches),
    [result],
  );
  const queryPending = options.query !== deferredQuery;
  useEffect(() => setCurrentIndex(-1), [result]);
  const resultsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    resultsRef.current
      ?.querySelector(".project-search-match.current")
      ?.scrollIntoView?.({ block: "nearest" });
  }, [currentIndex]);

  /** Enter steps to the next match, Shift+Enter to the previous one. */
  const step = (direction: 1 | -1) => {
    if (!allMatches.length) return;
    const next =
      currentIndex < 0
        ? direction === 1
          ? 0
          : allMatches.length - 1
        : (currentIndex + direction + allMatches.length) % allMatches.length;
    setCurrentIndex(next);
    onOpenMatch(allMatches[next]);
  };
  const currentMatch = currentIndex >= 0 ? allMatches[currentIndex] : null;

  const setOption = useCallback(
    <K extends keyof ProjectSearchOptions>(key: K, value: ProjectSearchOptions[K]) => {
      setOptions((current) => updateOption(current, key, value));
    },
    [],
  );

  const copyResults = useCallback(async () => {
    const formatted = formatProjectSearchResults(result);
    if (!formatted || !navigator.clipboard?.writeText) {
      return;
    }
    await navigator.clipboard.writeText(formatted);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  }, [result]);

  const problem = error || result.error;
  const changed = (Object.keys(usualOptions) as (keyof ProjectSearchOptions)[]).some(
    (key) => key !== "query" && searchOptions[key] !== usualOptions[key],
  );
  const position =
    loading || queryPending
      ? "Searching…"
      : allMatches.length
        ? `${currentIndex >= 0 ? currentIndex + 1 : 0} of ${allMatches.length}${result.truncated ? "+" : ""}`
        : "No results";

  return (
    <div className="project-search-panel">
      <div className="project-search-line">
        <Search size={17} aria-hidden="true" />
        <input
          ref={queryRef}
          aria-label="Find"
          value={options.query}
          onChange={(event) => setOption("query", event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              step(event.shiftKey ? -1 : 1);
            } else if (event.key === "Escape") {
              event.preventDefault();
              onClose();
            }
          }}
          placeholder="Find"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
        />
        {options.query && !problem ? (
          <span className="project-search-position" aria-live="polite">
            {position}
          </span>
        ) : null}
        {allMatches.length ? (
          <>
            <button
              type="button"
              onClick={() => step(-1)}
              title="Previous (Shift+Enter)"
              aria-label="Previous result"
            >
              <ChevronUp size={16} />
            </button>
            <button
              type="button"
              onClick={() => step(1)}
              title="Next (Enter)"
              aria-label="Next result"
            >
              <ChevronDown size={16} />
            </button>
          </>
        ) : null}
        <button
          type="button"
          className={changed ? "changed" : undefined}
          onClick={() => setOptionsOpen((open) => !open)}
          title="Options"
          aria-label="Search options"
          aria-expanded={optionsOpen}
        >
          <SlidersHorizontal size={15} />
        </button>
        <button
          type="button"
          onClick={onClose}
          title="Close (Escape)"
          aria-label="Close find"
        >
          <X size={16} />
        </button>
      </div>

      {children}

      {optionsOpen ? (
        <div className="project-search-options" role="group" aria-label="Options">
          {switches.map(([key, label]) => (
            <label key={key}>
              <span>{label}</span>
              <input
                type="checkbox"
                role="switch"
                className="switch-input"
                checked={options[key]}
                onChange={(event) => setOption(key, event.target.checked)}
              />
            </label>
          ))}
          {singleFile ? null : (
            <>
              <label>
                <span>Only in</span>
                <input
                  value={options.include}
                  onChange={(event) => setOption("include", event.target.value)}
                  placeholder="chapters/**"
                  spellCheck={false}
                />
              </label>
              <label>
                <span>Leave out</span>
                <input
                  value={options.exclude}
                  onChange={(event) => setOption("exclude", event.target.value)}
                  placeholder="*.log"
                  spellCheck={false}
                />
              </label>
            </>
          )}
          <label>
            <span>Lines around</span>
            <select
              value={options.contextLines}
              onChange={(event) =>
                setOption("contextLines", Number(event.target.value))
              }
            >
              {[0, 1, 2, 3].map((count) => (
                <option key={count} value={count}>
                  {count || "None"}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Most results</span>
            <select
              value={options.maxResults}
              onChange={(event) => setOption("maxResults", Number(event.target.value))}
            >
              {[100, 500, 1000, 5000].map((count) => (
                <option key={count} value={count}>
                  {count.toLocaleString("en")}
                </option>
              ))}
            </select>
          </label>
          {result.totalMatches ? (
            <button type="button" onClick={() => void copyResults()}>
              {copied ? "Copied" : "Copy results"}
            </button>
          ) : null}
        </div>
      ) : null}

      {problem ? (
        <p className="project-search-problem" role="alert">
          {problem}
        </p>
      ) : null}

      {result.files.length ? (
        <div className="project-search-results" ref={resultsRef}>
          {result.files.map((file) => (
            <section key={file.path}>
              {singleFile ? null : (
                <h3 title={pathForDisplay(file.path)}>
                  <span>{fileNameForDisplay(file.path)}</span>
                  <small>{file.matches.length}</small>
                </h3>
              )}
              {file.matches.map((match) => (
                <button
                  key={match.id}
                  type="button"
                  className={`project-search-match ${
                    activePath === match.path ? "active-file" : ""
                  } ${match === currentMatch ? "current" : ""}`}
                  aria-current={match === currentMatch ? "true" : undefined}
                  onClick={() => {
                    setCurrentIndex(allMatches.indexOf(match));
                    onOpenMatch(match);
                  }}
                >
                  {match.before.map((line, index) => (
                    <span
                      key={`before-${index}`}
                      className="project-search-context-line"
                    >
                      <b>{match.line - match.before.length + index}</b>
                      <span>{line || " "}</span>
                    </span>
                  ))}
                  <span className="project-search-hit-line">
                    <b>{match.line}</b>
                    <span>
                      <HighlightedLine match={match} />
                    </span>
                  </span>
                  {match.after.map((line, index) => (
                    <span
                      key={`after-${index}`}
                      className="project-search-context-line"
                    >
                      <b>{match.line + index + 1}</b>
                      <span>{line || " "}</span>
                    </span>
                  ))}
                </button>
              ))}
            </section>
          ))}
        </div>
      ) : null}
    </div>
  );
}
