import { useMemo } from "react";
import { creatorName } from "../../../electron/library/text";
import type { Item } from "../../../electron/library/types";
import { KnowledgeGraphView } from "../../components/KnowledgeGraphView";
import type { CitationEntry } from "../../latex/latexIndex";
import {
  buildKnowledgeGraph,
  type KnowledgeGraphParams,
} from "../graph/knowledgeGraph";
import { errorText } from "./ui";
import { year } from "./view";

/** A library item in the words the graph and the paper search use. */
export function graphEntry(item: Item): CitationEntry {
  return {
    key: item.citationKey || item.id,
    type: item.type,
    title: item.title,
    author: item.creators
      .filter((creator) => creator.role === "author")
      .map((creator) =>
        creator.literal
          ? `{${creator.literal}}`
          : creator.given
            ? `${creator.family}, ${creator.given}`
            : creatorName(creator),
      )
      .join(" and "),
    year: year(item),
    journal: item.containerTitle || undefined,
    doi: item.doi || undefined,
    url: item.url || undefined,
    abstract: item.abstract || undefined,
    keywords: item.tags.join(", ") || undefined,
    sourceFile: "",
  };
}

/** How the papers of a library, or of one collection, relate to each other. */
export function LibraryGraph({
  items,
  name,
  libraryId,
  params,
  onParamsChange,
  onCite,
  onShowAll,
  onFindPapers,
  onProblem,
  onToast,
}: {
  items: Item[];
  /** The library or collection they are in. */
  name: string;
  libraryId: string;
  params: KnowledgeGraphParams;
  onParamsChange: (params: KnowledgeGraphParams) => void;
  onCite?: (items: Item[]) => Promise<void>;
  /** From a collection's graph to the whole library's. */
  onShowAll?: () => void;
  onFindPapers: () => void;
  onProblem: (message: string) => void;
  onToast: (message: string) => void;
}) {
  const entries = useMemo(() => items.map(graphEntry), [items]);
  const graph = useMemo(
    () => buildKnowledgeGraph(entries, [], params),
    [entries, params],
  );
  const entriesByKey = useMemo(
    () => new Map(entries.map((entry) => [entry.key, entry])),
    [entries],
  );
  const target = useMemo(() => [name], [name]);
  const cite = (key: string) => {
    const item = items.find((entry) => (entry.citationKey || entry.id) === key);
    if (item)
      void onCite?.([item]).catch((reason: unknown) => onProblem(errorText(reason)));
  };
  return (
    <KnowledgeGraphView
      graph={graph}
      params={params}
      onParamsChange={onParamsChange}
      entriesByKey={entriesByKey}
      onInsertCitation={onCite ? cite : undefined}
      bibFiles={target}
      onAppendBibEntry={async (_target, bibtex) => {
        await window.latexdo.library.importText(bibtex, null, libraryId);
        onToast("Added the paper to your library.");
      }}
      onOpenExternal={(url) => void window.latexdo.openExternalUrl(url)}
      library={{
        title: `Knowledge graph · ${name}`,
        onShowAll,
        empty: (
          <>
            <strong>No papers here yet</strong>
            <span>
              Add papers to this library and the graph draws itself. Your name is enough
              to bring in everything you published.
            </span>
            <button type="button" className="kg-btn" onClick={onFindPapers}>
              Find my papers
            </button>
          </>
        ),
      }}
    />
  );
}
