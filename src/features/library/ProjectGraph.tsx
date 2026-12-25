import { useEffect, useState, type ComponentProps } from "react";
import { cleanArxiv } from "../../../electron/library/identifiers";
import type { Item } from "../../../electron/library/types";
import { KnowledgeGraphView } from "../../components/KnowledgeGraphView";
import type { CitationEntry } from "../../latex/latexIndex";
import { projectEntryForItem } from "./citeFromLibrary";
import { requestInLibrary, type LibraryRequest } from "./libraryRequest";
import { readableAttachment } from "./view";

/** The paper of a .bib file in the person's library, whatever its key there. */
export const itemForEntry = (entry: CitationEntry, items: readonly Item[]) =>
  items.find((item) => !item.deleted && projectEntryForItem(item, [entry]));

/** What the library looks a paper up by: with it comes a link to its PDF. */
function identifierOf(entry: CitationEntry): string {
  const arxiv = [entry.eprint, entry.url, entry.journal]
    .filter((text) => text && (text === entry.eprint || /arxiv/i.test(text)))
    .map((text) => cleanArxiv(text!))
    .find(Boolean);
  return entry.doi?.trim() || (arxiv ? `arXiv:${arxiv}` : "");
}

/** An entry as text, for what no catalogue knows. */
function entryText(entry: CitationEntry): string {
  const fields = Object.entries({
    title: entry.title,
    author: entry.author,
    year: entry.year,
    journal: entry.journal,
    booktitle: entry.booktitle,
    doi: entry.doi,
    url: entry.url,
    abstract: entry.abstract,
  }).filter(([, value]) => value);
  return `@${entry.type || "misc"}{${entry.key},\n${fields
    .map(([name, value]) => `  ${name} = {${value}}`)
    .join(",\n")}\n}`;
}

/** The graph of the open paper, which knows what the library already has. */
export function ProjectGraph({
  onOpenLibrary,
  ...graph
}: ComponentProps<typeof KnowledgeGraphView> & {
  /** Brings the library's tab to the front; absent where there is none. */
  onOpenLibrary?: () => void;
}) {
  const [items, setItems] = useState<Item[]>([]);
  const connected = Boolean(onOpenLibrary);
  useEffect(() => {
    const library = window.latexdo?.library;
    if (!connected || !library?.snapshot) return;
    let gone = false;
    const refresh = () =>
      void library
        .snapshot()
        .then((snapshot) => {
          if (!gone) setItems(snapshot.items);
        })
        // The library's own tab says what is wrong with it.
        .catch(() => undefined);
    refresh();
    const stop = library.onChanged?.(refresh);
    return () => {
      gone = true;
      stop?.();
    };
  }, [connected]);

  const entryOf = (key: string) => graph.entriesByKey.get(key);
  const find = (key: string) => {
    const entry = entryOf(key);
    return entry && itemForEntry(entry, items);
  };
  const go = (request: LibraryRequest) => {
    requestInLibrary(request);
    onOpenLibrary!();
  };
  return (
    <KnowledgeGraphView
      {...graph}
      onSwitchScope={connected ? () => go({ show: "graph" }) : undefined}
      savedPapers={
        connected
          ? {
              find: (key) => {
                const item = find(key);
                if (!item) return undefined;
                const pdf = readableAttachment(item);
                return { pdf: !pdf ? null : pdf.kind === "link" ? "link" : "kept" };
              },
              onRead: (key) => {
                const item = find(key);
                if (item) go({ show: "pdf", id: item.id });
              },
              onShow: (key) => {
                const item = find(key);
                if (item) go({ show: "item", id: item.id });
              },
              onSave: async (key) => {
                const entry = entryOf(key);
                if (!entry) return;
                const { library } = window.latexdo;
                const identifier = identifierOf(entry);
                const outcomes = identifier
                  ? await library.add(identifier, null).catch(() => [])
                  : [];
                // Offline, or unknown there: what the .bib file says is enough.
                if (!outcomes.some((outcome) => outcome.itemId)) {
                  const result = await library.importText(entryText(entry), null);
                  if (!result.added && !result.duplicates)
                    throw new Error("This paper could not be saved.");
                }
                setItems((await library.snapshot()).items);
              },
            }
          : undefined
      }
    />
  );
}
