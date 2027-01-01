import { NumberField } from "./components/NumberField";
import { useState, useMemo, useRef, useEffect } from "react";
import type { ClipboardEvent, KeyboardEvent, MouseEvent } from "react";
import { CodePanelHandle } from "./components/CodePanelHandle";
import "./canvasTools.css";
import "./components/switch.css";
import "./TableCanvas.css";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDownAZ,
  ArrowUpAZ,
  Bold,
  Copy,
  Eraser,
  Italic,
  Plus,
  Redo2,
  RotateCcw,
  SquareSplitHorizontal,
  TableCellsMerge,
  Undo2,
  ArrowLeftRight,
  X,
} from "lucide-react";
import {
  ColumnAlign,
  TableBorderStyle,
  generateTableCode,
  mergeAt,
  requiredTablePackages,
} from "./tableGenerator";
import {
  type CellRange,
  type TableState,
  clearRange,
  deleteColumn,
  deleteRow,
  emptyTable,
  expandToMerges,
  inRange,
  insertColumn,
  insertRow,
  isSingleMerge,
  mergeRange,
  pasteBlock,
  rangeFrom,
  rangeSize,
  rangeToTsv,
  resizeTable,
  sortBlocker,
  sortByColumn,
  styleOf,
  toggleStyle,
  transposeTable,
  unmergeRange,
} from "./tableModel";

export interface TableCanvasProps {
  onInsertCode?: (code: string) => void;
}

const MAX_ROWS = 100;
const MAX_COLS = 26;
const MAX_HISTORY = 200;

/** The words in the small pictures of a table. */
const textLines = "M8 8h6M19 8h6M30 8h6M8 16h6M19 16h6M30 16h6M8 24h6M19 24h6M30 24h6";

const BORDER_STYLES: {
  value: TableBorderStyle;
  label: string;
  title: string;
  /** Its lines, in a picture of 44 by 32. */
  lines: string;
}[] = [
  {
    value: "grid",
    label: "Grid",
    title: "Every cell boxed (\\hline + |)",
    lines: "M5 4h34v24H5zM5 12h34M5 20h34M16.5 4v24M27.5 4v24",
  },
  {
    value: "booktabs",
    label: "Booktabs",
    title: "Professional rules — needs \\usepackage{booktabs}",
    lines: "M4 3.5h36M4 4.5h36M4 12h36M4 27.5h36M4 28.5h36",
  },
  {
    value: "header",
    label: "Rules",
    title: "Horizontal rules around the header only",
    lines: "M4 4h36M4 12h36",
  },
  { value: "none", label: "None", title: "No rules at all", lines: "" },
];

const ALIGN_ICONS = { l: AlignLeft, c: AlignCenter, r: AlignRight } as const;
const NEXT_ALIGN: Record<ColumnAlign, ColumnAlign> = { l: "c", c: "r", r: "l" };
const ALIGN_NAMES: Record<ColumnAlign, string> = { l: "left", c: "center", r: "right" };

const columnName = (index: number) => String.fromCharCode(65 + index);
const isMac = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform);
const mod = isMac ? "⌘" : "Ctrl+";

export default function TableCanvas({ onInsertCode }: TableCanvasProps) {
  const [table, setTableState] = useState<TableState>(() => emptyTable(3, 3));
  const [borders, setBorders] = useState<TableBorderStyle>("grid");
  const [headerRow, setHeaderRow] = useState(true);
  const [escape, setEscape] = useState(true);
  const [float, setFloat] = useState(false);
  const [striped, setStriped] = useState(false);
  const [fitWidth, setFitWidth] = useState(false);
  const [caption, setCaption] = useState("");
  const [label, setLabel] = useState("tab:");
  const [copied, setCopied] = useState(false);
  const [focus, setFocus] = useState<[number, number] | null>(null);
  // The selected rectangle: its fixed corner and the corner that moves.
  const [anchor, setAnchor] = useState<[number, number] | null>(null);
  const [head, setHead] = useState<[number, number] | null>(null);
  const dragging = useRef(false);
  const pendingFocus = useRef<[number, number] | null>(null);
  const gridRef = useRef<HTMLTableElement>(null);
  // Undo history. Typing in one cell is a single step.
  const past = useRef<TableState[]>([]);
  const future = useRef<TableState[]>([]);
  const lastEdit = useRef<string | null>(null);
  const [, setHistoryVersion] = useState(0);

  const { cells, align, merges } = table;
  const rows = cells.length;
  const cols = align.length;

  const selection: CellRange | null = useMemo(
    () => (anchor ? expandToMerges(merges, rangeFrom(anchor, head ?? anchor)) : null),
    [anchor, head, merges],
  );
  const multiSelected = selection !== null && rangeSize(selection) > 1;

  const options = {
    cells,
    align,
    borders,
    headerRow,
    escape,
    float,
    caption,
    label,
    merges,
    styles: table.styles,
    striped,
    fitWidth,
  };
  const code = useMemo(
    () => generateTableCode(options),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [table, borders, headerRow, escape, float, caption, label, striped, fitWidth],
  );
  const packages = requiredTablePackages(options);

  /** Applies a change, recording it for undo. */
  const commit = (next: TableState, editKey: string | null = null) => {
    if (next === table) return;
    if (editKey === null || editKey !== lastEdit.current) {
      past.current = [...past.current.slice(-MAX_HISTORY + 1), table];
    }
    lastEdit.current = editKey;
    future.current = [];
    setTableState(next);
    setHistoryVersion((v) => v + 1);
  };

  const undo = () => {
    const previous = past.current.pop();
    if (!previous) return;
    future.current.push(table);
    lastEdit.current = null;
    setTableState(previous);
    setHistoryVersion((v) => v + 1);
  };

  const redo = () => {
    const next = future.current.pop();
    if (!next) return;
    past.current.push(table);
    lastEdit.current = null;
    setTableState(next);
    setHistoryVersion((v) => v + 1);
  };

  // Focus a cell after the render that creates it (e.g. Enter on the last row).
  useEffect(() => {
    if (!pendingFocus.current) return;
    const [r, c] = pendingFocus.current;
    pendingFocus.current = null;
    gridRef.current
      ?.querySelector<HTMLInputElement>(`input[data-cell="${r}-${c}"]`)
      ?.focus();
  });

  useEffect(() => {
    const stopDrag = () => {
      dragging.current = false;
    };
    window.addEventListener("mouseup", stopDrag);
    return () => window.removeEventListener("mouseup", stopDrag);
  }, []);

  const select = (r: number, c: number, extend = false) => {
    if (extend && anchor) {
      setHead([r, c]);
    } else {
      setAnchor([r, c]);
      setHead([r, c]);
    }
  };

  /** Moves to a cell, landing on the top-left of a merged block. */
  const focusCell = (r: number, c: number, extend = false) => {
    const m = mergeAt(merges, r, c);
    const target: [number, number] = m && !extend ? [m.r, m.c] : [r, c];
    pendingFocus.current = extend ? null : target;
    setFocus(target);
    select(target[0], target[1], extend);
  };

  const run = (next: TableState) => commit(next);

  const resize = (nextRows: number, nextCols: number) => {
    const r = Math.min(Math.max(nextRows, 1), MAX_ROWS);
    const c = Math.min(Math.max(nextCols, 1), MAX_COLS);
    run(resizeTable(table, r, c));
  };

  const reset = () => {
    run(emptyTable(3, 3));
    setAnchor(null);
    setHead(null);
  };

  const cellRange = selection ?? (focus ? rangeFrom(focus) : null);
  const merge = () => selection && run(mergeRange(table, selection));
  const unmerge = () => selection && run(unmergeRange(table, selection));
  const style = (key: "bold" | "italic") =>
    cellRange && run(toggleStyle(table, cellRange, key));
  const sortColumn = focus?.[1] ?? selection?.c1 ?? 0;
  const blocker = sortBlocker(table, headerRow);
  const sort = (direction: "asc" | "desc") =>
    run(sortByColumn(table, sortColumn, direction, headerRow));
  const transpose = () => {
    if (rows > MAX_COLS) return;
    run(transposeTable(table));
    setAnchor(null);
    setHead(null);
  };
  const hasMergeInSelection =
    selection !== null &&
    merges.some(
      (m) =>
        m.r <= selection.r2 &&
        m.r + m.rows - 1 >= selection.r1 &&
        m.c <= selection.c2 &&
        m.c + m.cols - 1 >= selection.c1,
    );

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>, r: number, c: number) => {
    const input = e.currentTarget;
    const command = e.metaKey || e.ctrlKey;
    const key = e.key.toLowerCase();

    if (command && key === "z") {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
      return;
    }
    if (command && key === "y") {
      e.preventDefault();
      redo();
      return;
    }
    if (command && (key === "b" || key === "i")) {
      e.preventDefault();
      style(key === "b" ? "bold" : "italic");
      return;
    }
    if (multiSelected && command && (key === "c" || key === "x")) {
      e.preventDefault();
      void navigator.clipboard?.writeText(rangeToTsv(table, selection!));
      if (key === "x") run(clearRange(table, selection!));
      return;
    }
    if (multiSelected && (e.key === "Delete" || e.key === "Backspace")) {
      e.preventDefault();
      run(clearRange(table, selection!));
      return;
    }

    const m = mergeAt(merges, r, c);
    const bottom = m ? m.r + m.rows - 1 : r;
    const right = m ? m.c + m.cols - 1 : c;
    const [hr, hc] = head ?? [r, c];

    if (e.shiftKey && e.key.startsWith("Arrow")) {
      // Shift+arrows grow the selection, like a spreadsheet.
      e.preventDefault();
      const next: [number, number] =
        e.key === "ArrowUp"
          ? [Math.max(hr - 1, 0), hc]
          : e.key === "ArrowDown"
            ? [Math.min(hr + 1, rows - 1), hc]
            : e.key === "ArrowLeft"
              ? [hr, Math.max(hc - 1, 0)]
              : [hr, Math.min(hc + 1, cols - 1)];
      if (!anchor) setAnchor([r, c]);
      setHead(next);
      return;
    }

    if (e.key === "Enter" || (e.key === "ArrowDown" && !e.altKey)) {
      e.preventDefault();
      const next = e.shiftKey ? r - 1 : bottom + 1;
      if (next >= rows && e.key === "Enter") {
        if (rows >= MAX_ROWS) return;
        run(insertRow(table, rows));
      }
      if (next >= 0 && (next < rows || e.key === "Enter")) focusCell(next, c);
    } else if (e.key === "ArrowUp" && r > 0) {
      e.preventDefault();
      focusCell(r - 1, c);
    } else if (
      e.key === "ArrowLeft" &&
      input.selectionStart === 0 &&
      input.selectionEnd === 0 &&
      c > 0
    ) {
      e.preventDefault();
      focusCell(r, c - 1);
    } else if (
      e.key === "ArrowRight" &&
      input.selectionStart === input.value.length &&
      right < cols - 1
    ) {
      e.preventDefault();
      focusCell(r, right + 1);
    } else if (
      e.key === "Tab" &&
      !e.shiftKey &&
      bottom === rows - 1 &&
      right === cols - 1
    ) {
      e.preventDefault();
      if (rows >= MAX_ROWS) return;
      run(insertRow(table, rows));
      focusCell(rows, 0);
    } else if (e.key === "Escape" && multiSelected) {
      e.preventDefault();
      select(r, c);
    }
  };

  // Paste a block from Excel / Sheets / CSV starting at the focused cell.
  const handlePaste = (e: ClipboardEvent<HTMLInputElement>, r: number, c: number) => {
    const text = e.clipboardData.getData("text/plain");
    if (!/[\t\n]/.test(text.trim())) return;
    e.preventDefault();
    const lines = text.replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n");
    const sep = lines.some((l) => l.includes("\t")) ? "\t" : ",";
    run(
      pasteBlock(
        table,
        r,
        c,
        lines.map((l) => l.split(sep)),
        MAX_ROWS,
        MAX_COLS,
      ),
    );
  };

  const handleCopy = async () => {
    await navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const onCellMouseDown = (e: MouseEvent, r: number, c: number) => {
    if (e.button !== 0) return;
    dragging.current = true;
    if (e.shiftKey && anchor) {
      e.preventDefault();
      setHead([r, c]);
      return;
    }
    select(r, c);
  };

  const onCellMouseEnter = (r: number, c: number) => {
    if (dragging.current && anchor) setHead([r, c]);
  };

  const canUndo = past.current.length > 0;
  const canRedo = future.current.length > 0;
  const bold = cellRange ? styleOf(table, cellRange, "bold") : false;
  const italic = cellRange ? styleOf(table, cellRange, "italic") : false;
  const selectionLabel = selection
    ? rangeSize(selection) > 1
      ? `${columnName(selection.c1)}${selection.r1 + 1}:${columnName(selection.c2)}${selection.r2 + 1}`
      : `${columnName(selection.c1)}${selection.r1 + 1}`
    : "";

  const switches = [
    {
      name: "Header row",
      title: "Bold first row, with a rule below it",
      on: headerRow,
      set: setHeaderRow,
    },
    {
      name: "Striped rows",
      title: "Shade every other row — needs \\usepackage[table]{xcolor}",
      on: striped,
      set: setStriped,
    },
    {
      name: "Fit to width",
      title: "Scale the table to the text width — needs \\usepackage{graphicx}",
      on: fitWidth,
      set: setFitWidth,
    },
    {
      name: "Escape text",
      title: "Escape & % $ # _ { } ~ ^ \\ — turn off to write raw LaTeX such as $x^2$",
      on: escape,
      set: setEscape,
    },
    {
      name: "Caption",
      title: "Wrap in a table float with caption and label",
      on: float,
      set: setFloat,
    },
  ];

  return (
    <div className="tikz-canvas-root table-canvas">
      <div className="tikz-draw-area">
        <div
          className="table-format-bar"
          data-tour-id="table-bar"
          role="toolbar"
          aria-label="Table tools"
        >
          <button
            className="table-tool"
            onClick={undo}
            disabled={!canUndo}
            title={`Undo (${mod}Z)`}
            aria-label="Undo"
          >
            <Undo2 size={16} />
          </button>
          <button
            className="table-tool"
            onClick={redo}
            disabled={!canRedo}
            title={`Redo (${isMac ? "⇧⌘Z" : "Ctrl+Y"})`}
            aria-label="Redo"
          >
            <Redo2 size={16} />
          </button>
          <span className="table-tool-divider" />
          <button
            className="table-tool"
            aria-label="Merge cells"
            onClick={merge}
            disabled={
              !multiSelected || (selection !== null && isSingleMerge(merges, selection))
            }
            title="Merge the selected cells into one (\multicolumn / \multirow)"
          >
            <TableCellsMerge size={16} />
          </button>
          <button
            className="table-tool"
            aria-label="Unmerge cells"
            onClick={unmerge}
            disabled={!hasMergeInSelection}
            title="Split merged cells back apart"
          >
            <SquareSplitHorizontal size={16} />
          </button>
          <span className="table-tool-divider" />
          <button
            className={`table-tool ${bold ? "active" : ""}`}
            onClick={() => style("bold")}
            disabled={!cellRange}
            aria-pressed={bold}
            title={`Bold (${mod}B)`}
            aria-label="Bold"
          >
            <Bold size={16} />
          </button>
          <button
            className={`table-tool ${italic ? "active" : ""}`}
            onClick={() => style("italic")}
            disabled={!cellRange}
            aria-pressed={italic}
            title={`Italic (${mod}I)`}
            aria-label="Italic"
          >
            <Italic size={16} />
          </button>
          <button
            className="table-tool"
            onClick={() => cellRange && run(clearRange(table, cellRange))}
            disabled={!cellRange}
            title="Clear the selected cells (Delete)"
            aria-label="Clear cells"
          >
            <Eraser size={16} />
          </button>
          <span className="table-tool-divider" />
          <button
            className="table-tool"
            onClick={() => sort("asc")}
            disabled={Boolean(blocker)}
            title={blocker ?? `Sort rows by column ${columnName(sortColumn)}, A to Z`}
            aria-label="Sort A to Z"
          >
            <ArrowDownAZ size={16} />
          </button>
          <button
            className="table-tool"
            onClick={() => sort("desc")}
            disabled={Boolean(blocker)}
            title={blocker ?? `Sort rows by column ${columnName(sortColumn)}, Z to A`}
            aria-label="Sort Z to A"
          >
            <ArrowUpAZ size={16} />
          </button>
          <button
            className="table-tool"
            onClick={transpose}
            disabled={rows > MAX_COLS}
            title="Swap rows and columns"
            aria-label="Transpose"
          >
            <ArrowLeftRight size={16} />
          </button>
          {selectionLabel ? (
            <span className="table-selection-label" aria-live="polite">
              {selectionLabel}
            </span>
          ) : null}
          <button
            className="table-tool table-reset"
            onClick={reset}
            title="Start again with an empty table"
            aria-label="Reset table"
          >
            <RotateCcw size={16} />
          </button>
        </div>

        <div
          className="table-grid-scroll"
          data-tour-id="table-cells"
          data-detail-tour={
            cells.flat().filter((cell) => cell.trim()).length > 2
              ? "tools-table"
              : undefined
          }
        >
          <div className="table-grid-wrap">
            <table ref={gridRef} className={`table-grid table-grid-${borders}`}>
              <thead>
                <tr>
                  <th className="table-corner" />
                  {align.map((a, c) => {
                    const Icon = ALIGN_ICONS[a];
                    return (
                      <th
                        key={c}
                        className={`table-col-head ${focus?.[1] === c ? "focused" : ""}`}
                      >
                        <span className="table-col-name">{columnName(c)}</span>
                        <button
                          className="table-align-btn"
                          onClick={() =>
                            run({
                              ...table,
                              align: align.map((v, j) => (j === c ? NEXT_ALIGN[v] : v)),
                            })
                          }
                          title={`Aligned ${ALIGN_NAMES[a]} — click to change`}
                        >
                          <Icon size={13} />
                        </button>
                        <button
                          className="table-head-btn"
                          onClick={() => run(insertColumn(table, c + 1))}
                          title="Insert column to the right"
                          disabled={cols >= MAX_COLS}
                        >
                          <Plus size={12} />
                        </button>
                        <button
                          className="table-head-btn table-remove-btn"
                          onClick={() => run(deleteColumn(table, c))}
                          title="Delete column"
                          disabled={cols <= 1}
                        >
                          <X size={12} />
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {cells.map((row, r) => (
                  <tr
                    key={r}
                    className={`${headerRow && r === 0 ? "table-header-row" : ""} ${
                      striped &&
                      r >= (headerRow ? 1 : 0) &&
                      (r - (headerRow ? 1 : 0)) % 2 === 1
                        ? "table-striped-row"
                        : ""
                    }`}
                  >
                    <th
                      className={`table-row-head ${focus?.[0] === r ? "focused" : ""}`}
                    >
                      <span className="table-row-num">{r + 1}</span>
                      <span className="table-row-actions">
                        <button
                          className="table-head-btn"
                          onClick={() =>
                            rows < MAX_ROWS && run(insertRow(table, r + 1))
                          }
                          title="Insert row below"
                          disabled={rows >= MAX_ROWS}
                        >
                          <Plus size={12} />
                        </button>
                        <button
                          className="table-head-btn table-remove-btn"
                          onClick={() => run(deleteRow(table, r))}
                          title="Delete row"
                          disabled={rows <= 1}
                        >
                          <X size={12} />
                        </button>
                      </span>
                    </th>
                    {row.map((cell, c) => {
                      const m = mergeAt(merges, r, c);
                      if (m && (m.r !== r || m.c !== c)) return null;
                      const cellStyle = table.styles[r]?.[c];
                      const selected = selection !== null && inRange(selection, r, c);
                      return (
                        <td
                          key={c}
                          rowSpan={m?.rows}
                          colSpan={m?.cols}
                          className={`${selected && multiSelected ? "selected" : ""} ${
                            m ? "merged" : ""
                          }`}
                          onMouseDown={(e) => onCellMouseDown(e, r, c)}
                          onMouseEnter={() => onCellMouseEnter(r, c)}
                        >
                          <input
                            data-cell={`${r}-${c}`}
                            value={cell}
                            aria-label={`Cell ${columnName(c)}${r + 1}`}
                            style={{
                              textAlign:
                                align[c] === "l"
                                  ? "left"
                                  : align[c] === "r"
                                    ? "right"
                                    : "center",
                              fontWeight: cellStyle?.bold ? 700 : undefined,
                              fontStyle: cellStyle?.italic ? "italic" : undefined,
                            }}
                            placeholder={headerRow && r === 0 ? `Header ${c + 1}` : ""}
                            onChange={(e) =>
                              commit(
                                {
                                  ...table,
                                  cells: cells.map((rowValues, i) =>
                                    i === r
                                      ? rowValues.map((v, j) =>
                                          j === c ? e.target.value : v,
                                        )
                                      : rowValues,
                                  ),
                                },
                                `${r}-${c}`,
                              )
                            }
                            onFocus={() => {
                              setFocus([r, c]);
                              if (!dragging.current && !multiSelected) select(r, c);
                            }}
                            onBlur={() => setFocus(null)}
                            onKeyDown={(e) => handleKeyDown(e, r, c)}
                            onPaste={(e) => handlePaste(e, r, c)}
                            spellCheck={false}
                          />
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
            <button
              className="table-add-col"
              onClick={() => run(insertColumn(table, cols))}
              disabled={cols >= MAX_COLS}
              title="Add column"
              aria-label="Add column"
            >
              <Plus size={14} />
            </button>
          </div>
          <button
            className="table-add-row"
            onClick={() => rows < MAX_ROWS && run(insertRow(table, rows))}
            disabled={rows >= MAX_ROWS}
            title="Add row"
            aria-label="Add row"
          >
            <Plus size={14} />
          </button>
          <p className="table-hint">Paste cells from Excel, Sheets or CSV</p>
        </div>
      </div>

      <CodePanelHandle />
      <div className="tikz-code-panel">
        <section className="table-look" data-tour-id="table-look" aria-label="Look">
          <div className="table-borders" role="radiogroup" aria-label="Lines">
            {BORDER_STYLES.map(({ value, label: name, title, lines }) => (
              <button
                key={value}
                role="radio"
                aria-checked={borders === value}
                title={title}
                onClick={() => setBorders(value)}
              >
                <svg viewBox="0 0 44 32" aria-hidden="true">
                  <path className="table-borders-text" d={textLines} />
                  <path d={lines} />
                </svg>
                {name}
              </button>
            ))}
          </div>
          <div className="table-size">
            <span>Size</span>
            <label>
              Rows
              <NumberField
                min={1}
                max={MAX_ROWS}
                value={rows}
                commitOnLeave
                onCommit={(value) => resize(value, cols)}
              />
            </label>
            <label>
              Columns
              <NumberField
                min={1}
                max={MAX_COLS}
                value={cols}
                commitOnLeave
                onCommit={(value) => resize(rows, value)}
              />
            </label>
          </div>
          {switches.map(({ name, title, on, set }) => (
            <label key={name} className="table-switch" title={title}>
              {name}
              <input
                type="checkbox"
                role="switch"
                className="switch-input"
                checked={on}
                onChange={(e) => set(e.target.checked)}
              />
            </label>
          ))}
          {float ? (
            <div className="table-float-fields">
              <input
                placeholder="Caption"
                aria-label="Caption text"
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
              />
              <input
                className="table-label-input"
                placeholder="tab:label"
                aria-label="Label"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
              />
            </div>
          ) : null}
        </section>
        <div className="tikz-code-header">
          <div className="tikz-code-title">
            <span>LaTeX</span>
          </div>
          <div className="tikz-code-actions">
            <button
              className="tikz-code-action-btn"
              onClick={() => void handleCopy()}
              title="Copy to clipboard"
            >
              <Copy size={13} />
              {copied ? "Copied!" : "Copy"}
            </button>
            {onInsertCode && (
              <button
                className="tikz-code-action-btn tikz-insert-btn"
                onClick={() => onInsertCode(code)}
                title="Insert into editor"
                data-tour-id="tools-insert"
              >
                <Plus size={13} />
                Insert
              </button>
            )}
          </div>
          {packages.length ? (
            <div className="table-code-note">
              Needs{" "}
              {packages.map((line) => (
                <code key={line}>{line}</code>
              ))}
            </div>
          ) : null}
        </div>
        <div className="tikz-code-body">
          <pre className="tikz-code-pre">
            <code>{code}</code>
          </pre>
        </div>
      </div>
    </div>
  );
}
