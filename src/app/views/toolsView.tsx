import {
  ImageUp,
  Pencil,
  Puzzle,
  Table2,
  Variable,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useMemo } from "react";
import { FigureToTikzConverter } from "../../components/FigureToTikzConverter";
import { NotationManager } from "../../components/NotationManager";
import TableCanvas from "../../TableCanvas";
import TikzCanvas from "../../TikzCanvas";
import {
  setToolPage,
  useToolPage,
  type ToolPageId,
} from "../../features/tools/toolPage";
import { setToolExtension, useToolExtension } from "../../features/tools/toolExtension";
import { ExtensionIcon } from "../../features/extensions/ExtensionIcon";
import {
  ExtensionPage,
  type ExtensionPageHost,
} from "../../features/extensions/ExtensionPage";
import { toolTabIds } from "../../features/workspace/toolTabs";
import { PanelErrorBoundary } from "../../PanelErrorBoundary";
import { setEnvironment } from "../../features/environments/environment";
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
  const wanted = useToolExtension();
  const extension = ctx.extensions.installed.find(({ id }) => id === wanted);
  const { openToolTab, paperAgentsHost: paper } = ctx;
  const { rootFile, reloadOpenDocumentsFromDisk, refreshProject } = ctx;
  const host = useMemo<ExtensionPageHost | null>(
    () =>
      paper && {
        projectId: paper.projectId,
        mainFile: rootFile,
        saveAll: paper.saveAll,
        openPlace: (file, line) => {
          setEnvironment("write");
          paper.openPlace(file, line);
        },
        onApplied: async (paths) => {
          await reloadOpenDocumentsFromDisk({ paths });
          await refreshProject(paper.projectId);
        },
      },
    [paper, rootFile, reloadOpenDocumentsFromDisk, refreshProject],
  );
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
            aria-current={!extension && id === shown.id ? "page" : undefined}
            onClick={() => {
              setToolExtension("");
              openToolTab(toolTabIds[id]);
            }}
          >
            <Icon size={16} aria-hidden="true" />
            {label}
          </button>
        ))}
        <hr />
        {ctx.extensions.installed.map((each) => (
          <button
            key={each.id}
            type="button"
            aria-current={each === extension ? "page" : undefined}
            onClick={() => setToolExtension(each.id)}
          >
            <ExtensionIcon extension={each} />
            {each.name}
          </button>
        ))}
        <button type="button" onClick={ctx.openExtensions}>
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
              hidden={Boolean(extension) || id !== shown.id}
              role="region"
              aria-label={label}
            >
              <PanelErrorBoundary name={label}>{content}</PanelErrorBoundary>
            </div>
          ) : null,
        )}
        {extension ? (
          <div className="extension-tab" role="region" aria-label={extension.name}>
            <PanelErrorBoundary name={extension.name}>
              <ExtensionPage key={extension.id} extension={extension} host={host} />
            </PanelErrorBoundary>
          </div>
        ) : null}
      </div>
    </section>
  );
}
