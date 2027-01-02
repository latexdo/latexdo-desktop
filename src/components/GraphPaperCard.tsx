import { useEscape } from "../useEscape";
import { useState } from "react";
import {
  BookOpen,
  Calendar,
  Check,
  Circle,
  CircleCheck,
  Copy,
  FileDown,
  FileText,
  Globe,
  Landmark,
  LibraryBig,
  Lightbulb,
  type LucideIcon,
  Plus,
  Quote,
  Search,
  UserRound,
  X,
} from "lucide-react";
import { cleanArxiv } from "../../electron/library/identifiers";
import {
  edgeRelationLabels,
  type EdgeRelation,
  type GraphEdge,
  type GraphNode,
} from "../features/graph/knowledgeGraph";
import type { CitationEntry } from "../latex/latexIndex";

const relationIcons: Record<EdgeRelation, LucideIcon> = {
  "shared-author": UserRound,
  "shared-venue": Landmark,
  "shared-year": Calendar,
  "title-similarity": Lightbulb,
};

export function RelationIcon({ relation }: { relation: EdgeRelation }) {
  const Icon = relationIcons[relation];
  return <Icon size={13} data-relation={relation} aria-hidden="true" />;
}

/** The same paper in the person's own library. */
export interface PaperInLibrary {
  /** There is a PDF: kept here, or a link that is downloaded first. */
  pdf: "kept" | "link" | null;
}

/** What the graph can do with the person's own library. */
export interface GraphLibrary {
  find(key: string): PaperInLibrary | undefined;
  /** Opens its PDF in LatexDo. */
  onRead(key: string): void;
  /** Shows it in the library's list. */
  onShow(key: string): void;
  /** Absent in the library's own graph, where every paper is saved. */
  onSave?(key: string): Promise<void>;
}

/** "Smith, Jane and Doe, John" as people write it: "Jane Smith, John Doe". */
export function readableAuthors(author: string): string {
  return author
    .split(/\s+and\s+/i)
    .map((person) => {
      const plain = person.replace(/[{}]/g, "").trim();
      if (/^others$/i.test(plain)) return "and others";
      const [family, ...given] = plain.split(/\s*,\s*/);
      return given.length ? `${given.join(" ")} ${family}` : plain;
    })
    .filter(Boolean)
    .join(", ")
    .replace(/, and others$/, " and others");
}

/** Where a paper can be opened on the web. */
export function webAddresses(entry: CitationEntry | undefined, title = "") {
  const doi = entry?.doi?.replace(/^https?:\/\/(dx\.)?doi\.org\//i, "").trim();
  const url = /^https?:\/\//i.test(entry?.url ?? "") ? entry!.url! : "";
  const arxiv = [entry?.eprint, entry?.url, entry?.journal, doi]
    .filter((text): text is string => Boolean(text))
    .filter((text) => text === entry?.eprint || /arxiv/i.test(text))
    .map(cleanArxiv)
    .find(Boolean);
  return {
    page: doi
      ? `https://doi.org/${doi}`
      : url || (arxiv ? `https://arxiv.org/abs/${arxiv}` : ""),
    pdf: arxiv
      ? `https://arxiv.org/pdf/${arxiv}`
      : /\.pdf(?:[?#]|$)/i.test(url)
        ? url
        : "",
    search: title
      ? `https://scholar.google.com/scholar?q=${encodeURIComponent(title.replace(/[{}]/g, ""))}`
      : "",
  };
}

function Tile({
  icon: Icon,
  tone,
  label,
  hint,
  busy,
  onClick,
}: {
  icon: LucideIcon;
  tone: "blue" | "green" | "orange" | "violet" | "grey";
  label: string;
  hint: string;
  busy?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="kg-tile"
      data-tone={tone}
      title={hint}
      disabled={busy}
      onClick={onClick}
    >
      <Icon size={18} strokeWidth={1.8} aria-hidden="true" />
      {label}
    </button>
  );
}

/** One paper of the graph: what it is, where to read it, what it relates to. */
export function GraphPaperCard({
  node,
  entry,
  nodes,
  neighbors,
  ownLibrary,
  library,
  onInsertCitation,
  onOpen,
  onSelect,
  onChangeLinks,
}: {
  node: GraphNode;
  entry: CitationEntry | undefined;
  nodes: GraphNode[];
  neighbors: Array<{ key: string; edge: GraphEdge }>;
  /** Whether this is the graph of the library itself. */
  ownLibrary: boolean;
  library?: GraphLibrary;
  onInsertCitation?: (key: string) => void;
  onOpen: (url: string) => void;
  onSelect: (key: string | null) => void;
  onChangeLinks: () => void;
}) {
  const [showAll, setShowAll] = useState(false);
  useEscape(() => onSelect(null), { shared: true });
  const [only, setOnly] = useState<EdgeRelation | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");
  const [copied, setCopied] = useState(false);
  const saved = library?.find(node.key);
  const web = webAddresses(entry, node.title ?? "");
  const kinds = (Object.keys(relationIcons) as EdgeRelation[])
    .map((relation) => ({
      relation,
      count: neighbors.filter(({ edge }) => edge.relations.includes(relation)).length,
    }))
    .filter(({ count }) => count > 0);
  const shown = only
    ? neighbors.filter(({ edge }) => edge.relations.includes(only))
    : neighbors;

  const save = async () => {
    setSaving(true);
    setProblem("");
    try {
      await library!.onSave!(node.key);
    } catch (error) {
      setProblem(
        error instanceof Error ? error.message : "This paper could not be saved.",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <aside className="kg-inspector" aria-label="Paper details">
      <div className="kg-inspector-head">
        <span className="kg-badges">
          {ownLibrary ? null : (
            <span className="kg-badge" data-tone={node.cited ? "green" : "grey"}>
              {node.cited ? (
                <CircleCheck size={13} aria-hidden="true" />
              ) : (
                <Circle size={13} aria-hidden="true" />
              )}
              {node.cited ? "Cited in your text" : "Not cited yet"}
            </span>
          )}
          {saved ? (
            <span className="kg-badge" data-tone="blue">
              <LibraryBig size={13} aria-hidden="true" />
              In your library
            </span>
          ) : null}
        </span>
        <button
          type="button"
          className="kg-icon"
          onClick={() => onSelect(null)}
          aria-label="Close"
        >
          <X size={14} />
        </button>
      </div>
      <div className="kg-inspector-body">
        <h3 className="kg-title">{node.title || node.label}</h3>
        <ul className="kg-facts">
          {entry?.author ? (
            <li>
              <UserRound size={14} aria-label="Authors" />
              {readableAuthors(entry.author)}
            </li>
          ) : null}
          {node.venue ? (
            <li>
              <Landmark size={14} aria-label="Published in" />
              {node.venue}
            </li>
          ) : null}
          {node.year ? (
            <li>
              <Calendar size={14} aria-label="Year" />
              {node.year}
            </li>
          ) : null}
        </ul>

        <button
          type="button"
          className="kg-cite-btn"
          onClick={() => onInsertCitation?.(node.key)}
          disabled={!onInsertCitation}
          title={
            onInsertCitation
              ? "Writes the citation where your cursor is"
              : "Open a LaTeX document to insert a citation"
          }
        >
          <Quote size={14} aria-hidden="true" /> Insert citation
        </button>

        <div className="kg-tiles">
          {saved?.pdf ? (
            <Tile
              icon={BookOpen}
              tone="blue"
              label="Read PDF"
              hint={
                saved.pdf === "link"
                  ? "Downloads the PDF into your library, then opens it here"
                  : "Opens the PDF from your library, here in LatexDo"
              }
              onClick={() => library!.onRead(node.key)}
            />
          ) : null}
          {web.pdf ? (
            <Tile
              icon={FileDown}
              tone="orange"
              label="PDF on the web"
              hint="Opens the PDF in your browser"
              onClick={() => onOpen(web.pdf)}
            />
          ) : null}
          {web.page ? (
            <Tile
              icon={Globe}
              tone="green"
              label="Web page"
              hint="Opens the page of this paper in your browser"
              onClick={() => onOpen(web.page)}
            />
          ) : web.search ? (
            <Tile
              icon={Search}
              tone="green"
              label="Find on the web"
              hint="Searches its title in Google Scholar, in your browser"
              onClick={() => onOpen(web.search)}
            />
          ) : null}
          {saved ? (
            <Tile
              icon={LibraryBig}
              tone="violet"
              label={ownLibrary ? "Show in list" : "Show in library"}
              hint="Your notes, tags and files for this paper"
              onClick={() => library!.onShow(node.key)}
            />
          ) : library?.onSave ? (
            <Tile
              icon={Plus}
              tone="violet"
              label={saving ? "Saving…" : "Save to library"}
              hint="Keeps this paper in your library, and looks for its PDF"
              busy={saving}
              onClick={() => void save()}
            />
          ) : null}
          <Tile
            icon={copied ? Check : Copy}
            tone="grey"
            label={copied ? "Copied" : "Copy key"}
            hint={`Copy the citation key: ${node.key}`}
            onClick={() => {
              void navigator.clipboard?.writeText(node.key);
              setCopied(true);
            }}
          />
        </div>
        {problem ? (
          <p className="kg-problem" role="alert">
            {problem}
          </p>
        ) : null}

        {entry?.abstract ? (
          <details className="kg-paper-abstract">
            <summary>
              <FileText size={14} aria-hidden="true" /> Abstract
            </summary>
            <p>{entry.abstract}</p>
          </details>
        ) : null}

        <div className="kg-neighbors">
          <span className="kg-neighbors-head">
            {neighbors.length
              ? `Connected to ${neighbors.length} ${neighbors.length === 1 ? "paper" : "papers"}`
              : "Connections"}
          </span>
          {neighbors.length === 0 ? (
            <p className="kg-muted">
              Nothing links this paper to the others yet.{" "}
              <button type="button" className="kg-text-btn" onClick={onChangeLinks}>
                Change what links papers
              </button>
            </p>
          ) : (
            <>
              <div className="kg-kinds" role="group" aria-label="Show links by">
                {kinds.map(({ relation, count }) => (
                  <button
                    key={relation}
                    type="button"
                    aria-pressed={only === relation}
                    title={`Only papers with: ${edgeRelationLabels[relation].toLowerCase()}`}
                    onClick={() => setOnly(only === relation ? null : relation)}
                  >
                    <RelationIcon relation={relation} />
                    {edgeRelationLabels[relation]} <b>{count}</b>
                  </button>
                ))}
              </div>
              {shown.slice(0, showAll ? undefined : 8).map(({ key, edge }) => {
                const neighbor = nodes.find((entry) => entry.key === key);
                return (
                  <button
                    type="button"
                    key={key}
                    className="kg-neighbor"
                    onClick={() => onSelect(key)}
                  >
                    <span className="kg-neighbor-title">
                      {neighbor?.title || neighbor?.label || key}
                    </span>
                    <span className="kg-neighbor-label">
                      {neighbor?.title ? neighbor.label : ""}
                      <span className="kg-neighbor-why">
                        {edge.relations.map((relation) => (
                          <span key={relation} title={edgeRelationLabels[relation]}>
                            <RelationIcon relation={relation} />
                            <span className="kg-sr-only">
                              {edgeRelationLabels[relation]}
                            </span>
                          </span>
                        ))}
                      </span>
                    </span>
                  </button>
                );
              })}
            </>
          )}
          {shown.length > 8 ? (
            <button
              type="button"
              className="kg-text-btn"
              onClick={() => setShowAll(!showAll)}
            >
              {showAll ? "Show fewer" : `Show all ${shown.length}`}
            </button>
          ) : null}
        </div>
      </div>
    </aside>
  );
}
