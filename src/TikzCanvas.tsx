import { useEscape } from "./useEscape";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BringToFront,
  Check,
  ChevronDown,
  Circle,
  Cloud,
  Code,
  Copy,
  CornerUpRight,
  Database,
  Diamond,
  Download,
  Eraser,
  FileText,
  Grid,
  Hand,
  Hexagon,
  Grid3x3,
  LoaderCircle,
  Magnet,
  Minus,
  MousePointer2,
  MoveHorizontal,
  Pen,
  Pentagon,
  Play,
  Plus,
  Redo2,
  SendToBack,
  Shapes,
  Square,
  SquareDashed,
  Star,
  Trash2,
  Triangle,
  Type,
  Undo2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DrawShape, ShapeKind } from "./tikzGenerator";
import {
  asFullDocument,
  asTikzOnly,
  generateFullDocument,
  generateTikzCode,
  parseTikzCodeWithReport,
} from "./tikzGenerator";
import { TikzRenderedPreview } from "./components/TikzRenderedPreview";
import React from "react";
import type { ReactElement } from "react";
import { CodePanelHandle } from "./components/CodePanelHandle";
import { containsTikz } from "./features/tikz/tikzSnippet";
import { inWords, moved, resized } from "./features/tikz/shapeKeys";
import "./canvasTools.css";

const isMac = typeof navigator !== "undefined" && /mac/i.test(navigator.platform);

// ---------- constants ----------

const GRID_SIZE = 25;
const DEFAULT_STROKE = "#000000";

/** Black is drawn in the canvas's own ink, so it also shows on a dark canvas. */
function ink(color: string): string {
  return color === "#000000" ? "var(--tikz-ink)" : color;
}
const DEFAULT_FILL = "none";
const DEFAULT_STROKE_WIDTH = 1.5;
const DEFAULT_FONT_SIZE = 14;

const COLORS = [
  "#000000",
  "#d6dae2",
  "#ef4444",
  "#f97316",
  "#eab308",
  "#22c55e",
  "#3b82f6",
  "#8b5cf6",
  "#ec4899",
  "#06b6d4",
  "#ffffff",
  "#a0522d",
];

// ---------- helpers ----------

let _idCounter = 0;
function uid(): string {
  return `s${Date.now().toString(36)}_${(++_idCounter).toString(36)}`;
}

function snapGrid(value: number): number {
  return Math.round(value / GRID_SIZE) * GRID_SIZE;
}

function defaultShape(kind: ShapeKind): DrawShape {
  return {
    id: uid(),
    kind,
    x: 0,
    y: 0,
    w: 0,
    h: 0,
    label: "",
    points: [],
    stroke: DEFAULT_STROKE,
    fill: DEFAULT_FILL,
    strokeWidth: DEFAULT_STROKE_WIDTH,
    dashed: false,
    fontSize: DEFAULT_FONT_SIZE,
    rotation: 0,
  };
}

function cloneShape(shape: DrawShape): DrawShape {
  return {
    ...shape,
    points: shape.points.map(([x, y]) => [x, y]),
  };
}

function cloneShapes(shapes: DrawShape[]): DrawShape[] {
  return shapes.map(cloneShape);
}

function shapeContains(s: DrawShape, px: number, py: number): boolean {
  const margin = 6;
  if (s.kind === "line" || s.kind === "arrow" || s.kind === "freehand") {
    for (let i = 0; i < s.points.length - 1; i++) {
      const [ax, ay] = s.points[i];
      const [bx, by] = s.points[i + 1];
      const dist = pointToSegmentDist(px, py, ax, ay, bx, by);
      if (dist < 8) return true;
    }
    return false;
  }

  if (s.kind === "text") {
    return px >= s.x - 40 && px <= s.x + 80 && py >= s.y - 16 && py <= s.y + 16;
  }

  return (
    px >= s.x - margin &&
    px <= s.x + s.w + margin &&
    py >= s.y - margin &&
    py <= s.y + s.h + margin
  );
}

function pointToSegmentDist(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - ax, py - ay);
  let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

// ---------- Component ----------

type ToolType = "select" | "pan" | ShapeKind;

interface HistoryEntry {
  shapes: DrawShape[];
}

interface DragSession {
  selectedId: string;
  start: { x: number; y: number };
  originalShapes: DrawShape[];
  latestShapes: DrawShape[];
  moved: boolean;
}

type LayerAction = "front" | "forward" | "backward" | "back";

interface ShapeContextMenu {
  shapeId: string;
  x: number;
  y: number;
}

type TikzPreviewResult = Awaited<ReturnType<Window["latexdo"]["compileTikz"]>>;

type TikzRenderState =
  | { status: "running"; canvasUpdated: boolean; unsupported: UnsupportedLines }
  | {
      status: "done";
      result: TikzPreviewResult;
      canvasUpdated: boolean;
      unsupported: UnsupportedLines;
    };

type UnsupportedLines = Array<{ line: number; text: string }>;

/** XeLaTeX for code that needs system fonts; pdfLaTeX otherwise. */
function engineForTikz(code: string): "pdflatex" | "xelatex" {
  return /\\usepackage(?:\[[^\]]*\])?\{(?:fontspec|unicode-math)\}/.test(code)
    ? "xelatex"
    : "pdflatex";
}

/** Character range of a 1-based line, to select it in the code box. */
function lineRange(code: string, line: number): [number, number] {
  const lines = code.split("\n");
  let start = 0;
  for (let index = 0; index < line - 1 && index < lines.length; index += 1) {
    start += lines[index].length + 1;
  }
  return [start, start + (lines[line - 1]?.length ?? 0)];
}

export interface TikzCanvasProps {
  onInsertCode?: (code: string) => void;
  /** False while the tab is in the background: shortcuts then stay off. */
  active?: boolean;
}

/** Keys typed into a text field (the AI chat, the code panel) are not shortcuts. */
function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT"
  );
}

export default function TikzCanvas({ onInsertCode, active = true }: TikzCanvasProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const dragSessionRef = useRef<DragSession | null>(null);
  const drawingShapeIdRef = useRef<string | null>(null);
  const shapesRef = useRef<DrawShape[]>([]);
  const panStartRef = useRef<{
    mouseX: number;
    mouseY: number;
    vbX: number;
    vbY: number;
  } | null>(null);

  // -- viewBox (zoom / pan) --
  const [viewBox, setViewBox] = useState({ x: 0, y: 0, w: 1200, h: 800 });
  const viewBoxRef = useRef(viewBox);
  viewBoxRef.current = viewBox;
  const [isPanning, setIsPanning] = useState(false);
  const zoomPercent = Math.round((1200 / viewBox.w) * 100);

  // -- state --
  const [shapes, setShapesState] = useState<DrawShape[]>([]);
  const [tool, setTool] = useState<ToolType>("select");
  // The toolbar's pop-up menus: more shapes, stroke, fill and line width.
  const [openMenu, setOpenMenu] = useState<
    "shapes" | "stroke" | "fill" | "width" | null
  >(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  useEscape(
    openMenu &&
      (() => {
        setOpenMenu(null);
        setTool("select");
      }),
  );
  useEffect(() => {
    if (!openMenu) return;
    const close = (event: MouseEvent) => {
      if (!toolbarRef.current?.contains(event.target as Node)) setOpenMenu(null);
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [openMenu]);
  const [stroke, setStroke] = useState(DEFAULT_STROKE);
  const [fill, setFill] = useState(DEFAULT_FILL);
  const [strokeWidth, setStrokeWidth] = useState(DEFAULT_STROKE_WIDTH);
  const [dashed, setDashed] = useState(false);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [showGrid, setShowGrid] = useState(true);
  const [selected, setSelected] = useState<string | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [textPrompt, setTextPrompt] = useState<{ x: number; y: number } | null>(null);
  const textInputRef = useRef<HTMLInputElement>(null);
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const [codeMode, setCodeMode] = useState<"tikz" | "full">("tikz");
  const [copied, setCopied] = useState(false);
  const [editableCode, setEditableCode] = useState("");
  const [parseError, setParseError] = useState<string | null>(null);
  const [render, setRender] = useState<TikzRenderState | null>(null);
  const renderRunRef = useRef(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const codeTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [contextMenu, setContextMenu] = useState<ShapeContextMenu | null>(null);
  useEscape(contextMenu && (() => setContextMenu(null)));
  const manualEditRef = useRef(false);

  const setShapes = useCallback((next: DrawShape[]) => {
    shapesRef.current = next;
    setShapesState(next);
  }, []);

  const updateShapes = useCallback((updater: (current: DrawShape[]) => DrawShape[]) => {
    const next = updater(shapesRef.current);
    shapesRef.current = next;
    setShapesState(next);
    return next;
  }, []);

  // -- undo / redo --
  const [history, setHistory] = useState<HistoryEntry[]>([{ shapes: [] }]);
  const [historyIndex, setHistoryIndex] = useState(0);

  const pushHistory = useCallback(
    (next: DrawShape[]) => {
      setHistory((prev) => {
        const trimmed = prev.slice(0, historyIndex + 1);
        return [...trimmed, { shapes: next }];
      });
      setHistoryIndex((i) => i + 1);
    },
    [historyIndex],
  );

  const undo = useCallback(() => {
    if (historyIndex <= 0) return;
    const newIndex = historyIndex - 1;
    setHistoryIndex(newIndex);
    setShapes(history[newIndex].shapes);
    setSelected(null);
  }, [history, historyIndex, setShapes]);

  const redo = useCallback(() => {
    if (historyIndex >= history.length - 1) return;
    const newIndex = historyIndex + 1;
    setHistoryIndex(newIndex);
    setShapes(history[newIndex].shapes);
    setSelected(null);
  }, [history, historyIndex, setShapes]);

  // -- canvas presets --
  const CANVAS_PRESETS = [
    { label: "Default (24×16cm)", width: 1200, height: 800 },
    { label: "A4 Portrait (21×29.7cm)", width: 1050, height: 1485 },
    { label: "A4 Landscape (29.7×21cm)", width: 1485, height: 1050 },
    { label: "Beamer (12.8×9.6cm)", width: 640, height: 480 },
    { label: "Letter (21.6×27.9cm)", width: 1080, height: 1397 },
  ];
  const [canvasSize, setCanvasSize] = useState({ width: 1200, height: 800 });

  // -- generated code --
  const tikzCode = useMemo(() => {
    if (codeMode === "full") {
      return generateFullDocument(shapes, canvasSize.width, canvasSize.height);
    }
    return generateTikzCode(shapes, canvasSize.width, canvasSize.height);
  }, [shapes, codeMode, canvasSize]);

  // -- snap helper --
  const snap = useCallback(
    (v: number) => (snapEnabled ? snapGrid(v) : v),
    [snapEnabled],
  );

  // -- keyboard shortcuts --
  useEffect(() => {
    if (!active) return;
    const handle = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isTypingTarget(e.target)) return;
      const mod = e.metaKey || e.ctrlKey;
      if (e.key === "Delete" || e.key === "Backspace") {
        if (selected) {
          const next = shapes.filter((s) => s.id !== selected);
          setShapes(next);
          pushHistory(next);
          setSelected(null);
        }
      }
      if (mod && e.key === "z" && !e.shiftKey) {
        e.preventDefault();
        undo();
      }
      if (mod && (e.key === "Z" || (e.key === "z" && e.shiftKey))) {
        e.preventDefault();
        redo();
      }
      if (e.key === "Escape") {
        setSelected(null);
        setContextMenu(null);
        setTool("select");
      }
      // tool shortcuts
      if (!mod && !e.shiftKey) {
        switch (e.key.toLowerCase()) {
          case "v":
            setTool("select");
            break;
          case "h":
            setTool("pan");
            break;
          case "r":
            setTool("rect");
            break;
          case "c":
            setTool("circle");
            break;
          case "e":
            setTool("ellipse");
            break;
          case "l":
            setTool("line");
            break;
          case "a":
            setTool("arrow");
            break;
          case "t":
            setTool("text");
            break;
          case "d":
            setTool("diamond");
            break;
          case "p":
            setTool("freehand");
            break;
          // added tools
          case "g":
            setTool("grid");
            break;
          case "x":
            setTool("axes");
            break;
          // new shapes (no shortcut keys assigned)
        }
      }
    };
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, [active, selected, shapes, setShapes, pushHistory, undo, redo]);

  // -- wheel zoom (non-passive listener) --
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const handler = (e: WheelEvent) => {
      e.preventDefault();
      const vb = viewBoxRef.current;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      const mouseX = e.clientX - rect.left;
      const mouseY = e.clientY - rect.top;
      const factor = e.deltaY > 0 ? 1.1 : 1 / 1.1;
      const newW = Math.max(60, Math.min(24000, vb.w * factor));
      const newH = newW * (800 / 1200);
      const svgX = mouseX * (vb.w / rect.width) + vb.x;
      const svgY = mouseY * (vb.h / rect.height) + vb.y;
      const newX = svgX - mouseX * (newW / rect.width);
      const newY = svgY - mouseY * (newH / rect.height);
      const next = { x: newX, y: newY, w: newW, h: newH };
      setViewBox(next);
      viewBoxRef.current = next;
    };
    el.addEventListener("wheel", handler, { passive: false });
    return () => el.removeEventListener("wheel", handler);
  }, []);

  // -- helper: commit shape with history --
  const commitShape = useCallback(
    (next: DrawShape[]) => {
      setShapes(next);
      pushHistory(next);
    },
    [setShapes, pushHistory],
  );

  // -- event handlers --
  const getSvgPoint = (e: React.MouseEvent): { x: number; y: number } => {
    const svg = svgRef.current!;
    const rect = svg.getBoundingClientRect();
    const sx = rect.width > 0 ? viewBox.w / rect.width : 1;
    const sy = rect.height > 0 ? viewBox.h / rect.height : 1;
    return {
      x: (e.clientX - rect.left) * sx + viewBox.x,
      y: (e.clientY - rect.top) * sy + viewBox.y,
    };
  };

  const shapeAtPoint = useCallback((px: number, py: number): DrawShape | null => {
    return (
      [...shapesRef.current].reverse().find((shape) => shapeContains(shape, px, py)) ??
      null
    );
  }, []);

  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    setContextMenu(null);
    const pt = getSvgPoint(e);
    const x = snap(pt.x);
    const y = snap(pt.y);
    const currentShapes = shapesRef.current;

    if (tool === "select") {
      // check if clicking a shape
      const hit = shapeAtPoint(pt.x, pt.y);
      if (hit) {
        const originalShapes = cloneShapes(currentShapes);
        dragSessionRef.current = {
          selectedId: hit.id,
          start: pt,
          originalShapes,
          latestShapes: originalShapes,
          moved: false,
        };
        setSelected(hit.id);
        setDragStart(pt);
      } else {
        dragSessionRef.current = null;
        setSelected(null);
      }
      return;
    }

    if (tool === "pan") {
      panStartRef.current = {
        mouseX: e.clientX,
        mouseY: e.clientY,
        vbX: viewBox.x,
        vbY: viewBox.y,
      };
      setIsPanning(true);
      return;
    }

    if (tool === "text") {
      setTextPrompt({ x, y });
      setDrawing(false);
      return;
    }

    setDrawing(true);
    setDragStart({ x, y });
    setSelected(null);

    if (tool === "line" || tool === "arrow") {
      const shape: DrawShape = {
        ...defaultShape(tool),
        stroke,
        fill,
        strokeWidth,
        dashed,
        points: [
          [x, y],
          [x, y],
        ],
      };
      drawingShapeIdRef.current = shape.id;
      setShapes([...currentShapes, shape]);
      return;
    }

    if (tool === "freehand") {
      const shape: DrawShape = {
        ...defaultShape("freehand"),
        stroke,
        fill,
        strokeWidth,
        dashed,
        points: [[pt.x, pt.y]],
      };
      drawingShapeIdRef.current = shape.id;
      setShapes([...currentShapes, shape]);
      return;
    }

    // shape-based tools
    const shape: DrawShape = {
      ...defaultShape(tool as ShapeKind),
      x,
      y,
      w: 0,
      h: 0,
      stroke,
      fill,
      strokeWidth,
      dashed,
    };
    drawingShapeIdRef.current = shape.id;
    setShapes([...currentShapes, shape]);
  };

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    const pt = getSvgPoint(e);
    const hit = shapeAtPoint(pt.x, pt.y);
    dragSessionRef.current = null;

    if (!hit) {
      setContextMenu(null);
      setSelected(null);
      return;
    }

    setSelected(hit.id);
    setTool("select");
    setContextMenu({
      shapeId: hit.id,
      x: e.clientX,
      y: e.clientY,
    });
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    const pt = getSvgPoint(e);

    // pan
    if (panStartRef.current) {
      const pan = panStartRef.current;
      const svg = svgRef.current!;
      const rect = svg.getBoundingClientRect();
      const vb = viewBoxRef.current;
      const sx = rect.width > 0 ? vb.w / rect.width : 1;
      const sy = rect.height > 0 ? vb.h / rect.height : 1;
      const dx = (e.clientX - pan.mouseX) * sx;
      const dy = (e.clientY - pan.mouseY) * sy;
      const next = { ...vb, x: pan.vbX - dx, y: pan.vbY - dy };
      setViewBox(next);
      viewBoxRef.current = next;
      return;
    }

    // dragging in select mode
    if (tool === "select" && dragSessionRef.current) {
      e.preventDefault();
      const drag = dragSessionRef.current;
      const dx = pt.x - drag.start.x;
      const dy = pt.y - drag.start.y;
      drag.moved = drag.moved || Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5;
      const next = drag.originalShapes.map((s) => {
        if (s.id !== drag.selectedId) return s;
        if (s.kind === "line" || s.kind === "arrow" || s.kind === "freehand") {
          return {
            ...s,
            points: s.points.map(([ox, oy]) => [ox + dx, oy + dy] as [number, number]),
          };
        }
        return { ...s, x: s.x + dx, y: s.y + dy };
      });
      drag.latestShapes = next;
      setShapes(next);
      return;
    }

    if (!drawing || !dragStart) return;

    const x = snap(pt.x);
    const y = snap(pt.y);

    if (tool === "line" || tool === "arrow") {
      updateShapes((prev) => {
        const last = prev[prev.length - 1];
        if (!last) return prev;
        const pts = [...last.points];
        pts[pts.length - 1] = [x, y];
        return [...prev.slice(0, -1), { ...last, points: pts }];
      });
      return;
    }

    if (tool === "freehand") {
      updateShapes((prev) => {
        const last = prev[prev.length - 1];
        if (!last) return prev;
        return [
          ...prev.slice(0, -1),
          { ...last, points: [...last.points, [pt.x, pt.y]] },
        ];
      });
      return;
    }

    // rect, circle, ellipse, diamond, triangle, parallelogram, cylinder, grid, axes
    updateShapes((prev) => {
      const last = prev[prev.length - 1];
      if (!last) return prev;
      const nx = Math.min(dragStart.x, x);
      const ny = Math.min(dragStart.y, y);
      const nw = Math.abs(x - dragStart.x);
      const nh = Math.abs(y - dragStart.y);
      return [...prev.slice(0, -1), { ...last, x: nx, y: ny, w: nw, h: nh }];
    });
  };

  const handleMouseUp = () => {
    if (panStartRef.current) {
      panStartRef.current = null;
      setIsPanning(false);
      setDragStart(null);
      return;
    }

    if (tool === "select" && dragSessionRef.current) {
      // commit drag
      const drag = dragSessionRef.current;
      if (drag.moved) {
        setShapes(drag.latestShapes);
        pushHistory(drag.latestShapes);
      }
      dragSessionRef.current = null;
      setDragStart(null);
      return;
    }

    if (!drawing) return;
    setDrawing(false);
    setDragStart(null);
    const drawnShapeId = drawingShapeIdRef.current;
    drawingShapeIdRef.current = null;
    let next = shapesRef.current;

    // simplify freehand: reduce points
    if (tool === "freehand" && drawnShapeId) {
      const last = next[next.length - 1];
      if (last?.id === drawnShapeId && last.points.length >= 3) {
        // Douglas-Peucker-like simplification: take every 3rd point
        const simplified = last.points.filter(
          (_, i) => i === 0 || i === last.points.length - 1 || i % 3 === 0,
        );
        next = [...next.slice(0, -1), { ...last, points: simplified }];
      }
    }

    // Remove shapes with zero size
    const last = next[next.length - 1];
    let keptDrawnShape = Boolean(last && last.id === drawnShapeId);
    if (last && last.id === drawnShapeId) {
      if (
        (last.kind === "rect" ||
          last.kind === "circle" ||
          last.kind === "ellipse" ||
          last.kind === "diamond" ||
          last.kind === "triangle" ||
          last.kind === "parallelogram" ||
          last.kind === "cylinder" ||
          last.kind === "grid" ||
          last.kind === "axes" ||
          last.kind === "pentagon" ||
          last.kind === "hexagon" ||
          last.kind === "star" ||
          last.kind === "cloud" ||
          last.kind === "trapezium") &&
        last.w < 4 &&
        last.h < 4
      ) {
        next = next.slice(0, -1);
        keptDrawnShape = false;
      }
      if ((last.kind === "line" || last.kind === "arrow") && last.points.length >= 2) {
        const [x1, y1] = last.points[0];
        const [x2, y2] = last.points[last.points.length - 1];
        if (Math.abs(x2 - x1) < 4 && Math.abs(y2 - y1) < 4) {
          next = next.slice(0, -1);
          keptDrawnShape = false;
        }
      }
      if (last.kind === "freehand" && last.points.length < 2) {
        next = next.slice(0, -1);
        keptDrawnShape = false;
      }
    }

    setShapes(next);
    if (keptDrawnShape && drawnShapeId) {
      pushHistory(next);
      setSelected(drawnShapeId);
    } else {
      setSelected(null);
    }
  };

  /** All that the mouse does on the page, for who has none. */
  const handlePageKey = (e: React.KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey) return;
    const all = shapesRef.current;
    const index = all.findIndex(({ id }) => id === selected);
    const arrow = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    }[e.key];
    if (arrow) {
      const shape = all[index];
      if (!shape) return;
      e.preventDefault();
      const step = e.altKey ? 2 : 20;
      const change = e.shiftKey ? resized : moved;
      const next = change(shape, arrow[0]! * step, arrow[1]! * step);
      commitShape(all.map((one) => (one === shape ? next : one)));
    } else if (e.key.toLowerCase() === "n" && all.length) {
      e.preventDefault();
      const to = e.shiftKey ? (index < 0 ? all.length : index) - 1 : index + 1;
      setTool("select");
      setSelected(all[(to + all.length) % all.length]!.id);
    } else if (e.key === "Enter") {
      if (tool === "select" || tool === "pan" || tool === "freehand") return;
      e.preventDefault();
      // In the middle, and beside what was put there before.
      const shift = (all.length % 8) * 20;
      const x = snap(viewBox.x + viewBox.w / 2 - 80 + shift);
      const y = snap(viewBox.y + viewBox.h / 2 - 60 + shift);
      if (tool === "text") return setTextPrompt({ x, y });
      const line = tool === "line" || tool === "arrow";
      const shape: DrawShape = {
        ...defaultShape(tool as ShapeKind),
        stroke,
        fill,
        strokeWidth,
        dashed,
        ...(line
          ? {
              points: [
                [x, y],
                [x + 160, y],
              ],
            }
          : { x, y, w: tool === "circle" ? 120 : 160, h: 120 }),
      };
      commitShape([...all, shape]);
      setSelected(shape.id);
      setTool("select");
    }
  };

  // -- sync code from canvas to editable textarea --
  useEffect(() => {
    if (!manualEditRef.current) {
      setEditableCode(tikzCode);
    }
  }, [tikzCode]);

  const switchCodeMode = (mode: typeof codeMode) => {
    setCodeMode(mode);
    // Code written by hand does not follow the canvas.
    if (manualEditRef.current)
      setEditableCode(mode === "full" ? asFullDocument : asTikzOnly);
  };

  // -- Run: draw the code on the canvas when it can, and render it with LaTeX --
  const handleApplyCode = async (code = editableCode) => {
    if (!code.trim()) {
      setParseError("Write or paste TikZ code first.");
      return;
    }
    let report: ReturnType<typeof parseTikzCodeWithReport>;
    try {
      report = parseTikzCodeWithReport(code, canvasSize.width, canvasSize.height);
    } catch {
      report = { shapes: [], unsupported: [{ line: 1, text: code.split("\n")[0] }] };
    }
    // The canvas only takes the code over when it understands all of it;
    // otherwise the code is kept exactly as written.
    const canvasCanShow = report.shapes.length > 0 && report.unsupported.length === 0;
    setParseError(null);
    if (canvasCanShow) {
      manualEditRef.current = false;
      commitShape(report.shapes);
    }

    if (typeof window.latexdo?.compileTikz !== "function") {
      if (!canvasCanShow) setParseError("Could not parse any shapes from the code.");
      return;
    }
    const run = ++renderRunRef.current;
    setRender({
      status: "running",
      canvasUpdated: canvasCanShow,
      unsupported: report.unsupported,
    });
    let result: TikzPreviewResult;
    try {
      result = await window.latexdo.compileTikz(code, engineForTikz(code));
    } catch (error) {
      result = {
        ok: false,
        errors: [
          {
            line: null,
            message:
              error instanceof Error ? error.message : "LaTeX could not be started.",
          },
        ],
        output: "",
        source: "",
        durationMs: 0,
      };
    }
    if (run !== renderRunRef.current) return;
    setRender({
      status: "done",
      result,
      canvasUpdated: canvasCanShow,
      unsupported: report.unsupported,
    });
  };

  /**
   * Pasting TikZ anywhere in the tool shows it straight away. Over the canvas,
   * or over code nobody wrote by hand, it replaces what was there; inside code
   * being written it is an ordinary paste.
   */
  const handlePaste = (event: React.ClipboardEvent) => {
    const text = event.clipboardData.getData("text/plain");
    const inCode = event.target === codeTextareaRef.current;
    if (!inCode && event.target instanceof HTMLInputElement) return;
    const looksLikeTikz =
      containsTikz(text) || /\\(?:draw|node|fill|path|filldraw)\b/.test(text);
    if (!looksLikeTikz || (inCode && manualEditRef.current && editableCode.trim()))
      return;
    if (
      !manualEditRef.current &&
      shapes.length &&
      !confirm("Replace your drawing with the pasted figure?")
    ) {
      event.preventDefault();
      return;
    }
    event.preventDefault();
    const pasted = text.replace(/\r\n?/g, "\n").trim();
    // Loose commands need the picture around them.
    const code = containsTikz(pasted)
      ? pasted
      : `\\begin{tikzpicture}\n${pasted}\n\\end{tikzpicture}`;
    manualEditRef.current = true;
    setCodeMode(code.includes("\\documentclass") ? "full" : "tikz");
    setEditableCode(code);
    void handleApplyCode(code);
  };

  const showCodeLine = (line: number) => {
    const textarea = codeTextareaRef.current;
    if (!textarea) return;
    const [start, end] = lineRange(textarea.value, line);
    textarea.focus();
    textarea.setSelectionRange(start, end);
    // Scroll the line into view: rows are one line-height apart.
    const lineHeight = parseFloat(getComputedStyle(textarea).lineHeight) || 18;
    textarea.scrollTop = Math.max(0, (line - 3) * lineHeight);
  };

  const renderLatexPreview = () => {
    if (!render) return null;
    const result = render.status === "done" ? render.result : null;
    const errorCount = result && !result.ok ? result.errors.length : 0;
    const firstUnsupported = render.unsupported[0];
    return (
      <section className="tikz-render-panel" aria-label="LaTeX preview">
        <header className="tikz-render-header">
          <strong>
            {render.status === "running"
              ? "Compiling with LaTeX…"
              : result?.ok
                ? "Rendered with LaTeX"
                : "LaTeX could not draw this figure"}
          </strong>
          {result?.durationMs ? (
            <small>{(result.durationMs / 1000).toFixed(1)} s</small>
          ) : null}
          <button
            type="button"
            className="tikz-render-back"
            onClick={() => setRender(null)}
            aria-label="Back to the canvas"
            title="Back to the canvas"
          >
            <ArrowLeft size={13} />
            <span>Canvas</span>
          </button>
        </header>
        {render.status === "running" ? (
          <div className="tikz-render-message" role="status">
            <LoaderCircle size={16} className="spin" aria-hidden="true" />
            <span>Compiling your code with LaTeX…</span>
          </div>
        ) : result?.ok && result.pdf ? (
          <div className="tikz-render-figure">
            <TikzRenderedPreview data={result.pdf} />
          </div>
        ) : result ? (
          <div className="tikz-render-errors" role="alert">
            <p className="tikz-render-errors-title">
              {errorCount === 1 ? "1 problem" : `${errorCount} problems`} to fix:
            </p>
            <ol>
              {result.errors.map((error, index) => (
                <li key={`${error.line}-${index}`} className="tikz-render-error">
                  {error.line ? (
                    <button
                      type="button"
                      className="tikz-render-line"
                      onClick={() => showCodeLine(error.line!)}
                      title="Show this line in the code"
                    >
                      Line {error.line}
                    </button>
                  ) : null}
                  <p className="tikz-render-error-message">{error.message}</p>
                  {error.sourceLine ? (
                    <code className="tikz-render-source">{error.sourceLine}</code>
                  ) : null}
                  {error.hint ? <p className="tikz-render-hint">{error.hint}</p> : null}
                </li>
              ))}
            </ol>
            {result.output ? (
              <details className="tikz-render-log">
                <summary>Full LaTeX log</summary>
                <pre>{result.output.slice(-30_000)}</pre>
              </details>
            ) : null}
          </div>
        ) : null}
        {firstUnsupported && !render.canvasUpdated ? (
          <p className="tikz-render-note">
            The drawing canvas cannot edit{" "}
            {render.unsupported.length === 1
              ? "line"
              : `${render.unsupported.length} lines, such as line`}{" "}
            {firstUnsupported.line} (<code>{firstUnsupported.text.slice(0, 60)}</code>),
            so it was left unchanged and your code is kept exactly as written.
          </p>
        ) : null}
      </section>
    );
  };

  // -- copy code --
  const handleCopy = async () => {
    await navigator.clipboard.writeText(editableCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownload = () => {
    const blob = new Blob([asFullDocument(editableCode)], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "tikz-drawing.tex";
    a.click();
    URL.revokeObjectURL(url);
  };

  // A paste goes to whatever has focus: after a click on the drawing, the tool.
  const focusForPaste = (event: React.MouseEvent) => {
    if (!(event.target instanceof SVGElement)) return;
    if (!rootRef.current?.contains(document.activeElement)) rootRef.current?.focus();
  };

  const handleClear = () => {
    if (shapes.length && !confirm("Clear all shapes?")) return;
    commitShape([]);
    setSelected(null);
  };

  const handleDeleteSelected = () => {
    if (!selected) return;
    const next = shapes.filter((s) => s.id !== selected);
    commitShape(next);
    setSelected(null);
    setContextMenu(null);
  };

  // -- render SVG shapes --
  function renderShape(s: DrawShape) {
    const isSelected = s.id === selected;
    const base = {
      stroke: ink(s.stroke),
      strokeWidth: s.strokeWidth,
      fill: s.fill === "none" || s.fill === "transparent" ? "none" : s.fill,
      strokeDasharray: s.dashed ? "8 4" : undefined,
      filter: isSelected ? "drop-shadow(0 0 6px rgba(114,155,240,0.5))" : undefined,
      cursor: tool === "select" ? "move" : undefined,
    };

    switch (s.kind) {
      case "rect":
        return (
          <g key={s.id}>
            <rect x={s.x} y={s.y} width={s.w} height={s.h} rx={2} {...base} />
            {isSelected && (
              <rect
                x={s.x - 2}
                y={s.y - 2}
                width={s.w + 4}
                height={s.h + 4}
                fill="none"
                stroke="#729bf0"
                strokeWidth={1.5}
                strokeDasharray="4 3"
                rx={3}
              />
            )}
            {s.label && (
              <text
                x={s.x + s.w / 2}
                y={s.y + s.h / 2}
                textAnchor="middle"
                dominantBaseline="central"
                fill={ink(s.stroke)}
                fontSize={s.fontSize}
                style={{ pointerEvents: "none" }}
              >
                {s.label}
              </text>
            )}
          </g>
        );
      case "circle": {
        const cx = s.x + s.w / 2;
        const cy = s.y + s.h / 2;
        const r = Math.min(s.w, s.h) / 2;
        return (
          <g key={s.id}>
            <circle cx={cx} cy={cy} r={r} {...base} />
            {isSelected && (
              <circle
                cx={cx}
                cy={cy}
                r={r + 3}
                fill="none"
                stroke="#729bf0"
                strokeWidth={1.5}
                strokeDasharray="4 3"
              />
            )}
            {s.label && (
              <text
                x={cx}
                y={cy}
                textAnchor="middle"
                dominantBaseline="central"
                fill={ink(s.stroke)}
                fontSize={s.fontSize}
                style={{ pointerEvents: "none" }}
              >
                {s.label}
              </text>
            )}
          </g>
        );
      }
      case "ellipse": {
        const cx = s.x + s.w / 2;
        const cy = s.y + s.h / 2;
        return (
          <g key={s.id}>
            <ellipse cx={cx} cy={cy} rx={s.w / 2} ry={s.h / 2} {...base} />
            {isSelected && (
              <ellipse
                cx={cx}
                cy={cy}
                rx={s.w / 2 + 3}
                ry={s.h / 2 + 3}
                fill="none"
                stroke="#729bf0"
                strokeWidth={1.5}
                strokeDasharray="4 3"
              />
            )}
            {s.label && (
              <text
                x={cx}
                y={cy}
                textAnchor="middle"
                dominantBaseline="central"
                fill={ink(s.stroke)}
                fontSize={s.fontSize}
                style={{ pointerEvents: "none" }}
              >
                {s.label}
              </text>
            )}
          </g>
        );
      }
      case "line":
      case "freehand": {
        if (s.points.length < 2) return null;
        const d = s.points
          .map((p, i) => `${i === 0 ? "M" : "L"} ${p[0]} ${p[1]}`)
          .join(" ");
        return (
          <g key={s.id}>
            <path d={d} {...base} fill="none" />
            {isSelected && (
              <path
                d={d}
                fill="none"
                stroke="#729bf0"
                strokeWidth={s.strokeWidth + 4}
                opacity={0.3}
              />
            )}
          </g>
        );
      }
      case "arrow": {
        if (s.points.length < 2) return null;
        const d = s.points
          .map((p, i) => `${i === 0 ? "M" : "L"} ${p[0]} ${p[1]}`)
          .join(" ");
        return (
          <g key={s.id}>
            <defs>
              <marker
                id={`arrow-${s.id}`}
                markerWidth="10"
                markerHeight="10"
                refX="9"
                refY="3"
                orient="auto"
                markerUnits="strokeWidth"
              >
                <path d="M0,0 L0,6 L9,3 z" fill={ink(s.stroke)} />
              </marker>
            </defs>
            <path d={d} {...base} fill="none" markerEnd={`url(#arrow-${s.id})`} />
            {isSelected && (
              <path
                d={d}
                fill="none"
                stroke="#729bf0"
                strokeWidth={s.strokeWidth + 4}
                opacity={0.3}
              />
            )}
          </g>
        );
      }
      case "text":
        return (
          <g key={s.id}>
            {isSelected && (
              <rect
                x={s.x - 4}
                y={s.y - s.fontSize}
                width={s.label.length * s.fontSize * 0.6 + 8}
                height={s.fontSize * 1.4}
                fill="none"
                stroke="#729bf0"
                strokeWidth={1.5}
                strokeDasharray="4 3"
                rx={3}
              />
            )}
            <text
              x={s.x}
              y={s.y}
              fill={ink(s.stroke)}
              fontSize={s.fontSize}
              dominantBaseline="auto"
              style={{ cursor: tool === "select" ? "move" : "text" }}
            >
              {s.label || "text"}
            </text>
          </g>
        );
      case "diamond": {
        const cx = s.x + s.w / 2;
        const cy = s.y + s.h / 2;
        const points = [
          `${cx},${s.y}`,
          `${s.x + s.w},${cy}`,
          `${cx},${s.y + s.h}`,
          `${s.x},${cy}`,
        ].join(" ");
        return (
          <g key={s.id}>
            <polygon points={points} {...base} />
            {isSelected && (
              <rect
                x={s.x - 2}
                y={s.y - 2}
                width={s.w + 4}
                height={s.h + 4}
                fill="none"
                stroke="#729bf0"
                strokeWidth={1.5}
                strokeDasharray="4 3"
              />
            )}
            {s.label && (
              <text
                x={cx}
                y={cy}
                textAnchor="middle"
                dominantBaseline="central"
                fill={ink(s.stroke)}
                fontSize={s.fontSize}
                style={{ pointerEvents: "none" }}
              >
                {s.label}
              </text>
            )}
          </g>
        );
      }
      case "triangle": {
        const points = [
          `${s.x + s.w / 2},${s.y}`,
          `${s.x},${s.y + s.h}`,
          `${s.x + s.w},${s.y + s.h}`,
        ].join(" ");
        return (
          <g key={s.id}>
            <polygon points={points} {...base} />
            {isSelected && (
              <rect
                x={s.x - 2}
                y={s.y - 2}
                width={s.w + 4}
                height={s.h + 4}
                fill="none"
                stroke="#729bf0"
                strokeWidth={1.5}
                strokeDasharray="4 3"
              />
            )}
            {s.label && (
              <text
                x={s.x + s.w / 2}
                y={s.y + s.h * 0.6}
                textAnchor="middle"
                dominantBaseline="central"
                fill={ink(s.stroke)}
                fontSize={s.fontSize}
                style={{ pointerEvents: "none" }}
              >
                {s.label}
              </text>
            )}
          </g>
        );
      }
      case "parallelogram": {
        const points = [
          `${s.x + s.w * 0.2},${s.y}`,
          `${s.x + s.w},${s.y}`,
          `${s.x + s.w * 0.8},${s.y + s.h}`,
          `${s.x},${s.y + s.h}`,
        ].join(" ");
        return (
          <g key={s.id}>
            <polygon points={points} {...base} />
            {isSelected && (
              <rect
                x={s.x - 2}
                y={s.y - 2}
                width={s.w + 4}
                height={s.h + 4}
                fill="none"
                stroke="#729bf0"
                strokeWidth={1.5}
                strokeDasharray="4 3"
              />
            )}
            {s.label && (
              <text
                x={s.x + s.w / 2}
                y={s.y + s.h / 2}
                textAnchor="middle"
                dominantBaseline="central"
                fill={ink(s.stroke)}
                fontSize={s.fontSize}
                style={{ pointerEvents: "none" }}
              >
                {s.label}
              </text>
            )}
          </g>
        );
      }
      case "cylinder": {
        const cx = s.x + s.w / 2;
        const topY = s.y + s.h * 0.15;
        const bottomY = s.y + s.h - s.h * 0.15;
        const rx = s.w / 2;
        const ry = Math.max(s.h * 0.15, 2);
        const d = `M ${s.x} ${topY} L ${s.x} ${bottomY} A ${rx} ${ry} 0 0 0 ${s.x + s.w} ${bottomY} L ${s.x + s.w} ${topY}`;
        return (
          <g key={s.id}>
            <ellipse cx={cx} cy={topY} rx={rx} ry={ry} {...base} />
            <path d={d} {...base} />
            {isSelected && (
              <rect
                x={s.x - 2}
                y={s.y - 2}
                width={s.w + 4}
                height={s.h + 4}
                fill="none"
                stroke="#729bf0"
                strokeWidth={1.5}
                strokeDasharray="4 3"
              />
            )}
            {s.label && (
              <text
                x={cx}
                y={s.y + s.h / 2}
                textAnchor="middle"
                dominantBaseline="central"
                fill={ink(s.stroke)}
                fontSize={s.fontSize}
                style={{ pointerEvents: "none" }}
              >
                {s.label}
              </text>
            )}
          </g>
        );
      }
      case "grid": {
        const lines = [];
        const step = Math.max(25, s.w / 5);
        for (let x = 0; x <= s.w; x += step) {
          lines.push(
            <line
              key={`gx${x}`}
              x1={s.x + x}
              y1={s.y}
              x2={s.x + x}
              y2={s.y + s.h}
              stroke={ink(s.stroke)}
              strokeWidth={0.5}
            />,
          );
        }
        for (let y = 0; y <= s.h; y += step) {
          lines.push(
            <line
              key={`gy${y}`}
              x1={s.x}
              y1={s.y + y}
              x2={s.x + s.w}
              y2={s.y + y}
              stroke={ink(s.stroke)}
              strokeWidth={0.5}
            />,
          );
        }
        return (
          <g key={s.id} {...base} fill="none">
            {lines}
            {isSelected && (
              <rect
                x={s.x - 2}
                y={s.y - 2}
                width={s.w + 4}
                height={s.h + 4}
                fill="none"
                stroke="#729bf0"
                strokeWidth={1.5}
                strokeDasharray="4 3"
              />
            )}
          </g>
        );
      }
      case "pentagon":
      case "hexagon": {
        const sides = s.kind === "pentagon" ? 5 : 6;
        const pts: string[] = [];
        const pcx = s.x + s.w / 2;
        const pcy = s.y + s.h / 2;
        const prx = s.w / 2;
        const pry = s.h / 2;
        for (let i = 0; i < sides; i++) {
          const angle = (Math.PI / 2) * -1 + (i * 2 * Math.PI) / sides;
          pts.push(`${pcx + prx * Math.cos(angle)},${pcy + pry * Math.sin(angle)}`);
        }
        return (
          <g key={s.id}>
            <polygon points={pts.join(" ")} {...base} />
            {isSelected && (
              <rect
                x={s.x - 2}
                y={s.y - 2}
                width={s.w + 4}
                height={s.h + 4}
                fill="none"
                stroke="#729bf0"
                strokeWidth={1.5}
                strokeDasharray="4 3"
              />
            )}
            {s.label && (
              <text
                x={pcx}
                y={pcy}
                textAnchor="middle"
                dominantBaseline="central"
                fill={ink(s.stroke)}
                fontSize={s.fontSize}
                style={{ pointerEvents: "none" }}
              >
                {s.label}
              </text>
            )}
          </g>
        );
      }
      case "star": {
        const scx = s.x + s.w / 2;
        const scy = s.y + s.h / 2;
        const outerR = Math.min(s.w, s.h) / 2;
        const innerR = outerR * 0.4;
        const spts: string[] = [];
        for (let i = 0; i < 10; i++) {
          const angle = (Math.PI / 2) * -1 + (i * Math.PI) / 5;
          const r = i % 2 === 0 ? outerR : innerR;
          spts.push(`${scx + r * Math.cos(angle)},${scy + r * Math.sin(angle)}`);
        }
        return (
          <g key={s.id}>
            <polygon points={spts.join(" ")} {...base} />
            {isSelected && (
              <rect
                x={s.x - 2}
                y={s.y - 2}
                width={s.w + 4}
                height={s.h + 4}
                fill="none"
                stroke="#729bf0"
                strokeWidth={1.5}
                strokeDasharray="4 3"
              />
            )}
            {s.label && (
              <text
                x={scx}
                y={scy}
                textAnchor="middle"
                dominantBaseline="central"
                fill={ink(s.stroke)}
                fontSize={s.fontSize}
                style={{ pointerEvents: "none" }}
              >
                {s.label}
              </text>
            )}
          </g>
        );
      }
      case "cloud": {
        const ccx = s.x + s.w / 2;
        const ccy = s.y + s.h / 2;
        const crx = s.w / 2;
        const cry = s.h / 2;
        const cd = [
          `M ${ccx - crx * 0.5} ${ccy + cry * 0.8}`,
          `A ${crx * 0.35} ${cry * 0.35} 0 0 0 ${ccx - crx * 0.5 - 0.01} ${ccy + cry * 0.8}`,
          `A ${crx * 0.3} ${cry * 0.3} 0 0 1 ${ccx + crx * 0.25} ${ccy - cry * 0.25}`,
          `A ${crx * 0.35} ${cry * 0.35} 0 0 1 ${ccx + crx * 0.5} ${ccy - cry * 0.1}`,
          `A ${crx * 0.3} ${cry * 0.3} 0 0 1 ${ccx - crx * 0.2} ${ccy + cry * 0.6}`,
          "Z",
        ].join(" ");
        return (
          <g key={s.id}>
            <path d={cd} {...base} />
            {isSelected && (
              <rect
                x={s.x - 2}
                y={s.y - 2}
                width={s.w + 4}
                height={s.h + 4}
                fill="none"
                stroke="#729bf0"
                strokeWidth={1.5}
                strokeDasharray="4 3"
              />
            )}
            {s.label && (
              <text
                x={ccx}
                y={ccy}
                textAnchor="middle"
                dominantBaseline="central"
                fill={ink(s.stroke)}
                fontSize={s.fontSize}
                style={{ pointerEvents: "none" }}
              >
                {s.label}
              </text>
            )}
          </g>
        );
      }
      case "trapezium": {
        const skew = s.w * 0.15;
        const tpts = [
          `${s.x + skew},${s.y}`,
          `${s.x + s.w - skew},${s.y}`,
          `${s.x + s.w},${s.y + s.h}`,
          `${s.x},${s.y + s.h}`,
        ].join(" ");
        return (
          <g key={s.id}>
            <polygon points={tpts} {...base} />
            {isSelected && (
              <rect
                x={s.x - 2}
                y={s.y - 2}
                width={s.w + 4}
                height={s.h + 4}
                fill="none"
                stroke="#729bf0"
                strokeWidth={1.5}
                strokeDasharray="4 3"
              />
            )}
            {s.label && (
              <text
                x={s.x + s.w / 2}
                y={s.y + s.h / 2}
                textAnchor="middle"
                dominantBaseline="central"
                fill={ink(s.stroke)}
                fontSize={s.fontSize}
                style={{ pointerEvents: "none" }}
              >
                {s.label}
              </text>
            )}
          </g>
        );
      }
      case "axes": {
        return (
          <g key={s.id} {...base} fill="none">
            <defs>
              <marker
                id={`axes-arrow-${s.id}`}
                markerWidth="10"
                markerHeight="10"
                refX="9"
                refY="3"
                orient="auto"
                markerUnits="strokeWidth"
              >
                <path d="M0,0 L0,6 L9,3 z" fill={ink(s.stroke)} />
              </marker>
            </defs>
            <path
              d={`M ${s.x} ${s.y + s.h} L ${s.x + s.w} ${s.y + s.h}`}
              markerEnd={`url(#axes-arrow-${s.id})`}
              stroke={ink(s.stroke)}
              strokeWidth={s.strokeWidth}
            />
            <path
              d={`M ${s.x} ${s.y + s.h} L ${s.x} ${s.y}`}
              markerEnd={`url(#axes-arrow-${s.id})`}
              stroke={ink(s.stroke)}
              strokeWidth={s.strokeWidth}
            />
            <text
              x={s.x + s.w + 8}
              y={s.y + s.h}
              fill={ink(s.stroke)}
              fontSize={12}
              dominantBaseline="central"
            >
              x
            </text>
            <text
              x={s.x}
              y={s.y - 8}
              fill={ink(s.stroke)}
              fontSize={12}
              textAnchor="middle"
            >
              y
            </text>
            {isSelected && (
              <rect
                x={s.x - 2}
                y={s.y - 2}
                width={s.w + 4}
                height={s.h + 4}
                fill="none"
                stroke="#729bf0"
                strokeWidth={1.5}
                strokeDasharray="4 3"
              />
            )}
          </g>
        );
      }
    }
  }

  // -- grid pattern (covers visible area) --
  function renderGrid() {
    if (!showGrid) return null;
    const lines: ReactElement[] = [];
    const startX = Math.floor(viewBox.x / GRID_SIZE) * GRID_SIZE;
    const startY = Math.floor(viewBox.y / GRID_SIZE) * GRID_SIZE;
    const endX = viewBox.x + viewBox.w;
    const endY = viewBox.y + viewBox.h;
    const xCount = Math.ceil((endX - startX) / GRID_SIZE);
    const yCount = Math.ceil((endY - startY) / GRID_SIZE);
    const step = GRID_SIZE * Math.max(1, Math.ceil(Math.max(xCount, yCount) / 100));
    for (let x = startX; x <= endX; x += step) {
      lines.push(
        <line
          key={`gv${x}`}
          x1={x}
          y1={startY}
          x2={x}
          y2={endY}
          stroke="var(--tikz-grid)"
          strokeWidth={0.5}
        />,
      );
    }
    for (let y = startY; y <= endY; y += step) {
      lines.push(
        <line
          key={`gh${y}`}
          x1={startX}
          y1={y}
          x2={endX}
          y2={y}
          stroke="var(--tikz-grid)"
          strokeWidth={0.5}
        />,
      );
    }
    return <g className="tikz-grid">{lines}</g>;
  }

  // -- tool buttons --
  const tools: { id: ToolType; icon: ReactElement; label: string; key: string }[] = [
    { id: "select", icon: <MousePointer2 size={16} />, label: "Select", key: "V" },
    { id: "pan", icon: <Hand size={16} />, label: "Pan", key: "H" },
    { id: "rect", icon: <Square size={16} />, label: "Rectangle", key: "R" },
    { id: "circle", icon: <Circle size={16} />, label: "Circle", key: "C" },
    { id: "ellipse", icon: <MoveHorizontal size={16} />, label: "Ellipse", key: "E" },
    {
      id: "parallelogram",
      icon: <Hexagon size={16} />,
      label: "Parallelogram",
      key: "",
    },
    { id: "cylinder", icon: <Database size={16} />, label: "Cylinder", key: "" },
    { id: "line", icon: <Minus size={16} />, label: "Line", key: "L" },
    { id: "arrow", icon: <ArrowRight size={16} />, label: "Arrow", key: "A" },
    { id: "text", icon: <Type size={16} />, label: "Text", key: "T" },
    { id: "diamond", icon: <Diamond size={16} />, label: "Diamond", key: "D" },
    { id: "triangle", icon: <Triangle size={16} />, label: "Triangle", key: "" },
    { id: "freehand", icon: <Pen size={16} />, label: "Freehand", key: "P" },
    { id: "pentagon", icon: <Pentagon size={16} />, label: "Pentagon", key: "" },
    { id: "hexagon", icon: <Hexagon size={16} />, label: "Hexagon", key: "" },
    { id: "star", icon: <Star size={16} />, label: "Star", key: "" },
    { id: "cloud", icon: <Cloud size={16} />, label: "Cloud", key: "" },
    { id: "trapezium", icon: <CornerUpRight size={16} />, label: "Trapezium", key: "" },
    { id: "grid", icon: <Grid size={16} />, label: "Grid", key: "G" },
    { id: "axes", icon: <CornerUpRight size={16} />, label: "Axes", key: "X" },
  ];

  // The tools used most stay on the bar; the rest live in "More shapes".
  const primaryToolIds: ToolType[] = [
    "select",
    "pan",
    "rect",
    "circle",
    "line",
    "arrow",
    "text",
    "freehand",
  ];
  const primaryTools = tools.filter((t) => primaryToolIds.includes(t.id));
  const moreTools = tools.filter((t) => !primaryToolIds.includes(t.id));
  const activeMoreTool = moreTools.find((t) => t.id === tool);

  // -- selected shape for property editing --
  const selectedShape = shapes.find((s) => s.id === selected);
  const contextShapeIndex = contextMenu
    ? shapes.findIndex((shape) => shape.id === contextMenu.shapeId)
    : -1;

  const updateSelected = useCallback(
    (updates: Partial<DrawShape>) => {
      if (!selected) return;
      const next = shapesRef.current.map((s) =>
        s.id === selected ? { ...s, ...updates } : s,
      );
      setShapes(next);
      pushHistory(next);
    },
    [pushHistory, selected, setShapes],
  );

  const moveShapeLayer = useCallback(
    (shapeId: string, action: LayerAction) => {
      const currentShapes = shapesRef.current;
      const index = currentShapes.findIndex((shape) => shape.id === shapeId);
      if (index < 0) return;

      let nextIndex = index;
      if (action === "front") {
        nextIndex = currentShapes.length - 1;
      } else if (action === "forward") {
        nextIndex = Math.min(currentShapes.length - 1, index + 1);
      } else if (action === "backward") {
        nextIndex = Math.max(0, index - 1);
      } else {
        nextIndex = 0;
      }

      if (nextIndex === index) {
        setContextMenu(null);
        return;
      }

      const next = [...currentShapes];
      const [shape] = next.splice(index, 1);
      next.splice(nextIndex, 0, shape);
      setShapes(next);
      pushHistory(next);
      setSelected(shapeId);
      setContextMenu(null);
    },
    [pushHistory, setShapes],
  );

  const activeStroke = selectedShape?.stroke ?? stroke;
  const activeFill = selectedShape?.fill ?? fill;
  const activeStrokeWidth = selectedShape?.strokeWidth ?? strokeWidth;
  const activeDashed = selectedShape?.dashed ?? dashed;

  const applyStroke = (value: string) => {
    if (selectedShape) {
      updateSelected({ stroke: value });
      return;
    }
    setStroke(value);
  };

  const applyFill = (value: string) => {
    if (selectedShape) {
      updateSelected({ fill: value });
      return;
    }
    setFill(value);
  };

  const applyStrokeWidth = (value: number) => {
    if (selectedShape) {
      updateSelected({ strokeWidth: value });
      return;
    }
    setStrokeWidth(value);
  };

  const applyDashed = (value: boolean) => {
    if (selectedShape) {
      updateSelected({ dashed: value });
      return;
    }
    setDashed(value);
  };

  return (
    <div
      className="tikz-canvas-root"
      ref={rootRef}
      tabIndex={-1}
      onPaste={handlePaste}
      onMouseUp={focusForPaste}
    >
      {/* ===== LEFT: Drawing Area ===== */}
      <div className="tikz-draw-area">
        {/* Toolbar */}
        <div className="tikz-toolbar tikz-toolbar-single" ref={toolbarRef}>
          <div className="tikz-toolbar-tools" data-tour-id="drawing-shapes">
            {primaryTools.map((t) => (
              <button
                key={t.id}
                className={`tikz-tool-btn ${tool === t.id ? "active" : ""}`}
                onClick={() => setTool(t.id)}
                aria-label={t.label}
                aria-pressed={tool === t.id}
                data-tip={t.key ? `${t.label} · ${t.key}` : t.label}
              >
                {t.icon}
              </button>
            ))}
            <div className="tikz-menu-anchor">
              <button
                className={`tikz-tool-btn tikz-more-btn ${
                  activeMoreTool ? "active" : ""
                } ${openMenu === "shapes" ? "open" : ""}`}
                onClick={() => setOpenMenu(openMenu === "shapes" ? null : "shapes")}
                aria-label="More shapes"
                aria-haspopup="menu"
                aria-expanded={openMenu === "shapes"}
                data-tip={
                  activeMoreTool
                    ? `More shapes · ${activeMoreTool.label}`
                    : "More shapes"
                }
              >
                {activeMoreTool?.icon ?? <Shapes size={16} />}
                <ChevronDown size={11} className="tikz-more-caret" />
              </button>
              {openMenu === "shapes" ? (
                <div
                  className="tikz-popover tikz-shape-menu"
                  role="menu"
                  aria-label="More shapes"
                >
                  {moreTools.map((t) => (
                    <button
                      key={t.id}
                      role="menuitem"
                      className={`tikz-shape-item ${tool === t.id ? "active" : ""}`}
                      onClick={() => {
                        setTool(t.id);
                        setOpenMenu(null);
                      }}
                      aria-label={t.label}
                    >
                      {t.icon}
                      <span>{t.label}</span>
                      {t.key ? <kbd>{t.key}</kbd> : null}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          </div>

          <div className="tikz-toolbar-divider" />

          <div className="tikz-menu-anchor">
            <button
              className={`tikz-tool-btn tikz-color-btn ${openMenu === "stroke" ? "open" : ""}`}
              onClick={() => setOpenMenu(openMenu === "stroke" ? null : "stroke")}
              aria-label="Stroke color"
              data-tour-id="drawing-color"
              aria-haspopup="true"
              aria-expanded={openMenu === "stroke"}
              data-tip="Stroke color"
            >
              <span
                className="tikz-stroke-preview"
                style={{ borderColor: activeStroke }}
              />
            </button>
            {openMenu === "stroke" ? (
              <div className="tikz-popover tikz-palette" aria-label="Stroke colors">
                {COLORS.map((c) => (
                  <button
                    key={`s-${c}`}
                    className={`tikz-color-swatch ${activeStroke === c ? "active" : ""}`}
                    style={{ background: c }}
                    onClick={() => {
                      applyStroke(c);
                      setOpenMenu(null);
                    }}
                    aria-label={`Stroke ${c}`}
                    title={c}
                  />
                ))}
              </div>
            ) : null}
          </div>

          <div className="tikz-menu-anchor">
            <button
              className={`tikz-tool-btn tikz-color-btn ${openMenu === "fill" ? "open" : ""}`}
              onClick={() => setOpenMenu(openMenu === "fill" ? null : "fill")}
              aria-label="Fill color"
              aria-haspopup="true"
              aria-expanded={openMenu === "fill"}
              data-tip={activeFill === "none" ? "Fill color · none" : "Fill color"}
            >
              <span
                className={`tikz-fill-preview ${activeFill === "none" ? "none" : ""}`}
                style={activeFill === "none" ? undefined : { background: activeFill }}
              />
            </button>
            {openMenu === "fill" ? (
              <div className="tikz-popover tikz-palette" aria-label="Fill colors">
                <button
                  className={`tikz-color-swatch tikz-no-fill ${activeFill === "none" ? "active" : ""}`}
                  onClick={() => {
                    applyFill("none");
                    setOpenMenu(null);
                  }}
                  aria-label="No fill"
                  title="No fill"
                >
                  <Eraser size={10} />
                </button>
                {COLORS.map((c) => (
                  <button
                    key={`f-${c}`}
                    className={`tikz-color-swatch ${activeFill === c ? "active" : ""}`}
                    style={{ background: c }}
                    onClick={() => {
                      applyFill(c);
                      setOpenMenu(null);
                    }}
                    aria-label={`Fill ${c}`}
                    title={c}
                  />
                ))}
              </div>
            ) : null}
          </div>

          <div className="tikz-menu-anchor">
            <button
              className={`tikz-tool-btn tikz-width-btn ${openMenu === "width" ? "open" : ""}`}
              onClick={() => setOpenMenu(openMenu === "width" ? null : "width")}
              aria-label="Line width"
              aria-haspopup="true"
              aria-expanded={openMenu === "width"}
              data-tip="Line width"
            >
              <span
                className="tikz-width-preview"
                style={{ height: Math.max(1, activeStrokeWidth) }}
              />
              <span className="tikz-width-value">{activeStrokeWidth}</span>
            </button>
            {openMenu === "width" ? (
              <div className="tikz-popover tikz-width-popover">
                <input
                  type="range"
                  min="0.5"
                  max="5"
                  step="0.5"
                  value={activeStrokeWidth}
                  aria-label="Line width"
                  onChange={(e) => applyStrokeWidth(Number(e.target.value))}
                />
                <span className="tikz-prop-value">{activeStrokeWidth}px</span>
              </div>
            ) : null}
          </div>

          <button
            className={`tikz-tool-btn ${activeDashed ? "active" : ""}`}
            onClick={() => applyDashed(!activeDashed)}
            aria-label="Dashed"
            aria-pressed={activeDashed}
            data-tip="Dashed line"
          >
            <SquareDashed size={16} />
          </button>

          <div className="tikz-toolbar-divider" />

          <button
            className={`tikz-tool-btn ${snapEnabled ? "active" : ""}`}
            onClick={() => setSnapEnabled(!snapEnabled)}
            aria-label="Snap"
            aria-pressed={snapEnabled}
            data-tip="Snap to grid"
          >
            <Magnet size={16} />
          </button>
          <button
            className={`tikz-tool-btn ${showGrid ? "active" : ""}`}
            onClick={() => setShowGrid(!showGrid)}
            aria-label="Show grid"
            aria-pressed={showGrid}
            data-tip="Show grid"
          >
            <Grid3x3 size={16} />
          </button>

          <div className="tikz-toolbar-divider" />

          <div className="tikz-toolbar-actions">
            <button
              className="tikz-action-btn"
              onClick={undo}
              disabled={historyIndex <= 0}
              aria-label="Undo"
              data-tip={`Undo · ${isMac ? "⌘Z" : "Ctrl+Z"}`}
            >
              <Undo2 size={15} />
            </button>
            <button
              className="tikz-action-btn"
              onClick={redo}
              disabled={historyIndex >= history.length - 1}
              aria-label="Redo"
              data-tip={`Redo · ${isMac ? "⇧⌘Z" : "Ctrl+Shift+Z"}`}
            >
              <Redo2 size={15} />
            </button>
            <button
              className="tikz-action-btn tikz-delete-btn"
              onClick={handleDeleteSelected}
              disabled={!selected}
              aria-label="Delete selected"
              data-tip="Delete selected · Del"
            >
              <Trash2 size={15} />
            </button>
            <button
              className="tikz-action-btn tikz-clear-btn"
              onClick={handleClear}
              aria-label="Clear canvas"
              data-tip="Clear canvas"
            >
              <Eraser size={15} />
            </button>
          </div>
        </div>

        {/* SVG Canvas */}
        <div
          className="tikz-svg-container"
          data-tour-id="drawing-page"
          data-detail-tour={
            shapes.length && !drawing && !textPrompt ? "tools-drawing" : undefined
          }
        >
          <svg
            ref={svgRef}
            className="tikz-svg"
            tabIndex={0}
            role="application"
            aria-label={`Drawing, ${shapes.length} shape${shapes.length === 1 ? "" : "s"}`}
            aria-describedby="tikz-keys"
            onKeyDown={handlePageKey}
            width={1200}
            height={800}
            viewBox={`${viewBox.x} ${viewBox.y} ${viewBox.w} ${viewBox.h}`}
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            onMouseLeave={handleMouseUp}
            onContextMenu={handleContextMenu}
            style={{
              cursor:
                tool === "select"
                  ? "default"
                  : tool === "pan"
                    ? isPanning
                      ? "grabbing"
                      : "grab"
                    : tool === "text"
                      ? "text"
                      : "crosshair",
            }}
          >
            {/* Open-world background */}
            <rect
              x={viewBox.x}
              y={viewBox.y}
              width={viewBox.w}
              height={viewBox.h}
              fill="var(--tikz-paper)"
            />
            {/* Document area outline & dimension label */}
            <rect
              x={0}
              y={0}
              width={canvasSize.width}
              height={canvasSize.height}
              fill="none"
              stroke="var(--tikz-outline)"
              strokeWidth={1}
            />
            <text
              x={canvasSize.width}
              y={canvasSize.height}
              fill="var(--text-muted)"
              fontSize={10}
              textAnchor="end"
              dominantBaseline="auto"
              dx={-4}
              dy={-4}
              style={{ pointerEvents: "none" }}
            >
              {canvasSize.width} × {canvasSize.height} px (
              {(canvasSize.width * 0.02).toFixed(1)}×
              {(canvasSize.height * 0.02).toFixed(1)} cm)
            </text>
            {renderGrid()}
            {shapes.map(renderShape)}
          </svg>
          <p id="tikz-keys" className="sr-only">
            Pick a tool, then press Enter here to add it. N goes to the next shape. The
            arrows move it, with Shift they resize it, and with Option or Alt they do so
            little by little. Delete removes it.
          </p>
          <p className="sr-only" role="status">
            {selectedShape
              ? `${shapes.indexOf(selectedShape) + 1} of ${shapes.length}: ${inWords(selectedShape)}`
              : ""}
          </p>
          {render ? renderLatexPreview() : null}
          {contextMenu && (
            <div
              className="tikz-context-menu"
              style={{ left: contextMenu.x, top: contextMenu.y }}
              role="menu"
              aria-label="Shape order"
              onMouseDown={(event) => event.stopPropagation()}
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => moveShapeLayer(contextMenu.shapeId, "front")}
                disabled={contextShapeIndex >= shapes.length - 1}
              >
                <BringToFront size={14} />
                <span>Bring to front</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => moveShapeLayer(contextMenu.shapeId, "forward")}
                disabled={contextShapeIndex >= shapes.length - 1}
              >
                <ArrowUp size={14} />
                <span>Bring forward</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => moveShapeLayer(contextMenu.shapeId, "backward")}
                disabled={contextShapeIndex <= 0}
              >
                <ArrowDown size={14} />
                <span>Send backward</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => moveShapeLayer(contextMenu.shapeId, "back")}
                disabled={contextShapeIndex <= 0}
              >
                <SendToBack size={14} />
                <span>Send to back</span>
              </button>
            </div>
          )}
        </div>

        {/* Text prompt (replaces window.prompt which is blocked in sandboxed Electron) */}
        {textPrompt && (
          <div className="tikz-text-prompt">
            <span className="tikz-prop-label">Enter text:</span>
            <input
              ref={textInputRef}
              className="tikz-text-prompt-input"
              type="text"
              placeholder="Text…"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  const label = e.currentTarget.value.trim();
                  if (label) {
                    commitShape([
                      ...shapesRef.current,
                      {
                        ...defaultShape("text"),
                        x: textPrompt.x,
                        y: textPrompt.y,
                        label,
                        stroke,
                        fontSize: DEFAULT_FONT_SIZE,
                      },
                    ]);
                    setTextPrompt(null);
                    setSelected(null);
                    svgRef.current?.focus();
                  }
                }
                if (e.key === "Escape") {
                  setTextPrompt(null);
                }
              }}
              onBlur={() => setTextPrompt(null)}
            />
          </div>
        )}
      </div>

      <CodePanelHandle />

      {/* ===== RIGHT: Code Panel ===== */}
      <div className="tikz-code-panel">
        <div className="tikz-code-header" role="toolbar" aria-label="Generated code">
          <span className="tikz-code-icon" data-tip="Generated TikZ code">
            T<sub>i</sub>
            <em>k</em>Z
          </span>
          <div className="tikz-code-tabs" role="group" aria-label="Code view">
            <button
              className={`tikz-code-tab ${codeMode === "tikz" ? "active" : ""}`}
              onClick={() => switchCodeMode("tikz")}
              aria-label="TikZ only"
              aria-pressed={codeMode === "tikz"}
              data-tip="TikZ only"
            >
              <Code size={14} />
            </button>
            <button
              className={`tikz-code-tab ${codeMode === "full" ? "active" : ""}`}
              onClick={() => switchCodeMode("full")}
              aria-label="Full document"
              aria-pressed={codeMode === "full"}
              data-tip="Full document"
            >
              <FileText size={14} />
            </button>
          </div>
          <div className="tikz-code-actions">
            <button
              className="tikz-code-action-btn"
              onClick={() => void handleCopy()}
              aria-label={copied ? "Copied" : "Copy to clipboard"}
              data-tip={copied ? "Copied!" : "Copy to clipboard"}
            >
              {copied ? <Check size={14} /> : <Copy size={14} />}
            </button>
            <button
              className="tikz-code-action-btn"
              onClick={handleDownload}
              aria-label="Download .tex file"
              data-tip="Download .tex file"
            >
              <Download size={14} />
            </button>
            {onInsertCode && (
              <button
                className="tikz-code-action-btn tikz-insert-btn"
                onClick={() => onInsertCode(editableCode)}
                aria-label="Insert into editor"
                data-tour-id="tools-insert"
                data-tip="Insert into editor"
              >
                <Plus size={14} />
              </button>
            )}
            <button
              className="tikz-code-action-btn tikz-apply-btn"
              onClick={() => void handleApplyCode()}
              aria-label="Run: render the code with LaTeX"
              data-tour-id="drawing-run"
              data-tip="Run: render the code with LaTeX"
              disabled={render?.status === "running"}
            >
              <Play size={14} />
            </button>
          </div>
        </div>
        <div className="tikz-code-body">
          {parseError && <div className="tikz-parse-error">{parseError}</div>}
          <textarea
            ref={codeTextareaRef}
            className="tikz-code-textarea"
            aria-label="TikZ code"
            value={editableCode}
            onChange={(e) => {
              manualEditRef.current = true;
              setEditableCode(e.target.value);
              setParseError(null);
            }}
            spellCheck={false}
            wrap="off"
          />
        </div>
        <div className="tikz-code-footer">
          <span>
            {shapes.length} shape{shapes.length !== 1 ? "s" : ""}
          </span>
          <span>
            Canvas: {canvasSize.width}×{canvasSize.height}px (
            {(canvasSize.width * 0.02).toFixed(1)}×
            {(canvasSize.height * 0.02).toFixed(1)}cm)
          </span>
          <select
            className="tikz-canvas-preset"
            value={`${canvasSize.width}x${canvasSize.height}`}
            onChange={(e) => {
              const [w, h] = e.target.value.split("x").map(Number);
              setCanvasSize({ width: w, height: h });
            }}
            title="Canvas dimensions preset"
            aria-label="Page size"
          >
            {CANVAS_PRESETS.map((p) => (
              <option key={`${p.width}x${p.height}`} value={`${p.width}x${p.height}`}>
                {p.label}
              </option>
            ))}
          </select>
          <span className="tikz-zoom-controls">
            <button
              className="tikz-zoom-btn"
              onClick={() => {
                const newW = Math.max(60, viewBox.w * (1 / 1.1));
                const newH = newW * (800 / 1200);
                const cx = viewBox.x + viewBox.w / 2;
                const cy = viewBox.y + viewBox.h / 2;
                const next = { x: cx - newW / 2, y: cy - newH / 2, w: newW, h: newH };
                setViewBox(next);
                viewBoxRef.current = next;
              }}
              title="Zoom in"
            >
              <ZoomIn size={11} />
            </button>
            <span className="tikz-zoom-label">{zoomPercent}%</span>
            <button
              className="tikz-zoom-btn"
              onClick={() => {
                const newW = Math.min(24000, viewBox.w * 1.1);
                const newH = newW * (800 / 1200);
                const cx = viewBox.x + viewBox.w / 2;
                const cy = viewBox.y + viewBox.h / 2;
                const next = { x: cx - newW / 2, y: cy - newH / 2, w: newW, h: newH };
                setViewBox(next);
                viewBoxRef.current = next;
              }}
              title="Zoom out"
            >
              <ZoomOut size={11} />
            </button>
            <button
              className="tikz-zoom-btn"
              onClick={() => {
                const next = { x: 0, y: 0, w: 1200, h: 800 };
                setViewBox(next);
                viewBoxRef.current = next;
              }}
              title="Reset zoom/pan (100%)"
              aria-label="Reset zoom and pan"
            >
              &bull;
            </button>
          </span>
        </div>
      </div>
    </div>
  );
}
