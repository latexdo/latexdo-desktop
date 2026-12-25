import { AiIcon } from "./AiIcon";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Calendar,
  Check,
  Circle,
  CircleCheck,
  Compass,
  Copy,
  ExternalLink,
  FileText,
  Globe2,
  Landmark,
  Library,
  Lightbulb,
  Link2,
  type LucideIcon,
  Maximize,
  Minus,
  Plus,
  Quote,
  RefreshCw,
  RotateCcw,
  Search,
  UserRound,
  Waypoints,
  X,
} from "lucide-react";
import type { CitationEntry } from "../latex/latexIndex";
import {
  defaultKnowledgeGraphParams,
  edgeRelationLabels,
  neighborsOf,
  type EdgeRelation,
  type KnowledgeGraph,
  type KnowledgeGraphParams,
} from "../features/graph/knowledgeGraph";
import {
  discoverRelatedPapers,
  formatDiscoveredPaperAuthors,
  type DiscoveredPaper,
  type ScholarlyDiscoveryResult,
} from "../features/graph/scholarlyDiscovery";
import type { AiDiscoveryPlan } from "../features/graph/aiDiscoveryPlanner";

import {
  defaultGraphViewState,
  type GraphViewState,
  type GraphViewFilter,
} from "../features/graph/graphWorkspace";
import "./knowledgeGraph.css";

interface KnowledgeGraphViewProps {
  /** Shows papers of the reference library instead of the project's .bib files. */
  library?: {
    title: string;
    /** Shown in place of the graph when there are no papers. */
    empty: React.ReactNode;
    /** Leaves a collection's graph for the whole library's. */
    onShowAll?: () => void;
  };
  filter?: GraphViewFilter;
  viewState?: GraphViewState;
  onViewStateChange?: (state: GraphViewState) => void;
  onClearFilter?: () => void;
  graph: KnowledgeGraph;
  params: KnowledgeGraphParams;
  onParamsChange: (params: KnowledgeGraphParams) => void;
  entriesByKey: Map<string, CitationEntry>;
  /** Insert the key at the cursor using the active document's citation style. */
  onInsertCitation?: (key: string) => void;
  /** Ask the AI to recommend citations for the current selection/paragraph. */
  onRecommendForSelection?: () => void;
  /** Project BibTeX files that can receive discovered online papers. */
  bibFiles?: string[];
  /** Append a fully materialized BibTeX entry to the selected project file. */
  onAppendBibEntry?: (targetFile: string, bibtex: string) => void | Promise<unknown>;
  /** Open DOI / publisher / PDF URLs with the app's external-link handling. */
  onOpenExternal?: (url: string) => void;
  /** Ask the configured AI to plan better scholarly search queries from the graph. */
  onPlanDiscoveryWithAi?: (
    graph: KnowledgeGraph,
    entries: CitationEntry[],
    signal: AbortSignal,
  ) => Promise<AiDiscoveryPlan | null>;
}

interface NodePosition {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

const relationOrder: EdgeRelation[] = [
  "shared-author",
  "shared-venue",
  "shared-year",
  "title-similarity",
];

const relationIcons: Record<EdgeRelation, LucideIcon> = {
  "shared-author": UserRound,
  "shared-venue": Landmark,
  "shared-year": Calendar,
  "title-similarity": Lightbulb,
};

function RelationIcon({ relation }: { relation: EdgeRelation }) {
  const Icon = relationIcons[relation];
  return <Icon size={13} aria-hidden="true" />;
}

/** What each kind of link counts for: read in words rather than numbers. */
const importanceLevels = [
  { label: "Low", factor: 0.5 },
  { label: "Normal", factor: 1 },
  { label: "High", factor: 2 },
];

/** "Smith, Jane and Doe, John" as people write it: "Jane Smith, John Doe". */
export function readableAuthors(author: string): string {
  return author
    .split(/\s+and\s+/i)
    .map((person) => {
      const plain = person.replace(/[{}]/g, "").trim();
      const [family, ...given] = plain.split(/\s*,\s*/);
      return given.length ? `${given.join(" ")} ${family}` : plain;
    })
    .filter(Boolean)
    .join(", ");
}

/** Papers finding each other, drawn while the search is running. */
function SearchingAnimation({ message }: { message: string }) {
  const stars = [
    [30, 74],
    [74, 30],
    [118, 66],
    [160, 26],
    [204, 70],
    [120, 112],
  ];
  const links = [
    [0, 1],
    [1, 2],
    [2, 3],
    [3, 4],
    [2, 5],
    [5, 0],
    [5, 4],
  ];
  return (
    <div className="kg-searching" role="status">
      <svg viewBox="0 0 234 140" aria-hidden="true">
        {links.map(([from, to], index) => (
          <line
            key={index}
            x1={stars[from][0]}
            y1={stars[from][1]}
            x2={stars[to][0]}
            y2={stars[to][1]}
            pathLength={1}
            style={{ animationDelay: `${index * 0.22}s` }}
          />
        ))}
        {stars.map(([x, y], index) => (
          <circle
            key={index}
            cx={x}
            cy={y}
            r={index === 2 ? 9 : 6}
            style={{ animationDelay: `${index * 0.3}s` }}
          />
        ))}
      </svg>
      <span>{message}</span>
    </div>
  );
}

const width = 1000;
const height = 720;
const maxRenderedNodes = 350;

function seededPosition(index: number, total: number): { x: number; y: number } {
  // Deterministic starting layout on a spiral so runs look identical.
  const angle = index * 2.399963; // golden angle
  const radius = 20 + 14 * Math.sqrt(index);
  return {
    x: width / 2 + radius * Math.cos(angle) * (total > 1 ? 1 : 0),
    y: height / 2 + radius * Math.sin(angle) * (total > 1 ? 1 : 0),
  };
}

/** The view that shows every paper, as large as is still pleasant to read. */
function fitView(positions: ReadonlyMap<string, NodePosition>) {
  const points = [...positions.values()];
  if (!points.length) return { x: 0, y: 0, k: 1 };
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const [left, right] = [Math.min(...xs), Math.max(...xs)];
  const [top, bottom] = [Math.min(...ys), Math.max(...ys)];
  const margin = 90;
  const k = Math.max(
    0.3,
    Math.min(
      2,
      width / (right - left + 2 * margin),
      height / (bottom - top + 2 * margin),
    ),
  );
  return {
    x: width / 2 - ((left + right) / 2) * k,
    y: height / 2 - ((top + bottom) / 2) * k,
    k,
  };
}

/** "Müller" and "muller" find each other. */
const searchable = (text: string) =>
  text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();

export const KnowledgeGraphView: React.FC<KnowledgeGraphViewProps> = ({
  library,
  graph,
  filter,
  viewState,
  onViewStateChange,
  onClearFilter,
  params,
  onParamsChange,
  entriesByKey,
  onInsertCitation,
  onRecommendForSelection,
  bibFiles = [],
  onAppendBibEntry,
  onOpenExternal,
  onPlanDiscoveryWithAi,
}) => {
  const [localViewState, setLocalViewState] = useState(defaultGraphViewState);
  const currentViewState = viewState ?? localViewState;
  const { selectedKey, query, citedOnly, uncitedOnly = false } = currentViewState;
  const updateViewState = useCallback(
    (patch: Partial<GraphViewState>) => {
      const next = { ...currentViewState, ...patch };
      if (onViewStateChange) onViewStateChange(next);
      else setLocalViewState(next);
    },
    [currentViewState, onViewStateChange],
  );
  const setSelectedKey = useCallback(
    (selectedKey: string | null) => updateViewState({ selectedKey }),
    [updateViewState],
  );
  const setQuery = (query: string) => updateViewState({ query });
  const setCitedOnly = (citedOnly: boolean) =>
    updateViewState({ citedOnly, uncitedOnly: false, selectedKey: null });
  /** All papers, then only the cited ones, then only the others. */
  const nextCitedFilter = () =>
    updateViewState({
      citedOnly: !citedOnly && !uncitedOnly,
      uncitedOnly: citedOnly,
      selectedKey: null,
    });
  const [hideUnlinked, setHideUnlinked] = useState(false);
  const [showControls, setShowControls] = useState(false);
  const [onlineDiscovery, setOnlineDiscovery] = useState(false);
  const [discoveryQuery, setDiscoveryQuery] = useState("");
  const [addingId, setAddingId] = useState<string | null>(null);
  const addingRef = useRef(false);
  const [addError, setAddError] = useState("");
  const [onlineResult, setOnlineResult] = useState<ScholarlyDiscoveryResult>({
    papers: [],
    queries: [],
    providerErrors: [],
    aiQueriesUsed: [],
  });
  const [onlineState, setOnlineState] = useState<
    "idle" | "loading" | "ready" | "error"
  >("idle");
  const [onlineError, setOnlineError] = useState("");
  const [targetBibFile, setTargetBibFile] = useState(bibFiles[0] ?? "");
  const [addedOnlineIds, setAddedOnlineIds] = useState<Set<string>>(() => new Set());
  const [aiPlan, setAiPlan] = useState<AiDiscoveryPlan | null>(null);
  const [aiPlanState, setAiPlanState] = useState<
    "idle" | "planning" | "used" | "unavailable"
  >("idle");
  const [, forceTick] = useState(0);

  // Only the strongest-connected nodes are drawn when a library is huge.
  const rendered = useMemo(() => {
    let nodes = graph.nodes;
    if (filter?.keys !== null && filter?.keys !== undefined) {
      const keys = new Set(filter.keys);
      nodes = nodes.filter((node) => keys.has(node.key));
    }
    if (citedOnly) nodes = nodes.filter((node) => node.cited);
    if (uncitedOnly) nodes = nodes.filter((node) => !node.cited);
    if (hideUnlinked) nodes = nodes.filter((node) => node.degree > 0);
    if (nodes.length > maxRenderedNodes) {
      nodes = [...nodes].sort((a, b) => b.degree - a.degree).slice(0, maxRenderedNodes);
    }
    const keySet = new Set(nodes.map((node) => node.key));
    const edges = graph.edges.filter(
      (edge) => keySet.has(edge.source) && keySet.has(edge.target),
    );
    return { nodes, edges, keySet };
  }, [graph, citedOnly, uncitedOnly, hideUnlinked, filter]);

  const positions = useRef(new Map<string, NodePosition>());
  const dragging = useRef<string | null>(null);
  const alpha = useRef(1);
  const view = useRef({ x: 0, y: 0, k: 1 });
  /** Until someone moves or zooms it, the graph fills the space it has. */
  const fitted = useRef(true);
  const panning = useRef<{ x: number; y: number } | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const frame = useRef<number | null>(null);
  const discoveryAbort = useRef<AbortController | null>(null);
  const discoveryRunId = useRef(0);
  const lastDiscoverySource = useRef<typeof refreshOnlineDiscovery | null>(null);

  useEffect(() => {
    if (!bibFiles.length) {
      setTargetBibFile("");
      return;
    }
    if (!targetBibFile || !bibFiles.includes(targetBibFile)) {
      setTargetBibFile(bibFiles[0]);
    }
  }, [bibFiles, targetBibFile]);

  // (Re)seed positions whenever the rendered node set changes.
  useEffect(() => {
    const next = new Map<string, NodePosition>();
    rendered.nodes.forEach((node, index) => {
      const existing = positions.current.get(node.key);
      const seed = seededPosition(index, rendered.nodes.length);
      next.set(node.key, existing ?? { x: seed.x, y: seed.y, vx: 0, vy: 0 });
    });
    positions.current = next;
    alpha.current = 1;
  }, [rendered.nodes]);

  // Force simulation loop.
  useEffect(() => {
    if (onlineDiscovery) return;
    const edges = rendered.edges;
    const nodes = rendered.nodes;
    const pos = positions.current;

    const tick = () => {
      if (alpha.current > 0.01) {
        const repulsion = 5200;
        const centerPull = 0.012;
        // Repulsion (O(n^2), bounded by maxRenderedNodes).
        for (let i = 0; i < nodes.length; i += 1) {
          const a = pos.get(nodes[i].key);
          if (!a) continue;
          for (let j = i + 1; j < nodes.length; j += 1) {
            const b = pos.get(nodes[j].key);
            if (!b) continue;
            let dx = a.x - b.x;
            let dy = a.y - b.y;
            let distSq = dx * dx + dy * dy;
            if (distSq < 0.01) {
              dx = (Math.random() - 0.5) * 0.5;
              dy = (Math.random() - 0.5) * 0.5;
              distSq = dx * dx + dy * dy + 0.01;
            }
            const force = (repulsion / distSq) * alpha.current;
            const dist = Math.sqrt(distSq);
            const fx = (dx / dist) * force;
            const fy = (dy / dist) * force;
            a.vx += fx;
            a.vy += fy;
            b.vx -= fx;
            b.vy -= fy;
          }
        }
        // Springs along edges (stronger edges = shorter target length).
        for (const edge of edges) {
          const a = pos.get(edge.source);
          const b = pos.get(edge.target);
          if (!a || !b) continue;
          const target = Math.max(60, 200 - edge.weight * 14);
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist = Math.sqrt(dx * dx + dy * dy) || 0.01;
          const force = (dist - target) * 0.02 * alpha.current;
          const fx = (dx / dist) * force;
          const fy = (dy / dist) * force;
          a.vx += fx;
          a.vy += fy;
          b.vx -= fx;
          b.vy -= fy;
        }
        // Centering + integrate.
        for (const node of nodes) {
          const p = pos.get(node.key);
          if (!p) continue;
          if (dragging.current === node.key) {
            p.vx = 0;
            p.vy = 0;
            continue;
          }
          p.vx += (width / 2 - p.x) * centerPull * alpha.current;
          p.vy += (height / 2 - p.y) * centerPull * alpha.current;
          p.vx *= 0.82;
          p.vy *= 0.82;
          p.x += Math.max(-30, Math.min(30, p.vx));
          p.y += Math.max(-30, Math.min(30, p.vy));
        }
        alpha.current *= 0.975;
        if (fitted.current && !dragging.current) view.current = fitView(pos);
        forceTick((value) => (value + 1) % 1_000_000);
      }
      frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
    return () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    };
  }, [rendered, onlineDiscovery]);

  const reheat = useCallback(() => {
    alpha.current = Math.max(alpha.current, 0.6);
  }, []);

  const refreshOnlineDiscovery = useCallback(async () => {
    discoveryAbort.current?.abort();
    const controller = new AbortController();
    discoveryAbort.current = controller;
    const runId = discoveryRunId.current + 1;
    discoveryRunId.current = runId;
    setOnlineState("loading");
    setOnlineError("");

    try {
      const entries = [...entriesByKey.values()];
      setAiPlanState(onPlanDiscoveryWithAi ? "planning" : "unavailable");
      const planned = onPlanDiscoveryWithAi
        ? await onPlanDiscoveryWithAi(graph, entries, controller.signal)
        : null;
      if (discoveryRunId.current !== runId || controller.signal.aborted) return;
      setAiPlan(planned);
      setAiPlanState(planned ? "used" : "unavailable");

      const result = await discoverRelatedPapers(graph, entries, {
        signal: controller.signal,
        aiQueries: planned?.queries,
      });
      if (discoveryRunId.current !== runId || controller.signal.aborted) return;
      setOnlineResult(result);
      setOnlineState(
        result.providerErrors.length && !result.papers.length ? "error" : "ready",
      );
      setOnlineError(
        result.providerErrors.length && !result.papers.length
          ? result.providerErrors.join("; ")
          : "",
      );
    } catch (error) {
      if (controller.signal.aborted) return;
      if (discoveryRunId.current !== runId) return;
      setOnlineState("error");
      setOnlineError(
        error instanceof Error ? error.message : "Could not search scholarly sources.",
      );
      setOnlineResult({
        papers: [],
        queries: [],
        providerErrors: [],
        aiQueriesUsed: [],
      });
      setAiPlan(null);
      setAiPlanState(onPlanDiscoveryWithAi ? "unavailable" : "idle");
    }
  }, [entriesByKey, graph, onPlanDiscoveryWithAi]);

  useEffect(() => {
    if (!onlineDiscovery || lastDiscoverySource.current === refreshOnlineDiscovery)
      return;
    lastDiscoverySource.current = refreshOnlineDiscovery;
    void refreshOnlineDiscovery();
  }, [onlineDiscovery, refreshOnlineDiscovery]);

  useEffect(() => () => discoveryAbort.current?.abort(), []);

  const toViewport = useCallback((clientX: number, clientY: number) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect?.width || !rect.height) return { x: width / 2, y: height / 2 };
    const scale = Math.min(rect.width / width, rect.height / height);
    return {
      x: (clientX - rect.left - (rect.width - width * scale) / 2) / scale,
      y: (clientY - rect.top - (rect.height - height * scale) / 2) / scale,
    };
  }, []);
  const toScene = useCallback(
    (clientX: number, clientY: number) => {
      const point = toViewport(clientX, clientY);
      return {
        x: (point.x - view.current.x) / view.current.k,
        y: (point.y - view.current.y) / view.current.k,
      };
    },
    [toViewport],
  );
  const zoomBy = useCallback(
    (factor: number, anchor = { x: width / 2, y: height / 2 }) => {
      const previous = view.current;
      fitted.current = false;
      const k = Math.max(0.3, Math.min(3, previous.k * factor));
      view.current = {
        x: anchor.x - ((anchor.x - previous.x) * k) / previous.k,
        y: anchor.y - ((anchor.y - previous.y) * k) / previous.k,
        k,
      };
      forceTick((value) => value + 1);
    },
    [],
  );
  const resetView = () => {
    fitted.current = true;
    view.current = fitView(positions.current);
    forceTick((value) => value + 1);
  };

  const onNodePointerDown = useCallback(
    (event: React.PointerEvent, key: string) => {
      event.stopPropagation();
      (event.target as Element).setPointerCapture?.(event.pointerId);
      dragging.current = key;
      setSelectedKey(key);
      setShowControls(false);
      reheat();
    },
    [reheat, setSelectedKey],
  );

  const onPointerMove = useCallback(
    (event: React.PointerEvent) => {
      if (dragging.current) {
        const scene = toScene(event.clientX, event.clientY);
        const p = positions.current.get(dragging.current);
        if (p) {
          p.x = scene.x;
          p.y = scene.y;
          p.vx = 0;
          p.vy = 0;
        }
        reheat();
      } else if (panning.current) {
        const point = toViewport(event.clientX, event.clientY);
        fitted.current = false;
        view.current.x += point.x - panning.current.x;
        view.current.y += point.y - panning.current.y;
        panning.current = point;
        forceTick((value) => (value + 1) % 1_000_000);
      }
    },
    [reheat, toScene, toViewport],
  );

  const endDrag = useCallback(() => {
    dragging.current = null;
    panning.current = null;
  }, []);

  const onBackgroundPointerDown = useCallback(
    (event: React.PointerEvent) => {
      if (event.button !== 0) return;
      event.currentTarget.setPointerCapture?.(event.pointerId);
      panning.current = toViewport(event.clientX, event.clientY);
    },
    [toViewport],
  );

  const onWheel = useCallback(
    (event: React.WheelEvent) => {
      zoomBy(
        Math.exp(-event.deltaY * 0.0015),
        toViewport(event.clientX, event.clientY),
      );
    },
    [zoomBy, toViewport],
  );

  const highlight = searchable(query.trim());
  const matches = useCallback(
    (key: string): boolean => {
      if (!highlight) return false;
      const node = rendered.nodes.find((n) => n.key === key);
      if (!node) return false;
      return (
        searchable(node.key).includes(highlight) ||
        searchable(node.title ?? "").includes(highlight) ||
        searchable(entriesByKey.get(key)?.author ?? "").includes(highlight) ||
        node.authors.some((a) => a.includes(highlight))
      );
    },
    [entriesByKey, highlight, rendered.nodes],
  );

  const selectedNeighbors = selectedKey ? neighborsOf(graph, selectedKey) : [];
  const selectedNode =
    selectedKey && rendered.keySet.has(selectedKey)
      ? graph.nodes.find((n) => n.key === selectedKey)
      : null;
  const selectedEntry = selectedKey ? entriesByKey.get(selectedKey) : undefined;

  // With room for them, every paper has its name.
  const showEveryLabel = rendered.nodes.length <= 40;
  const maxDegree = Math.max(1, ...rendered.nodes.map((n) => n.degree));

  const setRelation = (relation: EdgeRelation, value: boolean) => {
    onParamsChange({
      ...params,
      relations: { ...params.relations, [relation]: value },
    });
  };

  const [showAllNeighbors, setShowAllNeighbors] = useState(false);
  const selectedDoi = selectedEntry?.doi?.replace(/^https?:\/\/(dx\.)?doi\.org\//i, "");
  const selectedLink = selectedDoi
    ? `https://doi.org/${selectedDoi}`
    : /^https?:\/\//i.test(selectedEntry?.url ?? "")
      ? selectedEntry!.url!
      : "";

  const openLink = (url: string) => {
    if (onOpenExternal) onOpenExternal(url);
    else window.open(url, "_blank", "noopener,noreferrer");
  };
  const openPaper = (paper: DiscoveredPaper) => {
    const url = paper.url ?? paper.pdfUrl;
    if (url) openLink(url);
  };

  const addOnlineBibEntry = async (paper: DiscoveredPaper) => {
    if (!onAppendBibEntry || !targetBibFile || addingRef.current) return;
    addingRef.current = true;
    setAddingId(paper.id);
    setAddError("");
    try {
      await onAppendBibEntry(targetBibFile, paper.bibtex);
      setAddedOnlineIds((current) => new Set(current).add(paper.id));
    } catch (error) {
      setAddError(
        error instanceof Error ? error.message : "Could not add this paper. Try again.",
      );
    } finally {
      addingRef.current = false;
      setAddingId(null);
    }
  };

  const onlineSummary =
    aiPlanState === "planning"
      ? "AI is planning scholarly search queries..."
      : onlineState === "loading"
        ? "Searching scholarly sources..."
        : onlineState === "error"
          ? onlineError || "Scholarly search failed."
          : onlineResult.papers.length
            ? `${onlineResult.papers.length} related papers found`
            : onlineDiscovery
              ? "No new related papers found"
              : "Online discovery off";

  return (
    <div className="kg-view">
      <header className="kg-header">
        <h2 title={library?.title}>{library?.title ?? "Research library"}</h2>
        {!onlineDiscovery ? (
          <div className="kg-toolbar">
            <div className="kg-search">
              <Search size={13} />
              <input
                type="text"
                value={query}
                aria-label="Find paper or author"
                placeholder="Find paper, author…"
                onChange={(event) => setQuery(event.target.value)}
              />
              {query ? (
                <button
                  type="button"
                  className="kg-icon"
                  aria-label="Clear graph search"
                  onClick={() => setQuery("")}
                >
                  <X size={13} />
                </button>
              ) : null}
            </div>
            {library ? null : (
              <button
                type="button"
                className={`kg-pill kg-cited-filter ${citedOnly || uncitedOnly ? "on" : ""}`}
                aria-label={`Papers shown: ${
                  citedOnly ? "cited" : uncitedOnly ? "not cited" : "all"
                }`}
                title={
                  citedOnly
                    ? "Only papers your text cites. Click for the ones it does not cite yet."
                    : uncitedOnly
                      ? "Only papers your text does not cite yet. Click for all papers."
                      : "All papers. Click for only the ones your text cites."
                }
                onClick={nextCitedFilter}
              >
                {citedOnly ? (
                  <CircleCheck size={14} aria-hidden="true" />
                ) : uncitedOnly ? (
                  <Circle size={14} aria-hidden="true" />
                ) : (
                  <FileText size={14} aria-hidden="true" />
                )}
                {citedOnly ? "Cited" : uncitedOnly ? "Not cited" : "All papers"}
              </button>
            )}
            {library?.onShowAll ? (
              <button
                type="button"
                className="kg-icon-btn"
                onClick={library.onShowAll}
                title="Show the whole library"
                aria-label="Show whole library"
              >
                <Library size={15} />
              </button>
            ) : null}
            <button
              type="button"
              className={`kg-icon-btn ${showControls ? "active" : ""}`}
              onClick={() => {
                setShowControls((value) => !value);
                setSelectedKey(null);
              }}
              title="Connections: choose what links two papers"
              aria-label="Graph parameters"
              aria-expanded={showControls}
              aria-controls="knowledge-graph-parameters"
            >
              <Link2 size={15} />
            </button>
            {onRecommendForSelection ? (
              <button
                type="button"
                className="kg-icon-btn"
                onClick={onRecommendForSelection}
                title="Recommend citations for the selected text"
                aria-label="Recommend citations"
              >
                <AiIcon size={14} />
              </button>
            ) : null}
          </div>
        ) : null}
        <div className="kg-view-switch" role="group" aria-label="Library view">
          <button
            type="button"
            aria-pressed={!onlineDiscovery}
            aria-label="Graph"
            title="Graph: how these papers are connected"
            onClick={() => setOnlineDiscovery(false)}
          >
            <Waypoints size={15} />
          </button>
          <button
            type="button"
            aria-pressed={onlineDiscovery}
            aria-label="Discover"
            title="Discover: find related papers online"
            onClick={() => setOnlineDiscovery(true)}
          >
            <Compass size={15} />
          </button>
        </div>
      </header>

      {!onlineDiscovery && filter?.keys !== null && filter?.keys !== undefined ? (
        <div className="kg-filter-banner" role="status">
          <span>
            {filter.label} · {rendered.nodes.length} of {graph.nodes.length} entries
          </span>
          <button
            type="button"
            className="kg-btn"
            onClick={() => {
              setCitedOnly(false);
              onClearFilter?.();
            }}
          >
            Show all entries
          </button>
        </div>
      ) : null}
      {onlineDiscovery ? (
        <div className="kg-online-panel">
          <div className="kg-online-head">
            <div>
              <strong>
                <Globe2 size={14} /> Online paper discovery
                <details className="kg-help">
                  <summary
                    aria-label="About this search"
                    title="How does this search work?"
                  >
                    ?
                  </summary>
                  <div>
                    <strong>How this search works</strong>
                    <ol>
                      <li>
                        It reads the titles and authors in your{" "}
                        {library ? "library" : "bibliography"}.
                      </li>
                      <li>
                        {aiPlanState === "used" && aiPlan
                          ? "AI-assisted: your assistant chose what to look for."
                          : "It turns them into a few search terms."}
                      </li>
                      <li>
                        It asks OpenAlex and Crossref, two free catalogues of research,
                        and leaves out what you already have.
                      </li>
                    </ol>
                    {onlineResult.queries.length ? (
                      <>
                        <strong>Searched for</strong>
                        <ul>
                          {onlineResult.queries.map((term) => (
                            <li key={term}>{term}</li>
                          ))}
                        </ul>
                      </>
                    ) : null}
                  </div>
                </details>
              </strong>
              <span>{onlineSummary}</span>
            </div>
            <div className="kg-online-actions">
              {bibFiles.length ? (
                <label className="kg-save-target">
                  Save to{" "}
                  <select
                    value={targetBibFile}
                    onChange={(event) => setTargetBibFile(event.target.value)}
                    aria-label={library ? "Target library" : "Target BibTeX file"}
                  >
                    {bibFiles.map((file) => (
                      <option key={file} value={file}>
                        {file}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              <button
                type="button"
                className="kg-btn"
                onClick={() => void refreshOnlineDiscovery()}
                disabled={onlineState === "loading"}
              >
                <RefreshCw
                  size={13}
                  className={onlineState === "loading" ? "spin" : undefined}
                />
                {onlineState === "loading" ? "Searching…" : "Refresh"}
              </button>
            </div>
          </div>

          <div className="kg-discovery-tools">
            <div className="kg-search">
              <Search size={14} />
              <input
                aria-label="Filter discovered papers"
                placeholder="Filter results by title or author…"
                value={discoveryQuery}
                onChange={(event) => setDiscoveryQuery(event.target.value)}
              />
            </div>
          </div>
          {!bibFiles.length ? (
            <p className="kg-online-warning">
              Add a .bib file to your project to save discovered papers.
            </p>
          ) : null}
          {addError ? (
            <p className="kg-online-warning" role="alert">
              {addError}
            </p>
          ) : null}

          <div className="kg-online-results" aria-busy={onlineState === "loading"}>
            {onlineResult.papers.length > 0 &&
            !onlineResult.papers.some((paper) =>
              `${paper.title} ${formatDiscoveredPaperAuthors(paper)}`
                .toLowerCase()
                .includes(discoveryQuery.trim().toLowerCase()),
            ) ? (
              <div className="kg-online-empty">
                No papers match this search.{" "}
                <button
                  type="button"
                  className="kg-btn"
                  onClick={() => setDiscoveryQuery("")}
                >
                  Clear search
                </button>
              </div>
            ) : null}
            {onlineState === "loading" && onlineResult.papers.length === 0 ? (
              <SearchingAnimation message="Searching OpenAlex and Crossref…" />
            ) : onlineResult.papers.length ? (
              onlineResult.papers
                .filter((paper) =>
                  `${paper.title} ${formatDiscoveredPaperAuthors(paper)}`
                    .toLowerCase()
                    .includes(discoveryQuery.trim().toLowerCase()),
                )
                .map((paper) => {
                  const added = addedOnlineIds.has(paper.id);
                  return (
                    <article key={paper.id} className="kg-online-card">
                      <div className="kg-online-card-main">
                        <div className="kg-online-card-meta">
                          <span>{paper.source}</span>
                          <span>{Math.round(paper.score * 100)}% match</span>
                          {paper.year ? <span>{paper.year}</span> : null}
                        </div>
                        <h3>{paper.title}</h3>
                        <p>
                          {formatDiscoveredPaperAuthors(paper)}
                          {paper.venue ? ` · ${paper.venue}` : ""}
                        </p>
                        {paper.reasons.length ? (
                          <details className="kg-paper-reasons">
                            <summary>Why this paper?</summary>
                            <p>{paper.reasons.join(" · ")}</p>
                          </details>
                        ) : null}
                      </div>
                      <div className="kg-online-card-actions">
                        <button
                          type="button"
                          onClick={() => openPaper(paper)}
                          disabled={!paper.url && !paper.pdfUrl}
                          aria-label={`Open ${paper.title}`}
                          title="Open this paper in your browser"
                        >
                          <Globe2 size={13} aria-hidden="true" /> Open
                        </button>
                        <button
                          type="button"
                          onClick={() => void addOnlineBibEntry(paper)}
                          disabled={
                            added ||
                            addingId !== null ||
                            !onAppendBibEntry ||
                            !targetBibFile ||
                            !bibFiles.length
                          }
                          aria-label={`Add BibTeX for ${paper.title}`}
                          title={
                            added
                              ? `Saved in ${targetBibFile}`
                              : !targetBibFile
                                ? "Add a .bib file to your project first"
                                : library
                                  ? `Save this paper in “${targetBibFile}”`
                                  : `Write this paper’s reference in ${targetBibFile}, ready to cite`
                          }
                        >
                          {added ? (
                            <Check size={13} aria-hidden="true" />
                          ) : library ? (
                            <Library size={13} aria-hidden="true" />
                          ) : (
                            <Plus size={13} aria-hidden="true" />
                          )}
                          {added
                            ? "Added"
                            : addingId === paper.id
                              ? "Adding…"
                              : library
                                ? "Add to library"
                                : "Add to bibliography"}
                        </button>
                      </div>
                    </article>
                  );
                })
            ) : (
              <div className="kg-online-empty">
                {onlineState === "error"
                  ? onlineSummary
                  : "No related papers found. Add more bibliography entries or try refreshing."}
              </div>
            )}
          </div>
        </div>
      ) : null}

      {!onlineDiscovery ? (
        <div className="kg-canvas-wrap">
          <div className="kg-stage">
            {rendered.nodes.length === 0 ? (
              <div className="kg-empty">
                {graph.nodes.length ? (
                  <>
                    <strong>No papers match these filters</strong>
                    <span>Show all papers again to see the whole graph.</span>
                    <button
                      type="button"
                      className="kg-btn"
                      onClick={() => {
                        setCitedOnly(false);
                        setHideUnlinked(false);
                        onClearFilter?.();
                      }}
                    >
                      Reset filters
                    </button>
                  </>
                ) : library ? (
                  library.empty
                ) : (
                  <>
                    No bibliography entries yet. Add a <code>.bib</code> file (or
                    citations) to build the knowledge graph.
                  </>
                )}
              </div>
            ) : (
              <svg
                ref={svgRef}
                className="kg-canvas"
                viewBox={`0 0 ${width} ${height}`}
                onPointerDown={onBackgroundPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
                onPointerLeave={endDrag}
                onWheel={onWheel}
              >
                <g
                  transform={`translate(${view.current.x} ${view.current.y}) scale(${view.current.k})`}
                >
                  {rendered.edges.map((edge) => {
                    const a = positions.current.get(edge.source);
                    const b = positions.current.get(edge.target);
                    if (!a || !b) return null;
                    const active =
                      selectedKey === edge.source || selectedKey === edge.target;
                    return (
                      <line
                        key={`${edge.source}--${edge.target}`}
                        x1={a.x}
                        y1={a.y}
                        x2={b.x}
                        y2={b.y}
                        className={`kg-edge ${active ? "active" : ""}`}
                        strokeWidth={Math.min(4, 0.6 + edge.weight * 0.25)}
                      />
                    );
                  })}
                  {rendered.nodes.map((node) => {
                    const p = positions.current.get(node.key);
                    if (!p) return null;
                    const radius = 8 + (node.degree / maxDegree) * 12;
                    const isSelected = selectedKey === node.key;
                    const isMatch = matches(node.key);
                    const dim = highlight && !isMatch;
                    return (
                      <g
                        key={node.key}
                        transform={`translate(${p.x} ${p.y})`}
                        className={`kg-node ${node.cited || library ? "cited" : "uncited"} ${
                          isSelected ? "selected" : ""
                        } ${dim ? "dim" : ""} ${isMatch ? "match" : ""}`}
                        role="button"
                        tabIndex={0}
                        aria-label={node.title || node.label}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            setSelectedKey(node.key);
                            setShowControls(false);
                          }
                        }}
                        onPointerDown={(event) => onNodePointerDown(event, node.key)}
                      >
                        <circle r={radius} />
                        {showEveryLabel || radius > 11 || isSelected || isMatch ? (
                          <text y={-radius - 4} className="kg-label">
                            {node.label}
                          </text>
                        ) : null}
                      </g>
                    );
                  })}
                </g>
              </svg>
            )}

            {rendered.nodes.length > 0 ? (
              <div className="kg-zoom" aria-label="Graph navigation">
                <button
                  type="button"
                  className="kg-icon-btn"
                  aria-label="Zoom out"
                  onClick={() => zoomBy(0.8)}
                >
                  <Minus size={14} />
                </button>
                <button type="button" className="kg-btn" onClick={resetView}>
                  <Maximize size={13} /> Reset view
                </button>
                <button
                  type="button"
                  className="kg-icon-btn"
                  aria-label="Zoom in"
                  onClick={() => zoomBy(1.25)}
                >
                  <Plus size={14} />
                </button>
              </div>
            ) : null}
          </div>
          {showControls ? (
            <div
              className="kg-controls"
              id="knowledge-graph-parameters"
              role="region"
              aria-label="Graph parameters"
            >
              <div className="kg-inspector-head">
                <strong>Connections</strong>
                <button
                  type="button"
                  className="kg-icon"
                  aria-label="Close connection settings"
                  onClick={() => setShowControls(false)}
                >
                  <X size={14} />
                </button>
              </div>
              <span className="kg-controls-title">What links two papers</span>
              <div className="kg-relations">
                {relationOrder.map((relation) => {
                  const factor =
                    params.weights[relation] /
                    defaultKnowledgeGraphParams.weights[relation];
                  const level = importanceLevels.reduce((best, entry) =>
                    Math.abs(entry.factor - factor) < Math.abs(best.factor - factor)
                      ? entry
                      : best,
                  );
                  return (
                    <div key={relation} className="kg-relation">
                      <label>
                        <input
                          type="checkbox"
                          aria-label={edgeRelationLabels[relation]}
                          checked={params.relations[relation]}
                          onChange={(event) =>
                            setRelation(relation, event.target.checked)
                          }
                        />
                        <RelationIcon relation={relation} />
                        {edgeRelationLabels[relation]}
                      </label>
                      <select
                        aria-label={`Importance of ${edgeRelationLabels[relation].toLowerCase()}`}
                        title="How strongly this pulls two papers together"
                        disabled={!params.relations[relation]}
                        value={level.label}
                        onChange={(event) => {
                          const chosen = importanceLevels.find(
                            (entry) => entry.label === event.target.value,
                          )!;
                          onParamsChange({
                            ...params,
                            weights: {
                              ...params.weights,
                              [relation]:
                                defaultKnowledgeGraphParams.weights[relation] *
                                chosen.factor,
                            },
                          });
                        }}
                      >
                        {importanceLevels.map((entry) => (
                          <option key={entry.label}>{entry.label}</option>
                        ))}
                      </select>
                    </div>
                  );
                })}
              </div>
              {(
                [
                  {
                    name: "Topic match",
                    label: "Topic similarity threshold",
                    field: "titleSimilarityThreshold",
                    min: 0.05,
                    max: 0.6,
                    step: 0.01,
                    ends: ["Loose", "Strict"],
                    text: `${Math.round(params.titleSimilarityThreshold * 100)}%`,
                  },
                  {
                    name: "Weakest link shown",
                    label: "Weakest link shown",
                    field: "minEdgeWeight",
                    min: 0,
                    max: 8,
                    step: 0.5,
                    ends: ["All links", "Only strong ones"],
                    text: String(params.minEdgeWeight),
                  },
                  {
                    name: "Links per paper",
                    label: "Max links per paper",
                    field: "maxEdgesPerNode",
                    min: 2,
                    max: 20,
                    step: 1,
                    ends: ["Simple", "Detailed"],
                    text: String(params.maxEdgesPerNode),
                  },
                ] as const
              ).map((slider) => (
                <label className="kg-slider" key={slider.field}>
                  <span>
                    {slider.name}
                    <output>{slider.text}</output>
                  </span>
                  <input
                    type="range"
                    aria-label={slider.label}
                    min={slider.min}
                    max={slider.max}
                    step={slider.step}
                    value={params[slider.field]}
                    onChange={(event) =>
                      onParamsChange({
                        ...params,
                        [slider.field]: Number(event.target.value),
                      })
                    }
                  />
                  <small>
                    <span>{slider.ends[0]}</span>
                    <span>{slider.ends[1]}</span>
                  </small>
                </label>
              ))}
              <label className="kg-relation">
                <span>Hide papers without links</span>
                <input
                  type="checkbox"
                  checked={hideUnlinked}
                  onChange={(event) => setHideUnlinked(event.target.checked)}
                />
              </label>
              <button
                type="button"
                className="kg-btn kg-reset"
                onClick={() => {
                  setHideUnlinked(false);
                  onParamsChange(defaultKnowledgeGraphParams);
                }}
              >
                <RotateCcw size={13} /> Back to the usual settings
              </button>
            </div>
          ) : null}

          {selectedNode && !showControls ? (
            <aside className="kg-inspector" aria-label="Paper details">
              <div className="kg-inspector-head">
                <span className="kg-paper-kind">
                  {library ? (
                    <FileText size={13} aria-hidden="true" />
                  ) : selectedNode.cited ? (
                    <CircleCheck size={13} aria-hidden="true" />
                  ) : (
                    <Circle size={13} aria-hidden="true" />
                  )}
                  {library
                    ? "Paper"
                    : selectedNode.cited
                      ? "Cited in your text"
                      : "Not cited yet"}
                </span>
                <button
                  type="button"
                  className="kg-icon"
                  onClick={() => setSelectedKey(null)}
                  aria-label="Close"
                >
                  <X size={14} />
                </button>
              </div>
              <div className="kg-inspector-body">
                <h3 className="kg-title">{selectedNode.title || selectedNode.label}</h3>
                {selectedEntry?.author ? (
                  <p className="kg-paper-authors">
                    {readableAuthors(selectedEntry.author)}
                  </p>
                ) : null}
                {selectedNode.year || selectedNode.venue ? (
                  <p className="kg-paper-where">
                    {selectedNode.venue ? <span>{selectedNode.venue}</span> : null}
                    {selectedNode.year ? <span>{selectedNode.year}</span> : null}
                  </p>
                ) : null}
                <div className="kg-paper-actions">
                  <button
                    type="button"
                    className="kg-cite-btn"
                    onClick={() => onInsertCitation?.(selectedNode.key)}
                    disabled={!onInsertCitation}
                    title={
                      onInsertCitation
                        ? "Writes the citation where your cursor is"
                        : "Open a LaTeX document to insert a citation"
                    }
                  >
                    <Quote size={13} /> Insert citation
                  </button>
                  {selectedLink ? (
                    <button
                      type="button"
                      className="kg-icon-btn"
                      aria-label="Open this paper"
                      title="Open this paper in your browser"
                      onClick={() => openLink(selectedLink)}
                    >
                      <ExternalLink size={14} />
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="kg-icon-btn"
                    aria-label="Copy citation key"
                    title={`Copy the citation key: ${selectedNode.key}`}
                    onClick={() =>
                      void navigator.clipboard?.writeText(selectedNode.key)
                    }
                  >
                    <Copy size={14} />
                  </button>
                </div>
                {selectedEntry?.abstract ? (
                  <details className="kg-paper-abstract">
                    <summary>Abstract</summary>
                    <p>{selectedEntry.abstract}</p>
                  </details>
                ) : null}

                <div className="kg-neighbors">
                  <span className="kg-neighbors-head">
                    {selectedNeighbors.length
                      ? `Connected to ${selectedNeighbors.length} ${selectedNeighbors.length === 1 ? "paper" : "papers"}`
                      : "Connections"}
                  </span>
                  {selectedNeighbors.length === 0 ? (
                    <p className="kg-muted">
                      Nothing links this paper to the others yet.{" "}
                      <button
                        type="button"
                        className="kg-text-btn"
                        onClick={() => {
                          setSelectedKey(null);
                          setShowControls(true);
                        }}
                      >
                        Change what links papers
                      </button>
                    </p>
                  ) : (
                    selectedNeighbors
                      .slice(0, showAllNeighbors ? undefined : 8)
                      .map(({ key, edge }) => {
                        const neighbor = graph.nodes.find((n) => n.key === key);
                        return (
                          <button
                            type="button"
                            key={key}
                            className="kg-neighbor"
                            onClick={() => setSelectedKey(key)}
                          >
                            <span className="kg-neighbor-label">
                              {neighbor?.label ?? key}
                            </span>
                            {neighbor?.title ? (
                              <span className="kg-neighbor-title">
                                {neighbor.title}
                              </span>
                            ) : null}
                            <span className="kg-neighbor-why">
                              {edge.relations.map((relation) => (
                                <span key={relation}>
                                  <RelationIcon relation={relation} />
                                  {edgeRelationLabels[relation]}
                                </span>
                              ))}
                            </span>
                          </button>
                        );
                      })
                  )}
                  {selectedNeighbors.length > 8 ? (
                    <button
                      type="button"
                      className="kg-text-btn"
                      onClick={() => setShowAllNeighbors(!showAllNeighbors)}
                    >
                      {showAllNeighbors
                        ? "Show fewer"
                        : `Show all ${selectedNeighbors.length}`}
                    </button>
                  ) : null}
                </div>
              </div>
            </aside>
          ) : null}
        </div>
      ) : null}
      {!onlineDiscovery ? (
        <footer className="kg-footer">
          <span>
            {rendered.nodes.length} of {graph.stats.nodeCount} papers ·{" "}
            {graph.stats.edgeCount} links
            {library ? "" : ` · ${graph.stats.citedCount} cited`}
          </span>
          <span>Drag to move · Scroll to zoom</span>
        </footer>
      ) : null}
    </div>
  );
};
