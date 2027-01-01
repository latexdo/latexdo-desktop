import {
  ImageUp,
  Pencil,
  Puzzle,
  Table2,
  Variable,
  type LucideIcon,
} from "lucide-react";
import { useEffect } from "react";
import { FigureToTikzConverter } from "../../components/FigureToTikzConverter";
import { NotationManager } from "../../components/NotationManager";
import TableCanvas from "../../TableCanvas";
import TikzCanvas from "../../TikzCanvas";
import {
  setToolPage,
  useToolPage,
  type ToolPageId,
} from "../../features/tools/toolPage";
import { toolTabIds } from "../../features/workspace/toolTabs";
import { PanelErrorBoundary } from "../../PanelErrorBoundary";
import type { AppCtx } from "../appContext";
import { renderSidebarSplitter } from "./sidebarSplitter";
import "../../features/tools/tools.css";

interface Tool {
  id: ToolPageId;
  label: string;
  icon: LucideIcon;
  content: React.ReactNode;
}

/** What makes something for the paper, on the whole window. */
export function ToolsEnvironment({ ctx }: { ctx: AppCtx }) {
  const active = ctx.environment === "tools";
  const page = useToolPage();
  const { extensionToolAvailability: has, toolTabOpen } = ctx;
  const source = ctx.activeTextDocument?.content ?? "";
  const tools: Tool[] = [
    {
      id: "tikzCanvas",
      label: "Drawing",
      icon: Pencil,
      content: (
        <TikzCanvas
          active={active && page === "tikzCanvas"}
          onInsertCode={ctx.insertFigure}
        />
      ),
    },
    ...(has.tableGenerator
      ? [
          {
            id: "tableGenerator" as const,
            label: "Tables",
            icon: Table2,
            content: <TableCanvas onInsertCode={ctx.insertTextFromTool} />,
          },
        ]
      : []),
    ...(has.notationManager
      ? [
          {
            id: "notationManager" as const,
            label: "Notation",
            icon: Variable,
            content: (
              <NotationManager
                content={source}
                onInsertCode={(code) =>
                  ctx.runInReturnDocument(() => ctx.handleInsertNotationCode(code))
                }
              />
            ),
          },
        ]
      : []),
    ...(has.tikzConverter
      ? [
          {
            id: "tikzConverter" as const,
            label: "Figure to TikZ",
            icon: ImageUp,
            content: <FigureToTikzConverter onInsertCode={ctx.insertFigure} />,
          },
        ]
      : []),
  ];
  // The one on show may have been turned off since.
  const shown = tools.find(({ id }) => id === page) ?? tools[0]!;
  const { openToolTab } = ctx;
  const closed = active && !toolTabOpen[shown.id];
  useEffect(() => {
    // Coming here opens it, and it stays open from then on.
    if (closed) openToolTab(toolTabIds[shown.id]);
    else if (active) setToolPage(shown.id);
  }, [active, closed, openToolTab, shown.id]);
  if (!active && !tools.some(({ id }) => toolTabOpen[id])) return null;
  return (
    <section
      className="environment tools-environment"
      aria-label="Tools"
      inert={!active}
    >
      <nav
        className="tools-list"
        data-tour-id="tools-list"
        aria-label="Tools"
        style={ctx.sidebarWidthStyle}
      >
        <h2>Tools</h2>
        {tools.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            aria-current={id === shown.id ? "page" : undefined}
            onClick={() => openToolTab(toolTabIds[id])}
          >
            <Icon size={16} aria-hidden="true" />
            {label}
          </button>
        ))}
        <hr />
        <button type="button" onClick={() => ctx.openExtensionDetails("")}>
          <Puzzle size={16} aria-hidden="true" />
          Extensions
        </button>
      </nav>
      {renderSidebarSplitter(ctx)}
      <div className="tools-main" data-tour-id="tools-page">
        {tools.map(({ id, label, content }) =>
          toolTabOpen[id] ? (
            <div
              key={id}
              className="tool-tab"
              hidden={id !== shown.id}
              role="region"
              aria-label={label}
            >
              <PanelErrorBoundary name={label}>{content}</PanelErrorBoundary>
            </div>
          ) : null,
        )}
      </div>
    </section>
  );
}
