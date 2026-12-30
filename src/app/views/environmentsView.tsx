import { useState } from "react";
import { BookOpenText, Waypoints, X } from "lucide-react";
import type { AppCtx } from "../appContext";
import { askAiAboutLibrary } from "../askAiAboutLibrary";
import { ChatPlace } from "../../components/MovableChat";
import { setEnvironment } from "../../features/environments/environment";
import { setPaperPage, usePaperPage } from "../../features/library/paperPage";
import {
  ReferenceLibrary,
  type PaperPage,
} from "../../features/library/ReferenceLibrary";
import { toolTabIds } from "../../features/workspace/toolTabs";
import { renderCitationManager } from "./editorPaneView";
import { renderKnowledgeGraphTab } from "./sourceControlAndToolbarView";
import { ReviewEnvironment } from "../../features/reviewing/ReviewEnvironment";
import { StatisticsPanel } from "../../features/statistics/StatisticsPanel";
import { renderSidebarSplitter } from "./sidebarSplitter";
import { PanelErrorBoundary } from "../../PanelErrorBoundary";

/** Whether the assistant is open, in whatever form. */
export const chatIsOpen = (ctx: AppCtx) =>
  ctx.aiSidebarExpanded
    ? ctx.aiTabInFront
    : ctx.sidebarVisible && ctx.activeSidebar === "ai";

const closeChat = (ctx: AppCtx) => {
  if (ctx.aiSidebarExpanded) ctx.setAiTabInFront(false);
  else ctx.openSidebar("explorer");
};

/** The paper's own references, and how they hang together. */
const paperPages = (ctx: AppCtx): PaperPage[] => [
  ...(ctx.extensionToolAvailability.projectBibliography
    ? [
        {
          id: "citations" as const,
          label: "Citations",
          icon: BookOpenText,
          count: ctx.citationAnalysis.entries.length,
          content: (
            <PanelErrorBoundary name="Citations">
              {renderCitationManager(ctx, ctx.activeTextDocument?.relativePath)}
            </PanelErrorBoundary>
          ),
        },
      ]
    : []),
  {
    id: "graph",
    label: "Graph",
    icon: Waypoints,
    // Drawn once: not here as well while its tab in the editor shows it.
    content:
      ctx.knowledgeGraphActive && !ctx.graphInLibrary ? null : (
        <PanelErrorBoundary name="The graph">
          {renderKnowledgeGraphTab(ctx)}
        </PanelErrorBoundary>
      ),
  },
];

/** True from the first visit on: what was opened there stays open. */
export function useVisited(active: boolean): boolean {
  const [visited, setVisited] = useState(active);
  if (active && !visited) setVisited(true);
  return visited || active;
}

/** The library, on the whole window. */
export function LibraryEnvironment({ ctx, chat }: { ctx: AppCtx; chat: HTMLElement }) {
  const active = ctx.environment === "library";
  const visited = useVisited(active);
  const paperPage = usePaperPage();
  if (!visited) return null;
  const { projectId, runInReturnDocument } = ctx;
  return (
    <section
      className="environment library-environment"
      aria-label="Library"
      inert={!active}
    >
      <div className="library-environment-main">
        <PanelErrorBoundary name="The library">
          <ReferenceLibrary
            active={active}
            ownOrcid={ctx.aiConfig.profile.orcidId || undefined}
            ownName={ctx.aiConfig.profile.displayName.trim() || undefined}
            graphParams={ctx.knowledgeGraphParams}
            onGraphParamsChange={ctx.setKnowledgeGraphParams}
            pdfTheme={ctx.settings.pdfReadingTheme}
            onPdfThemeChange={(pdfReadingTheme) =>
              ctx.setSettings((current) => ({ ...current, pdfReadingTheme }))
            }
            sidebarStyle={ctx.sidebarWidthStyle}
            splitter={renderSidebarSplitter(ctx)}
            paper={
              projectId
                ? {
                    pages: paperPages(ctx),
                    shown: paperPage,
                    onShow: (page) => {
                      if (page === "citations")
                        ctx.openToolTab(toolTabIds.citationManager);
                      else setPaperPage(page);
                    },
                    chat: {
                      open: chatIsOpen(ctx),
                      onToggle: () => {
                        if (chatIsOpen(ctx)) closeChat(ctx);
                        else if (ctx.aiSidebarExpanded) ctx.setAiTabInFront(true);
                        else ctx.openSidebar("ai");
                      },
                    },
                  }
                : undefined
            }
            onAskAi={ctx.aiIsDesktop ? () => void askAiAboutLibrary(ctx) : undefined}
            onToLatex={(file) => void ctx.turnPdfIntoLatex(file)}
            projectBibliography={ctx.citationProjectFiles
              .filter((file) => file.path.endsWith(".bib"))
              .map((file) => file.content)
              .join("\n\n")}
            onCite={
              projectId
                ? async (items) => {
                    const keys = await ctx.addLibraryItemsToProject(items);
                    if (!keys?.length)
                      throw new Error(
                        "The reference could not be added to this project.",
                      );
                    if (
                      !runInReturnDocument(() =>
                        ctx.handleInsertCitationCode(keys, "cite"),
                      )
                    )
                      throw new Error("Open the .tex file to cite in, then try again.");
                    // To see where it went.
                    setEnvironment("write");
                  }
                : undefined
            }
          />
        </PanelErrorBoundary>
      </div>
      {active && chatIsOpen(ctx) ? (
        <aside className="sidebar" data-view="ai" style={ctx.sidebarWidthStyle}>
          <div className="sidebar-header">
            <span>LatexDo AI</span>
          </div>
          <ChatPlace node={chat} />
          <button
            type="button"
            className="small-icon ai-sidebar-app-close"
            onClick={() => closeChat(ctx)}
            aria-label="Close AI assistant"
            title="Close AI assistant"
          >
            <X size={15} />
          </button>
        </aside>
      ) : null}
    </section>
  );
}

/** The papers someone reviews, on the whole window. */
export function ReviewingEnvironment({ ctx }: { ctx: AppCtx }) {
  const active = ctx.environment === "review";
  const visited = useVisited(active);
  if (!visited) return null;
  return (
    <section
      className="environment reviewing-place"
      aria-label="Review"
      inert={!active}
    >
      <PanelErrorBoundary name="Reviewing">
        <ReviewEnvironment
          config={ctx.aiConfig}
          agentContext={ctx.agentContext}
          isDesktop={ctx.aiIsDesktop}
          onOpenSettings={ctx.openAiSettings}
          sidebarStyle={ctx.sidebarWidthStyle}
          splitter={renderSidebarSplitter(ctx)}
          onOpenLink={ctx.openExternalLink}
          onRunExperiment={ctx.runExperimentOf}
          pdfTheme={ctx.settings.pdfReadingTheme}
          onPdfThemeChange={(pdfReadingTheme) =>
            ctx.setSettings((current) => ({ ...current, pdfReadingTheme }))
          }
        />
      </PanelErrorBoundary>
    </section>
  );
}

/** The numbers, on the whole window. */
export function StatisticsEnvironment({ ctx }: { ctx: AppCtx }) {
  const active = ctx.environment === "statistics";
  // Always counted afresh: nothing here has to stay open.
  if (!active) return null;
  return (
    <section className="environment reviewing-place" aria-label="Statistics">
      <PanelErrorBoundary name="Statistics">
        <StatisticsPanel onOpenAccount={() => ctx.setProfileOpen(true)} />
      </PanelErrorBoundary>
    </section>
  );
}
