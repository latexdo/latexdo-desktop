import { DeveloperBadge } from "../../features/developer/DeveloperMode";
import { ProfileAvatar } from "../../components/ProfileAvatar";
import { AiIcon } from "../../components/AiIcon";
import "./activityBar.css";
import {
  BookOpenCheck,
  BookOpenText,
  Box,
  Building2,
  Files,
  GitBranch,
  ImageUp,
  Link,
  ClipboardCheck,
  ListChecks,
  TriangleAlert,
  MessageCircleMore,
  History,
  Pencil,
  Plus,
  MessageSquare,
  Puzzle,
  RefreshCw,
  Settings,
  Waypoints,
  User,
  Variable,
  X,
  WandSparkles,
} from "lucide-react";
import FileTree from "../../FileTree";
import {
  EnvironmentSwitch,
  environmentNames,
} from "../../features/environments/EnvironmentSwitch";
import { LayoutMenu } from "../../components/LayoutMenu";
import { ActivityItems } from "../../components/ActivityItems";
import { TipBeside } from "../../components/hoverTip";
import { productConfig, productIsPro } from "../../productConfig";
import { AiSidebar } from "../../components/AiSidebar";
import { ChatPlace } from "../../components/MovableChat";
import { aiChatTabId } from "../useAppDerivedState";
import { pathForDisplay } from "../../pathDisplay";
import { flattenEntries } from "../../features/project/projectUtils";
import {
  AppIcon,
  aiChatStateStorageKey,
  tierAvailabilityLabel,
  type SidebarView,
} from "../appShared";
import {
  applyChatModelOption,
  buildChatModelOptions,
} from "../../features/ai/chatModelOptions";
import { latexDoAiTiers } from "../../features/ai/product/latexDoAiTiers";
import { toolTabIds } from "../../features/workspace/toolTabs";
import type { AppCtx } from "../appContext";

/** A Mac draws its window buttons over the title bar; elsewhere they have their own. */
const hasWindowButtons =
  window.latexdo?.runtime === "desktop" &&
  /mac/i.test(`${navigator.platform} ${navigator.userAgent}`);

export function renderTitlebar(ctx: AppCtx) {
  const {
    activeDocumentIsLatex,
    applyLatexPrettier,
    latexEditorView,
    collaborationState,
    focusMode,
    layoutMode,
    resetPaneSizes,
    reviewPaperWithAi,
    rootFile,
    setLayoutMode,
    toggleFocusMode,
    openShareDialog,
    panelVisible,
    projectId,
    projectName,
    shareButtonDisabled,
    shareButtonLabel,
    shareButtonTitle,
    sidebarVisible,
    togglePanel,
    toggleSidebar,
  } = ctx;
  return (
    <header className={`titlebar ${hasWindowButtons ? "has-window-buttons" : ""}`}>
      <EnvironmentSwitch />
      <div className="titlebar-drag">
        <span className="title-center">
          <AppIcon className="app-mark" />
          <span className="title-project">
            {ctx.environment === "write"
              ? projectName
              : environmentNames[ctx.environment]}
          </span>
          <span className="title-separator">—</span>
          <span>{productConfig.shortName}</span>
        </span>
      </div>
      {/* What is done with the paper stays with the paper. */}
      <div className="title-actions" hidden={ctx.environment !== "write"}>
        {/* These act on the open project. An invite is opened from My projects. */}
        {projectId && rootFile ? (
          <button
            type="button"
            className="title-history-button"
            onClick={() => void reviewPaperWithAi()}
            title="Review this paper with AI: a full peer review that follows your language, AI and project settings (Cmd/Ctrl+Alt+R)"
            aria-label="Review this paper with AI"
          >
            <BookOpenCheck size={15} aria-hidden="true" />
            <span>Review</span>
          </button>
        ) : null}

        {projectId ? (
          <button
            type="button"
            className={`title-history-button ${collaborationState.enabled ? "active" : ""}`}
            onClick={openShareDialog}
            disabled={shareButtonDisabled}
            title={shareButtonTitle}
            aria-label={shareButtonTitle}
          >
            <Link size={15} aria-hidden="true" />
            <span>{shareButtonLabel}</span>
          </button>
        ) : null}
        {activeDocumentIsLatex ? (
          <button
            type="button"
            className="title-history-button"
            onClick={() => ctx.runMenuCommand("tools.updatePaper")}
            title="Bring the whole paper up to date: its date, its results and its PDF"
            aria-label="Update the paper"
          >
            <RefreshCw size={15} aria-hidden="true" />
            <span>Update</span>
          </button>
        ) : null}
        {activeDocumentIsLatex && latexEditorView === "code" ? (
          <button
            type="button"
            className="title-history-button"
            onClick={applyLatexPrettier}
            title="Tidy the layout: one blank line around sections, indented lists and environments (Shift+Alt+F)"
            aria-label="Tidy up the LaTeX layout"
          >
            <WandSparkles size={15} aria-hidden="true" />
            <span>Tidy</span>
          </button>
        ) : null}
        {projectId ? (
          <LayoutMenu
            mode={layoutMode}
            focusMode={focusMode}
            sidebarVisible={sidebarVisible}
            panelVisible={panelVisible}
            onSelectMode={(mode) => void setLayoutMode(mode)}
            onToggleFocusMode={toggleFocusMode}
            onToggleSidebar={toggleSidebar}
            onTogglePanel={ctx.terminalAllowed ? togglePanel : undefined}
            onResetSizes={resetPaneSizes}
          />
        ) : null}
      </div>
    </header>
  );
}

export function renderActivityBar(ctx: AppCtx) {
  const {
    activeSidebar,
    extensionToolAvailability,
    knowledgeGraphActive,
    openKnowledgeGraph,
    openSidebar,
    sidebarVisible,
    toggleSidebar,
    toggleToolTab,
  } = ctx;
  const activePath = ctx.aiTabInFront ? null : ctx.activePath;
  const showing = (view: SidebarView) => sidebarVisible && activeSidebar === view;
  // The icon of the open panel closes it, which leaves only the tabs.
  const pick = (view: SidebarView) =>
    showing(view) ? toggleSidebar() : openSidebar(view);
  const changedFileCount = new Set(
    ctx.gitStatus?.entries?.map((entry) => entry.path) ?? [],
  ).size;
  const discussionTotals = ctx.discussion.totals;
  // Developer Mode has a panel for errors; without it, they are here as well.
  const troubleName = ctx.terminalAllowed ? "Warnings" : "Problems";
  const trouble = ctx.terminalAllowed ? ctx.warnings : ctx.diagnostics.length;
  return (
    <nav className="activity-bar">
      <ActivityItems dividerBefore="Knowledge graph">
        <button
          className={`activity-button ${showing("explorer") ? "active" : ""}`}
          onClick={() => pick("explorer")}
          aria-pressed={showing("explorer")}
          title="Explorer"
        >
          <Files size={22} />
        </button>
        <button
          className={`activity-button ${showing("sourceControl") ? "active" : ""}`}
          onClick={() => pick("sourceControl")}
          aria-pressed={showing("sourceControl")}
          title="Source control"
          aria-label={`Source control${changedFileCount ? ` (${changedFileCount} changed ${changedFileCount === 1 ? "file" : "files"})` : ""}`}
        >
          <GitBranch size={21} />
          {changedFileCount > 0 && (
            <span className="activity-change-badge" aria-hidden="true">
              {changedFileCount > 99 ? "99+" : changedFileCount}
            </span>
          )}
        </button>
        <button
          className={`activity-button ${showing("reviews") ? "active" : ""}`}
          onClick={() => pick("reviews")}
          aria-pressed={showing("reviews")}
          title="Reviews"
          aria-label="Reviews"
        >
          <ClipboardCheck size={21} />
          {ctx.reviewChats?.length > 0 ? (
            <span className="activity-change-badge" aria-hidden="true">
              {ctx.reviewChats.length}
            </span>
          ) : null}
        </button>
        <button
          className={`activity-button ${showing("checks") ? "active" : ""}`}
          onClick={() => pick("checks")}
          aria-pressed={showing("checks")}
          title="Checks"
        >
          <ListChecks size={21} />
        </button>
        <button
          className={`activity-button ${showing("warnings") ? "active" : ""}`}
          onClick={() => pick("warnings")}
          aria-pressed={showing("warnings")}
          title={troubleName}
          aria-label={trouble ? `${troubleName} (${trouble})` : troubleName}
        >
          <TriangleAlert size={21} />
          {trouble ? (
            <span className="activity-change-badge" aria-hidden="true">
              {trouble > 99 ? "99+" : trouble}
            </span>
          ) : null}
        </button>
        <button
          className={`activity-button ${showing("discussion") ? "active" : ""}`}
          onClick={() => pick("discussion")}
          aria-pressed={showing("discussion")}
          title="Discussion"
          aria-label={`Discussion${
            discussionTotals.unread
              ? ` (${discussionTotals.unread} unread${
                  discussionTotals.mentions
                    ? `, ${discussionTotals.mentions} for you`
                    : ""
                })`
              : ""
          }`}
        >
          <MessageCircleMore size={21} />
          {discussionTotals.unread > 0 && (
            <span
              className={`activity-change-badge discussion-activity-badge ${
                discussionTotals.mentions ? "is-mention" : ""
              }`}
              aria-hidden="true"
            >
              {discussionTotals.unread > 99 ? "99+" : discussionTotals.unread}
            </span>
          )}
        </button>
        {ctx.discussion.available ? (
          <button
            className={`activity-button ${showing("history") ? "active" : ""}`}
            onClick={() => pick("history")}
            aria-pressed={showing("history")}
            title="History"
            aria-label="History: who changed what"
          >
            <History size={21} />
          </button>
        ) : null}
        {productIsPro ? (
          <button
            className={`activity-button ${showing("enterprise") ? "active" : ""}`}
            onClick={() => pick("enterprise")}
            aria-pressed={showing("enterprise")}
            title="Enterprise"
          >
            <Building2 size={21} />
          </button>
        ) : null}
        <button
          className={`activity-button ${knowledgeGraphActive ? "active" : ""}`}
          onClick={openKnowledgeGraph}
          title="Knowledge graph"
        >
          <Waypoints size={21} />
        </button>
        <button
          className={`activity-button ${showing("ai") || ctx.aiTabInFront ? "active" : ""}`}
          onClick={() =>
            ctx.aiSidebarExpanded ? ctx.setAiTabInFront(!ctx.aiTabInFront) : pick("ai")
          }
          aria-pressed={showing("ai") || ctx.aiTabInFront}
          title="AI assistant"
        >
          <AiIcon size={21} />
        </button>
        <button
          className={`activity-button ${activePath === toolTabIds.tikzCanvas ? "active" : ""}`}
          onClick={() => toggleToolTab(toolTabIds.tikzCanvas)}
          title="TikZ drawing"
        >
          <Pencil size={21} />
        </button>
        {extensionToolAvailability.tableGenerator ? (
          <button
            className={`activity-button ${
              activePath === toolTabIds.tableGenerator ? "active" : ""
            }`}
            onClick={() => toggleToolTab(toolTabIds.tableGenerator)}
            title="Table Generator"
          >
            <Box size={21} />
          </button>
        ) : null}
        {extensionToolAvailability.tikzConverter ? (
          <button
            className={`activity-button ${
              activePath === toolTabIds.tikzConverter ? "active" : ""
            }`}
            onClick={() => toggleToolTab(toolTabIds.tikzConverter)}
            title="Figure → TikZ Converter"
          >
            <ImageUp size={21} />
          </button>
        ) : null}
        {extensionToolAvailability.notationManager ? (
          <button
            className={`activity-button ${
              activePath === toolTabIds.notationManager ? "active" : ""
            }`}
            onClick={() => toggleToolTab(toolTabIds.notationManager)}
            title="Notation Manager"
          >
            <Variable size={21} />
          </button>
        ) : null}
        {extensionToolAvailability.projectBibliography ? (
          <button
            className={`activity-button ${
              activePath === toolTabIds.citationManager ? "active" : ""
            }`}
            onClick={() => toggleToolTab(toolTabIds.citationManager)}
            title="Citation Manager"
          >
            <BookOpenText size={21} />
          </button>
        ) : null}
        <button
          className={`activity-button ${showing("extensions") ? "active" : ""}`}
          onClick={() => pick("extensions")}
          aria-pressed={showing("extensions")}
          title="Extensions"
        >
          <Puzzle size={21} />
        </button>
      </ActivityItems>
      {ctx.environment === "write" ? <PersonButtons ctx={ctx} /> : <div />}
    </nav>
  );
}

/** The same rail beside the library and the reviews, with nothing of the paper. */
export function PersonRail({ ctx, active }: { ctx: AppCtx; active: boolean }) {
  return (
    <nav className="activity-bar" aria-label="You">
      <div />
      {active ? <PersonButtons ctx={ctx} /> : <div />}
    </nav>
  );
}

/** Who someone is and what they chose: in one place, wherever they are. */
function PersonButtons({ ctx }: { ctx: AppCtx }) {
  const { profileOpen, setProfileOpen, setSettingsOpen, settingsOpen } = ctx;
  return (
    <div>
      <TipBeside>
        <button
          type="button"
          className={`activity-button ${profileOpen ? "active" : ""}`}
          onClick={() => setProfileOpen(true)}
          title="Account"
          aria-label="Open account"
          aria-pressed={profileOpen}
        >
          {ctx.aiConfig.profile.picture ||
          ctx.aiConfig.profile.gender ||
          ctx.aiConfig.profile.displayName.trim() ? (
            <ProfileAvatar profile={ctx.aiConfig.profile} />
          ) : (
            <User size={21} />
          )}
          <DeveloperBadge />
        </button>
      </TipBeside>
      <TipBeside>
        <button
          type="button"
          className={`activity-button ${settingsOpen ? "active" : ""}`}
          onClick={() => setSettingsOpen(true)}
          title="Settings"
          aria-label="Open settings"
          aria-pressed={settingsOpen}
        >
          <Settings size={21} />
        </button>
      </TipBeside>
    </div>
  );
}

/** The chats, wherever they are shown: see MovableChat. */
export function renderAiChat(ctx: AppCtx) {
  const {
    activeAiChatId,
    activeAiSidebarApiRef,
    activeWorkspaceTab,
    aiChats,
    aiConfig,
    aiIsDesktop,
    aiSidebarExpanded,
    aiTabTargets,
    closeAiChat,
    contextForWorkspaceTab,
    documents,
    createAiChat,
    openAiSettings,
    openExternalLink,
    setActiveAiChatId,
    setAiSidebarExpanded,
    setAiTabTargets,
    setSidebarVisible,
    workspaceTabs: allTabs,
  } = ctx;
  const workspaceTabs = allTabs.filter((tab) => tab.id !== aiChatTabId);
  const toggleTab = () => {
    ctx.setAiTabInFront(!aiSidebarExpanded);
    setAiSidebarExpanded(!aiSidebarExpanded);
    ctx.setActiveSidebar(aiSidebarExpanded ? "ai" : "explorer");
    if (aiSidebarExpanded) setSidebarVisible(true);
  };
  // The chat's model menu, with the same availability rules as Settings.
  const modelOptions = buildChatModelOptions({
    config: aiConfig,
    isDesktop: aiIsDesktop,
    ollamaModels: ctx.ollamaModels,
    tiers: latexDoAiTiers.map((tier) => {
      const downloaded =
        ctx.downloadedLatexDoAiModelFiles.has(tier.runtime.fileName) ||
        (aiConfig.modelId === tier.runtime.modelId && aiConfig.modelDownloaded);
      if (!downloaded) {
        return { tier, ready: false, reason: "Download it in AI settings" };
      }
      const availability = ctx.localTierRuntimeAvailability(tier);
      return availability.state === "available"
        ? { tier, ready: true }
        : { tier, ready: false, reason: tierAvailabilityLabel(availability) };
    }),
  });
  const selectModel = (id: string) => {
    if (id.startsWith("tier:")) ctx.setLocalAiProviderMode("latexdo-ai");
    ctx.setAiConfig(
      (current) => applyChatModelOption(current, id, latexDoAiTiers) ?? current,
    );
  };
  return (
    <>
      <div className="ai-chat-navigation">
        <div className="ai-chat-tabs" role="tablist" aria-label="AI chats">
          {aiChats.map((chat) => {
            const active = chat.id === activeAiChatId;
            return (
              <div
                key={chat.id}
                className={`ai-chat-tab-shell ${active ? "active" : ""}`}
              >
                <button
                  type="button"
                  id={`ai-tab-${chat.id}`}
                  role="tab"
                  className="ai-chat-tab"
                  aria-selected={active}
                  aria-controls={`ai-panel-${chat.id}`}
                  title={chat.title}
                  tabIndex={active ? 0 : -1}
                  onClick={() => setActiveAiChatId(chat.id)}
                  onKeyDown={(event) => {
                    const index = aiChats.findIndex((item) => item.id === chat.id);
                    const nextIndex =
                      event.key === "ArrowRight"
                        ? (index + 1) % aiChats.length
                        : event.key === "ArrowLeft"
                          ? (index - 1 + aiChats.length) % aiChats.length
                          : event.key === "Home"
                            ? 0
                            : event.key === "End"
                              ? aiChats.length - 1
                              : null;
                    if (nextIndex === null) return;
                    event.preventDefault();
                    const nextChat = aiChats[nextIndex];
                    setActiveAiChatId(nextChat.id);
                    document.getElementById(`ai-tab-${nextChat.id}`)?.focus();
                  }}
                >
                  <MessageSquare size={13} aria-hidden="true" />
                  <span>{chat.title}</span>
                </button>
                <button
                  type="button"
                  className="ai-chat-tab-close"
                  onClick={(event) => {
                    event.stopPropagation();
                    closeAiChat(chat.id);
                  }}
                  aria-label={`Close ${chat.title}`}
                  title={`Close ${chat.title}`}
                >
                  <X size={12} />
                </button>
              </div>
            );
          })}
        </div>
        <button
          type="button"
          className="ai-new-chat-button"
          title="New chat"
          onClick={createAiChat}
        >
          <Plus size={14} aria-hidden="true" />
          New chat
        </button>
      </div>
      <div className="ai-chat-panes">
        {aiChats.map((chat) => {
          const active = chat.id === activeAiChatId;
          const targetId = aiTabTargets[chat.id] ?? "active";
          const resolvedTarget = targetId === "active" ? activeWorkspaceTab : targetId;
          return (
            <div
              key={chat.id}
              id={`ai-panel-${chat.id}`}
              role="tabpanel"
              aria-labelledby={`ai-tab-${chat.id}`}
              className={`ai-chat-pane ${active ? "active" : ""}`}
            >
              <AiSidebar
                storageKey={aiChatStateStorageKey(chat.id)}
                config={aiConfig}
                ctx={{
                  ...contextForWorkspaceTab(resolvedTarget),
                  library: aiIsDesktop
                    ? {
                        api: window.latexdo.library,
                        searchOnline: (query) =>
                          ctx.searchCitationsOnline(query, AbortSignal.timeout(30_000)),
                        addToPaper: ctx.projectId ? ctx.addLibraryItemsToProject : null,
                      }
                    : undefined,
                }}
                workspaceTarget={{
                  value: targetId,
                  tabs: workspaceTabs.map((tab) => ({
                    id: tab.id,
                    label:
                      documents.find((doc) => doc.path === tab.id)?.relativePath ??
                      tab.label,
                  })),
                  activeLabel:
                    workspaceTabs.find((tab) => tab.id === activeWorkspaceTab)?.label ??
                    "No tab",
                  onChange: (id) => {
                    setAiTabTargets((current) => ({
                      ...current,
                      [chat.id]: id,
                    }));
                    workspaceTabs.find((tab) => tab.id === id)?.onSelect();
                    // Choosing what to talk about does not leave the chat.
                    if (ctx.aiTabInFront) ctx.setAiTabInFront(true);
                  },
                }}
                isDesktop={aiIsDesktop}
                expanded={aiSidebarExpanded}
                onToggleExpanded={toggleTab}
                onOpenSettings={openAiSettings}
                onOpenExternal={openExternalLink}
                apiRef={active ? activeAiSidebarApiRef : undefined}
                modelOptions={modelOptions}
                onSelectModel={selectModel}
                onInsertFigure={(code) => void ctx.insertFigure(code)}
                compileResult={ctx.compileResult}
                compiling={ctx.compiling}
              />
            </div>
          );
        })}
      </div>
    </>
  );
}

/** The side panel the chat is in until it is opened in a tab. */
export function renderAiSidebar(ctx: AppCtx, chat: HTMLElement) {
  return (
    <aside
      className="sidebar"
      data-view="ai"
      style={ctx.sidebarWidthStyle}
      data-tour-id="ai-sidebar"
    >
      <div className="sidebar-header">
        <span>LatexDo AI</span>
      </div>
      <ChatPlace node={chat} when={ctx.environment !== "library"} />
      <button
        type="button"
        className="small-icon ai-sidebar-app-close"
        onClick={() => ctx.setSidebarVisible(false)}
        aria-label="Close AI assistant"
        title="Close AI assistant"
      >
        <X size={15} />
      </button>
    </aside>
  );
}

export function renderSmallIcon(ctx: AppCtx) {
  const { extensionCatalogLoading, refreshExtensionCatalog } = ctx;
  return (
    <>
      <button
        className="small-icon"
        onClick={() => void refreshExtensionCatalog()}
        title="Refresh extensions"
        aria-label="Refresh extensions"
        disabled={extensionCatalogLoading}
      >
        <RefreshCw size={14} className={extensionCatalogLoading ? "spin" : ""} />
      </button>
    </>
  );
}

export function renderFileTree(ctx: AppCtx) {
  const {
    activePath,
    chooseImportFiles,
    compileEntry,
    copyEntry,
    copyRelativePath,
    deleteEntry,
    deleteEntries,
    importExternalFiles,
    insertImageReference,
    moveEntry,
    openCreateDialogInDirectory,
    openDocument,
    projectEntries,
    revealGitFile,
    rootFileRef,
    setRootFile,
    setStatusMessage,
  } = ctx;
  return (
    <FileTree
      key={ctx.projectId}
      entries={projectEntries}
      activePath={activePath}
      onOpen={openDocument}
      onCompileFile={(entry) => void compileEntry(entry)}
      onSetRootFile={(entry) => {
        setRootFile(entry.relativePath);
        rootFileRef.current = entry.relativePath;
        setStatusMessage(`Main file set to ${pathForDisplay(entry.relativePath)}`);
      }}
      onMoveEntry={moveEntry}
      onImportExternalFiles={(files, destination) =>
        void importExternalFiles(files, destination)
      }
      onChooseImportFilesInDirectory={chooseImportFiles}
      onCreateFileInDirectory={(entry) => openCreateDialogInDirectory("file", entry)}
      onCreateFolderInDirectory={(entry) =>
        openCreateDialogInDirectory("folder", entry)
      }
      onCopyRelativePath={(entry) => void copyRelativePath(entry)}
      onInsertFileReference={insertImageReference}
      onRevealFile={(entry) => void revealGitFile(entry.relativePath)}
      onCopyPath={(entry) => {
        void navigator.clipboard
          ?.writeText(entry.path)
          .then(() => setStatusMessage(`Copied ${pathForDisplay(entry.path)}`))
          .catch(() => setStatusMessage("Could not copy the path."));
      }}
      onRenameEntry={(entry, newName) => void moveEntry(entry.path, null, newName)}
      onDeleteEntry={(entry) => void deleteEntry(entry)}
      onDeleteEntries={deleteEntries}
      onDuplicateEntry={(entry) => {
        const parent = entry.relativePath.includes("/")
          ? (flattenEntries(projectEntries).find(
              (candidate) =>
                candidate.type === "directory" &&
                candidate.relativePath ===
                  entry.relativePath.slice(0, entry.relativePath.lastIndexOf("/")),
            ) ?? null)
          : null;
        void copyEntry(entry.path, parent);
      }}
      onPasteEntry={(sourcePath, mode, destination) =>
        mode === "cut"
          ? moveEntry(sourcePath, destination)
          : copyEntry(sourcePath, destination)
      }
    />
  );
}

export function renderReviewFiles(ctx: AppCtx) {
  const {
    activePath,
    chooseImportFiles,
    compileEntry,
    copyEntry,
    copyRelativePath,
    deleteEntry,
    deleteEntries,
    importExternalFiles,
    insertImageReference,
    moveEntry,
    openCreateDialogInDirectory,
    openDocument,
    projectEntries,
    revealGitFile,
    rootFileRef,
    setRootFile,
    setStatusMessage,
  } = ctx;
  return (
    <details className="review-files" open>
      <summary>Files</summary>
      <FileTree
        key={ctx.projectId}
        entries={projectEntries}
        activePath={activePath}
        onOpen={openDocument}
        onCompileFile={(entry) => void compileEntry(entry)}
        onSetRootFile={(entry) => {
          setRootFile(entry.relativePath);
          rootFileRef.current = entry.relativePath;
          setStatusMessage(`Main file set to ${pathForDisplay(entry.relativePath)}`);
        }}
        onMoveEntry={moveEntry}
        onImportExternalFiles={(files, destination) =>
          void importExternalFiles(files, destination)
        }
        onChooseImportFilesInDirectory={chooseImportFiles}
        onCreateFileInDirectory={(entry) => openCreateDialogInDirectory("file", entry)}
        onCreateFolderInDirectory={(entry) =>
          openCreateDialogInDirectory("folder", entry)
        }
        onCopyRelativePath={(entry) => void copyRelativePath(entry)}
        onInsertFileReference={insertImageReference}
        onRevealFile={(entry) => void revealGitFile(entry.relativePath)}
        onCopyPath={(entry) => {
          void navigator.clipboard
            ?.writeText(entry.path)
            .then(() => setStatusMessage(`Copied ${pathForDisplay(entry.path)}`))
            .catch(() => setStatusMessage("Could not copy the path."));
        }}
        onRenameEntry={(entry, newName) => void moveEntry(entry.path, null, newName)}
        onDeleteEntry={(entry) => void deleteEntry(entry)}
        onDeleteEntries={deleteEntries}
        onDuplicateEntry={(entry) => {
          const parent = entry.relativePath.includes("/")
            ? (flattenEntries(projectEntries).find(
                (candidate) =>
                  candidate.type === "directory" &&
                  candidate.relativePath ===
                    entry.relativePath.slice(0, entry.relativePath.lastIndexOf("/")),
              ) ?? null)
            : null;
          void copyEntry(entry.path, parent);
        }}
        onPasteEntry={(sourcePath, mode, destination) =>
          mode === "cut"
            ? moveEntry(sourcePath, destination)
            : copyEntry(sourcePath, destination)
        }
      />
    </details>
  );
}
