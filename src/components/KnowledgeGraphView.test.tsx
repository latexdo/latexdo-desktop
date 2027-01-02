import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CitationEntry } from "../latex/latexIndex";
import {
  buildKnowledgeGraph,
  defaultKnowledgeGraphParams,
  type KnowledgeGraph,
} from "../features/graph/knowledgeGraph";
import { KnowledgeGraphView } from "./KnowledgeGraphView";

const entries: CitationEntry[] = [
  {
    key: "smith2020",
    type: "article",
    title: "Graph neural networks for citation recommendation",
    author: "Smith, Jane and Doe, John",
    year: "2020",
    journal: "Journal of Machine Learning Research",
    sourceFile: "refs.bib",
  },
  {
    key: "smith2021",
    type: "article",
    title: "Citation recommendation with graph neural networks",
    author: "Smith, Jane",
    year: "2021",
    journal: "Journal of Machine Learning Research",
    sourceFile: "refs.bib",
  },
  {
    key: "lee2020",
    type: "inproceedings",
    title: "Bayesian optimization for compiler flags",
    author: "Lee, Kai",
    year: "2020",
    booktitle: "Systems Conference",
    sourceFile: "refs.bib",
  },
];

function emptyGraph(): KnowledgeGraph {
  return {
    nodes: [],
    edges: [],
    params: defaultKnowledgeGraphParams,
    stats: {
      nodeCount: 0,
      edgeCount: 0,
      citedCount: 0,
      componentCount: 0,
    },
  };
}

function graphFixture(): KnowledgeGraph {
  return buildKnowledgeGraph(entries, ["smith2020"], defaultKnowledgeGraphParams);
}

function entriesByKey() {
  return new Map(entries.map((entry) => [entry.key, entry]));
}

function renderGraph(
  overrides: Partial<React.ComponentProps<typeof KnowledgeGraphView>> = {},
) {
  const props: React.ComponentProps<typeof KnowledgeGraphView> = {
    graph: graphFixture(),
    params: defaultKnowledgeGraphParams,
    entriesByKey: entriesByKey(),
    onParamsChange: vi.fn(),
    onInsertCitation: vi.fn(),
    ...overrides,
  };

  return {
    ...render(<KnowledgeGraphView {...props} />),
    props,
  };
}

let frameQueue: FrameRequestCallback[];
let nextFrameId: number;

function flushAnimationFrame() {
  const callback = frameQueue.shift();
  if (!callback) return;
  act(() => {
    callback(performance.now());
  });
}

function stubSvgBounds(svg: SVGSVGElement) {
  Object.defineProperty(svg, "getBoundingClientRect", {
    configurable: true,
    value: () => ({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 500,
      bottom: 360,
      width: 500,
      height: 360,
      toJSON: () => ({}),
    }),
  });
}

function requestHostname(input: RequestInfo | URL): string {
  try {
    const url =
      input instanceof URL
        ? input
        : typeof Request !== "undefined" && input instanceof Request
          ? new URL(input.url)
          : new URL(String(input));
    return url.hostname;
  } catch {
    return "";
  }
}

describe("KnowledgeGraphView", () => {
  beforeEach(() => {
    frameQueue = [];
    nextFrameId = 1;
    Object.defineProperty(window, "requestAnimationFrame", {
      configurable: true,
      writable: true,
      value: vi.fn((callback: FrameRequestCallback) => {
        frameQueue.push(callback);
        nextFrameId += 1;
        return nextFrameId;
      }),
    });
    Object.defineProperty(window, "cancelAnimationFrame", {
      configurable: true,
      writable: true,
      value: vi.fn(),
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("reports discovery planning failures and clears them when discovery is disabled", async () => {
    const planner = vi.fn().mockRejectedValue(new Error("Planning unavailable"));
    renderGraph({ onPlanDiscoveryWithAi: planner });
    fireEvent.click(screen.getByRole("button", { name: "Discover" }));
    expect((await screen.findAllByText("Planning unavailable"))[0]).toBeVisible();
    expect(planner).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Graph" }));
    expect(screen.queryByText("Planning unavailable")).toBeNull();
  });

  it("shows graph stats, search highlighting, cited filtering, and AI recommendations", () => {
    const onRecommendForSelection = vi.fn();
    const { container } = renderGraph({ onRecommendForSelection });

    flushAnimationFrame();

    expect(screen.getByText(/3 papers/)).toBeVisible();
    expect(screen.getByText(/1 links/)).toBeVisible();
    expect(screen.getByText(/1 cited/)).toBeVisible();
    expect(container.querySelectorAll(".kg-node")).toHaveLength(3);

    fireEvent.click(screen.getByRole("button", { name: /recommend citations/i }));
    expect(onRecommendForSelection).toHaveBeenCalledTimes(1);

    fireEvent.change(screen.getByLabelText("Find paper or author"), {
      target: { value: "lee" },
    });
    expect(container.querySelectorAll(".kg-node.match")).toHaveLength(1);
    expect(container.querySelectorAll(".kg-node.dim")).toHaveLength(2);

    const shown = screen.getByRole("button", { name: "Papers shown: all" });
    expect(shown).toHaveTextContent("All papers");
    fireEvent.click(shown);
    expect(shown).toHaveTextContent("Cited");
    expect(container.querySelectorAll(".kg-node")).toHaveLength(1);
    fireEvent.click(shown);
    expect(shown).toHaveTextContent("Not cited");
    flushAnimationFrame();
    expect(container.querySelectorAll(".kg-node")).toHaveLength(2);

    fireEvent.click(shown);
    flushAnimationFrame();
    expect(container.querySelectorAll(".kg-node")).toHaveLength(3);
  });

  it("updates graph parameters from the controls panel", () => {
    const onParamsChange = vi.fn();
    renderGraph({ onParamsChange });

    fireEvent.click(screen.getByRole("button", { name: /parameters/i }));

    fireEvent.click(screen.getByLabelText("Shared author"));
    expect(onParamsChange).toHaveBeenLastCalledWith({
      ...defaultKnowledgeGraphParams,
      relations: {
        ...defaultKnowledgeGraphParams.relations,
        "shared-author": false,
      },
    });

    fireEvent.change(screen.getByLabelText(/topic similarity threshold/i), {
      target: { value: "0.32" },
    });
    expect(onParamsChange).toHaveBeenLastCalledWith({
      ...defaultKnowledgeGraphParams,
      titleSimilarityThreshold: 0.32,
    });

    fireEvent.change(screen.getByLabelText(/max links per paper/i), {
      target: { value: "9" },
    });
    expect(onParamsChange).toHaveBeenLastCalledWith({
      ...defaultKnowledgeGraphParams,
      maxEdgesPerNode: 9,
    });

    fireEvent.change(screen.getByLabelText("Weakest link shown"), {
      target: { value: "3" },
    });
    expect(onParamsChange).toHaveBeenLastCalledWith({
      ...defaultKnowledgeGraphParams,
      minEdgeWeight: 3,
    });
    fireEvent.change(screen.getByLabelText("Importance of shared author"), {
      target: { value: "High" },
    });
    expect(onParamsChange).toHaveBeenLastCalledWith({
      ...defaultKnowledgeGraphParams,
      weights: { ...defaultKnowledgeGraphParams.weights, "shared-author": 6 },
    });
    flushAnimationFrame();
    expect(document.querySelectorAll(".kg-node")).toHaveLength(3);
    fireEvent.click(screen.getByLabelText("Hide papers without links"));
    expect(document.querySelectorAll(".kg-node")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: /usual settings/i }));
    expect(onParamsChange).toHaveBeenLastCalledWith(defaultKnowledgeGraphParams);
    flushAnimationFrame();
    expect(document.querySelectorAll(".kg-node")).toHaveLength(3);
  });

  it("opens the inspector, inserts citations, navigates neighbors, and clears selection", () => {
    const onInsertCitation = vi.fn();
    const { container } = renderGraph({ onInsertCitation });
    flushAnimationFrame();

    const svg = container.querySelector(".kg-canvas");
    expect(svg).not.toBeNull();
    stubSvgBounds(svg as SVGSVGElement);

    const firstNode = container.querySelector(".kg-node");
    expect(firstNode).not.toBeNull();
    fireEvent.pointerDown(firstNode as Element, {
      pointerId: 1,
      clientX: 120,
      clientY: 120,
    });

    expect(
      screen.getByText("Graph neural networks for citation recommendation"),
    ).toBeVisible();
    expect(screen.getByText("Jane Smith, John Doe")).toBeVisible();
    expect(screen.getByText("Journal of Machine Learning Research")).toBeVisible();
    expect(screen.getByText(/Cited in your text/)).toBeVisible();

    fireEvent.pointerMove(svg as SVGSVGElement, {
      clientX: 250,
      clientY: 180,
    });
    fireEvent.pointerUp(svg as SVGSVGElement);

    fireEvent.click(screen.getByRole("button", { name: /insert/i }));
    expect(onInsertCitation).toHaveBeenCalledWith("smith2020");

    fireEvent.click(screen.getByRole("button", { name: /smith 2021/i }));
    expect(
      screen.getByText("Citation recommendation with graph neural networks"),
    ).toBeVisible();
    expect(screen.getByText(/Not cited yet/)).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(
      screen.queryByText("Citation recommendation with graph neural networks"),
    ).not.toBeInTheDocument();

    fireEvent.pointerDown(svg as SVGSVGElement, {
      pointerId: 2,
      clientX: 10,
      clientY: 20,
    });
    fireEvent.pointerMove(svg as SVGSVGElement, {
      clientX: 25,
      clientY: 35,
    });
    fireEvent.wheel(svg as SVGSVGElement, { deltaY: -120 });

    const viewport = container.querySelector(".kg-canvas > g");
    expect(viewport?.getAttribute("transform")).toContain("scale(");
  });

  it("searches online from the graph checkbox and can add discovered BibTeX", async () => {
    const onAppendBibEntry = vi
      .fn()
      .mockRejectedValueOnce(new Error("Could not save bibliography"));
    const onOpenExternal = vi.fn();
    const onPlanDiscoveryWithAi = vi.fn().mockResolvedValue({
      queries: ["graph transformers citation discovery"],
      focusTerms: ["citation", "graph"],
      rationale: "Use AI query expansion.",
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        if (requestHostname(input) === "api.openalex.org") {
          return new Response(
            JSON.stringify({
              results: [
                {
                  id: "https://openalex.org/WNEW",
                  doi: "https://doi.org/10.5555/new",
                  display_name: "Graph transformers for citation discovery",
                  publication_year: 2025,
                  cited_by_count: 120,
                  authorships: [{ author: { display_name: "Jane Smith" } }],
                  primary_location: {
                    landing_page_url: "https://doi.org/10.5555/new",
                    source: { display_name: "ACM Computing Surveys" },
                  },
                },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(JSON.stringify({ message: { items: [] } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }),
    );

    renderGraph({
      bibFiles: ["references.bib"],
      onAppendBibEntry,
      onOpenExternal,
      onPlanDiscoveryWithAi,
    });

    fireEvent.click(screen.getByRole("button", { name: "Discover" }));

    expect(
      await screen.findByText("Graph transformers for citation discovery"),
    ).toBeVisible();
    expect(onPlanDiscoveryWithAi).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByLabelText("About this search"));
    expect(screen.getByText(/ai-assisted/i)).toBeVisible();

    fireEvent.click(
      screen.getByRole("button", {
        name: /open graph transformers for citation discovery/i,
      }),
    );
    expect(onOpenExternal).toHaveBeenCalledWith("https://doi.org/10.5555/new");

    fireEvent.click(
      screen.getByRole("button", {
        name: /add bibtex for graph transformers for citation discovery/i,
      }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not save bibliography",
    );
    fireEvent.click(
      screen.getByRole("button", { name: /add bibtex for graph transformers/i }),
    );

    await waitFor(() => {
      expect(onAppendBibEntry).toHaveBeenCalledWith(
        "references.bib",
        expect.stringContaining("@article{smith2025graph"),
      );
    });
    expect(screen.getByRole("button", { name: /add bibtex/i })).toHaveTextContent(
      "Added",
    );
    fireEvent.change(screen.getByLabelText("Filter discovered papers"), {
      target: { value: "unmatched" },
    });
    expect(screen.queryByText("Graph transformers for citation discovery")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    fireEvent.click(screen.getByRole("button", { name: "Graph" }));
    expect(screen.queryByText("Online paper discovery")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Discover" }));
    expect(screen.getByText("Graph transformers for citation discovery")).toBeVisible();
    expect(onPlanDiscoveryWithAi).toHaveBeenCalledOnce();
  });

  it("keeps settings and paper details in a single dock and resets zoom", () => {
    const { container } = renderGraph();
    flushAnimationFrame();
    const scale = () =>
      Number(
        /scale\(([\d.]+)\)/.exec(
          container.querySelector(".kg-canvas > g")!.getAttribute("transform")!,
        )![1],
      );
    fireEvent.click(screen.getByRole("button", { name: "Reset view" }));
    const filled = scale();
    fireEvent.click(screen.getByRole("button", { name: "Zoom out" }));
    expect(scale()).toBeCloseTo(filled * 0.8);
    fireEvent.click(screen.getByRole("button", { name: "Reset view" }));
    expect(scale()).toBeCloseTo(filled);
    fireEvent.click(screen.getByRole("button", { name: "Graph parameters" }));
    expect(screen.getByRole("region", { name: "Graph parameters" })).toBeVisible();
    fireEvent.keyDown(screen.getByRole("button", { name: entries[0].title }), {
      key: "Enter",
    });
    expect(screen.queryByRole("region", { name: "Graph parameters" })).toBeNull();
    expect(screen.getByRole("button", { name: "Insert citation" })).toBeVisible();
  });

  it("offers a direct recovery from an empty selection filter", () => {
    const onClearFilter = vi.fn();
    renderGraph({ filter: { keys: [], label: "Selected text" }, onClearFilter });
    expect(screen.getByText("No papers match these filters")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Reset filters" }));
    expect(onClearFilter).toHaveBeenCalledOnce();
  });

  it("shows the empty state when no bibliography entries are available", () => {
    renderGraph({
      graph: emptyGraph(),
      entriesByKey: new Map(),
    });

    expect(screen.getByText(/no bibliography entries yet/i)).toBeVisible();
    expect(screen.getByText(/0 papers/)).toBeVisible();
  });
});
