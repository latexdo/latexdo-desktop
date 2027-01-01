import React from "react";
import { StampOffer } from "./features/pdfStamp/StampOffer";
import { askAiAbout } from "./app/askAiAboutLibrary";
import { useCustomColor } from "./app/useCustomColor";
import { useMemo } from "react";
import { setEnvironment } from "./features/environments/environment";
import { keepChosenAppearance } from "./features/wellbeing/dayTime";
import { WellbeingHost } from "./features/wellbeing/WellbeingHost";
import { NewsSettingsPage } from "./features/wellbeing/NewsSettingsPage";
import { LiveWallpaper } from "./features/wallpaper/LiveWallpaper";
import { moves } from "./features/wallpaper/liveScenes";
import { useWallpaper, wallpaper } from "./features/wallpaper/wallpaper";
import { WordsRecorder } from "./features/statistics/WordsRecorder";
import { WellbeingSettingsPage } from "./features/wellbeing/WellbeingSettingsPage";
import {
  LibraryEnvironment,
  ReviewingEnvironment,
  StatisticsEnvironment,
  useVisited,
} from "./app/views/environmentsView";
import { AiEnvironment } from "./app/views/aiView";
import { uiLocale } from "./uiLocale";
import { WordCountDialog } from "./components/WordCountDialog";
import { useFolderDrop } from "./app/useFolderDrop";
import { toolTabIds } from "./features/workspace/toolTabs";
import { VoiceSettingsSection } from "./components/VoiceSettingsPanel";
import {
  CaseSensitive,
  ChevronDown,
  Download,
  FileCheck2,
  FilePlus2,
  FlaskConical,
  FolderPlus,
  Globe,
  GraduationCap,
  Headphones,
  HeartPulse,
  Newspaper,
  Info,
  LibraryBig,
  ListTree,
  LoaderCircle,
  PencilRuler,
  Quote,
  RefreshCw,
  Settings,
  Sigma,
  Sparkles,
  Stethoscope,
  Accessibility,
  Puzzle,
} from "lucide-react";
import { productConfig } from "./productConfig";
import { appVersion } from "./appVersion";
import { ReviewSidebar } from "./components/ReviewSidebar";
import { RebuttalSidebar } from "./components/RebuttalSidebar";
import { FindPanel } from "./components/FindPanel";
import { normalizeRelativePath } from "./features/project/projectUtils";
import { EnterpriseDashboard } from "./components/EnterpriseDashboard";
import { ExtensionsSettings } from "./components/ExtensionsSettings";
import { SetupWizard } from "./components/SetupWizard";
import { useAccessibility } from "./features/accessibility/useAccessibility";
import "./features/accessibility/accessibility.css";
import { BlameCard } from "./features/git/BlameCard";
import { DeveloperMode } from "./features/developer/DeveloperMode";
import { LiteOffer, useLiteOffer } from "./lite/LiteOffer";
import { SharingStatusWatcher } from "./features/sharingStatus/SharingStatus";
import { LegalAcceptanceGate } from "./components/LegalAcceptanceGate";
import { ProfileDialog } from "./components/ProfileDialog";
import { WhatsNew } from "./components/WhatsNew";
import { UpdateScreen } from "./components/UpdateScreen";
import { MovableChat, useMovableChat } from "./components/MovableChat";
import { PanelErrorBoundary } from "./PanelErrorBoundary";
import { NotificationCenter } from "./components/NotificationCenter";
import { CrashReportPrompt } from "./components/CrashReportPrompt";
import { StatusbarModeMenu } from "./components/StatusbarModeMenu";
import { Tours } from "./features/onboarding/presentation/Tours";
import { StatusBarCursor, formatRam, statusbarEngineNames } from "./app/appShared";
import { LibrarySettings } from "./features/library/LibrarySettings";
import {
  offerAuthorPapers,
  requestAuthorPapers,
} from "./features/library/authorRequest";
import { requestLibrary } from "./features/library/libraryRequest";
import "./features/editor/nextEdit/nextEdit.css";
import { useAppWorkspaceState } from "./app/useAppWorkspaceState";
import { useAppPanelAndGitState } from "./app/useAppPanelAndGitState";
import { useAppProjectFiles } from "./app/useAppProjectFiles";
import { useAppProjectLifecycle } from "./app/useAppProjectLifecycle";
import { useAppSourcePdfSync } from "./app/useAppSourcePdfSync";
import { useAppEditorDecorations } from "./app/useAppEditorDecorations";
import { useAppCitationSearch } from "./app/useAppCitationSearch";
import { useAppMonacoSetup } from "./app/useAppMonacoSetup";
import { useAppCollaboration } from "./app/useAppCollaboration";
import { statusbarStateFor, useNetworkOnline } from "./app/statusbarState";
import {
  isReadingAloud,
  useReadAloudStatus,
} from "./features/readAloud/readAloudStatus";
import { useAppProjectCreation } from "./app/useAppProjectCreation";
import { useAppAiActions } from "./app/useAppAiActions";
import { useAppWorkspaceLayout } from "./app/useAppWorkspaceLayout";
import { useAppGitNavigation } from "./app/useAppGitNavigation";
import { useAppReviewActions } from "./app/useAppReviewActions";
import { useAppRebuttalAndHistory } from "./app/useAppRebuttalAndHistory";
import { useAppDerivedState } from "./app/useAppDerivedState";
import { useAppCitationAssistant } from "./app/useAppCitationAssistant";
import { useAppSessionRestore } from "./app/useAppSessionRestore";
import { useAppPaperReview } from "./app/useAppPaperReview";
import { useAppViewLayout } from "./app/useAppViewLayout";
import { useAppMenuCommands } from "./app/useAppMenuCommands";
import { HistoryPanel } from "./components/HistoryPanel";
import { useFeatureTips } from "./features/onboarding/tips/useFeatureTips";
import { FeatureTipCard } from "./features/onboarding/tips/FeatureTipCard";
import { FollowInviteCard } from "./features/onboarding/tips/FollowInviteCard";
import { followInvite } from "./features/onboarding/tips/followInvite";
import { useAppChecks } from "./app/useAppChecks";
import { useAppPaperAgents } from "./app/useAppPaperAgents";
import { renderWarnings } from "./app/views/bottomPanelView";
import { ChecksPanel } from "./features/checks/ChecksPanel";
import { useAppDiscussion } from "./app/useAppDiscussion";
import { DiscussionNotices, DiscussionPanel } from "./components/DiscussionPanel";
import { SettingsShell } from "./components/SettingsShell";
import { PdfResultsDialog } from "./components/PdfResultsDialog";
import { LinkedResultsDialog } from "./components/LinkedResultsDialog";
import { UpdatePaperDialog } from "./features/paperUpdate/UpdatePaperDialog";
import { PaperExperimentPanel } from "./features/paperExperiment/PaperExperimentPanel";
import { PaperAgentsPanel } from "./features/paperAgents/PaperAgentsPanel";
import { KeyboardShortcutsDialog } from "./components/KeyboardShortcutsDialog";
import {
  renderActivityBar,
  renderFileTree,
  renderReviewFiles,
  renderAiChat,
  renderAiSidebar,
  renderTitlebar,
} from "./app/views/titlebarAndSidebarView";
import { ToolsEnvironment } from "./app/views/toolsView";
import { renderSidebarPanel } from "./app/views/sourceControlAndToolbarView";
import {
  renderAiCustomizePanel,
  renderAiSelectionCard,
  renderMainArea,
  renderModalBackdrop,
  renderShareProjectDialog,
  renderOnlineProjectsDialog,
  renderStatusbarGroup,
  renderUpdateBanner,
} from "./app/views/mainAreaAndAiSettingsView";
import {
  renderCloudForm,
  renderCloudForm2,
  renderAccessibilitySettings,
  renderSettingsSectionHeading,
  renderSettingsSectionHeading2,
} from "./app/views/settingsEditorView";
import {
  renderSettingsSectionHeading10,
  renderSettingsSectionHeading3,
  renderSettingsSectionHeading4,
  renderSettingsSectionHeading5,
  renderSettingsSectionHeading6,
  renderSettingsSectionHeading7,
  renderSettingsSectionHeading8,
  renderSettingsSectionHeading9,
} from "./app/views/settingsToolsView";
import {
  renderSettingsFooter,
  renderSettingsSectionHeading11,
  renderSettingsSectionHeading12,
} from "./app/views/settingsAboutView";

export default function App() {
  const networkOnline = useNetworkOnline();
  const readAloud = useReadAloudStatus();
  // The component's state and handlers live in src/app, split by area. Each
  // hook receives what the earlier ones returned, so the hooks run in a fixed order.
  const s01 = useAppWorkspaceState();
  const s02 = { ...s01, ...useAppPanelAndGitState(s01) };
  const s03 = { ...s02, ...useAppProjectFiles(s02) };
  const s04 = { ...s03, ...useAppProjectLifecycle(s03) };
  const s05 = { ...s04, ...useAppSourcePdfSync(s04) };
  const s06 = { ...s05, ...useAppEditorDecorations(s05) };
  const s07 = { ...s06, ...useAppCitationSearch(s06) };
  const s08 = { ...s07, ...useAppMonacoSetup(s07) };
  const s09 = { ...s08, ...useAppCollaboration(s08) };
  const s10 = { ...s09, ...useAppProjectCreation(s09) };
  const s11 = { ...s10, ...useAppAiActions(s10) };
  const s12 = { ...s11, ...useAppWorkspaceLayout(s11) };
  const s13 = { ...s12, ...useAppGitNavigation(s12) };
  const s14 = { ...s13, ...useAppReviewActions(s13) };
  const s15 = { ...s14, ...useAppRebuttalAndHistory(s14) };
  const s16 = { ...s15, ...useAppDerivedState(s15) };
  const s17 = { ...s16, ...useAppCitationAssistant(s16) };
  const s18 = { ...s17, ...useAppSessionRestore(s17) };
  const s19 = { ...s18, ...useAppPaperReview(s18) };
  const s20 = { ...s19, ...useAppViewLayout(s19) };
  const s21 = { ...s20, ...useAppMenuCommands(s20) };
  const s22 = { ...s21, ...useAppDiscussion(s21) };
  const s23 = { ...s22, ...useAppPaperAgents(s22) };
  const ctx = { ...s23, ...useAppChecks(s23) };
  const folderDrop = useFolderDrop(ctx);
  useAccessibility(ctx.settings);
  // Who speaks instead of typing has the microphone beside every paper.
  const { speakToWrite } = ctx.settings;
  const { openSidebar, projectId } = ctx;
  const openSidebarRef = React.useRef(openSidebar);
  openSidebarRef.current = openSidebar;
  const wizardOpen = ctx.aiWizardOpen;
  React.useEffect(() => {
    if (!speakToWrite || !projectId || wizardOpen) return;
    // After the paper itself, which opens with its files beside it.
    const timer = window.setTimeout(() => openSidebarRef.current("ai"), 400);
    return () => window.clearTimeout(timer);
  }, [projectId, speakToWrite, wizardOpen]);
  // "Did you know?" tips for features not used yet, at a quiet moment.
  const featureTips = useFeatureTips({
    enabled: ctx.settings.featureTips,
    inUse: {
      "ai.provider-choice":
        (ctx.settingsOpen && ctx.settingsTab === "ai") ||
        ctx.aiConfig.provider !== "local" ||
        ctx.aiConfig.selection.mode !== "latexdo",
      "pdf.reading-theme": ctx.settings.pdfReadingTheme !== "original",
    },
    available: {
      shared: ctx.discussion.available,
      tableGenerator: ctx.extensionToolAvailability.tableGenerator,
      notationManager: ctx.extensionToolAvailability.notationManager,
    },
    onAction: (command) => ctx.runMenuCommand(command),
    onTurnOff: () => {
      ctx.setSettings((current) => ({ ...current, featureTips: false }));
      ctx.setStatusMessage(
        "Tips are off. Turn them back on in Settings → General → Feature tips.",
      );
    },
  });
  const liteOffer = useLiteOffer(
    ctx.aiSystemCapabilities,
    !ctx.aiWizardOpen && !ctx.showLegalAcceptanceGate && !ctx.whatsNewOpen,
  );
  const {
    openInstalledExtension,
    openExtensionDetails,
    activePath,
    extensionDetailsId,
    acceptLegalPolicies,
    activationTourLaunchNonce,
    activeAiSelectionValue,
    activeDocumentIsLatex,
    activeSidebar,
    aiSidebarExpanded,
    activeTextDocument,
    editorRef,
    aiConfig,
    aiIsDesktop,
    aiSystemCapabilities,
    aiSystemCapabilitiesState,
    aiWizardOpen,
    availableUpdateVersion,
    closeWhatsNewDialog,
    completeAiSetup,
    createDialog,
    engine,
    enterpriseState,
    exportEnterpriseReport,
    extensionCatalog,
    extensionCatalogError,
    extensionCatalogLoading,
    extensionCategoryFilter,
    extensionQuery,
    filteredExtensions,
    handleAddRebuttalItem,
    handleAddRebuttalToSource,
    handleAddReviewChat,
    handleAddReviewComment,
    handleDeleteRebuttalItem,
    handleDeleteReviewChat,
    handleGenerateRebuttalLetter,
    rebuttalLetterPath,
    openRebuttalLetter,
    allProjectEntries,
    handleInsertRebuttalItemIntoTex,
    handleInsertReviewChatIntoTex,
    handleJumpToReviewSelection,
    handleOpenProjectSearchMatch,
    handleUpdateRebuttalItem,
    hasVisibleProject,
    importOverleafProject,
    installExtension,
    installedExtensionIdSet,
    latexDoAiModelMessage,
    legalAcceptanceRequired,
    localAiProviderMode,
    mode,
    nudgeSidebar,
    openExternalLink,
    openPdfFileForReview,
    openProject,
    pdfReviewInputRef,
    prepareActivationTutorial,
    profileOpen,
    projectName,
    projectSearchError,
    projectSearchFiles,
    projectSearchLoading,
    rebuttalItems,
    refreshAiSystemCapabilities,
    refreshProject,
    rememberImportedLatexDoAiModel,
    resetSidebarWidth,
    resolvedAppearance,
    restoreActivationWorkspace,
    revealActivationStep,
    reviewChats,
    selectedImportedCompatibility,
    setAiAccess,
    setAiConfig,
    setDismissedUpdateVersion,
    setEnterpriseState,
    setExtensionCategoryFilter,
    setExtensionQuery,
    setProfileOpen,
    setSettings,
    setSettingsOpen,
    setSettingsTab,
    setStatusMessage,
    settings,
    settingsOpen,
    settingsTab,
    extensionToolInstallation,
    showLegalAcceptanceGate,
    showWelcome,
    sidebarVisible,
    sidebarWidthStyle,
    startSidebarResize,
    updateBannerVisible,
    updateProgressPercent,
    updatingNow,
    viewFullReleaseNotes,
    whatsNew,
    whatsNewOpen,
  } = ctx;
  const statusbarState = statusbarStateFor({
    compileResult: ctx.compileResult,
    sharing: ctx.collaborationState.enabled,
    onlineCopy: ctx.hasVisibleProject && Boolean(ctx.collaborationState.hosted),
    onlineBusy: ctx.collaborationBusy,
    liveConnection: ctx.liveConnection,
    online: networkOnline,
    reading: isReadingAloud(readAloud.status),
  });
  const projectHasFile = (relativePath: string) =>
    allProjectEntries.some(
      (entry) => entry.type === "file" && entry.relativePath === relativePath,
    );
  /** The library is a file on this computer: the browser has none to fill. */
  // A browser has no library of its own.
  const hasLibrary = window.latexdo?.runtime !== "browser";
  const findAuthorPapers = hasLibrary
    ? (author: string) => {
        requestAuthorPapers(author);
        setEnvironment("library");
      }
    : undefined;
  const openLibrary = (id: string) => {
    requestLibrary(id);
    setEnvironment("library");
  };
  const { orcidId, papers: profilePapers } = aiConfig.profile;
  const person = useMemo(
    () => ({ orcid: orcidId, papers: profilePapers }),
    [orcidId, profilePapers],
  );
  const colorStyle = useCustomColor(settings, resolvedAppearance);
  const wallpaperUrl = useWallpaper();
  const wallpaperMoves = moves(wallpaper.use());
  const shellStyle = useMemo(
    () =>
      wallpaperUrl
        ? ({
            ...colorStyle,
            "--wallpaper": `url("${wallpaperUrl}")`,
          } as React.CSSProperties)
        : colorStyle,
    [colorStyle, wallpaperUrl],
  );
  const chat = useMovableChat();
  // Going elsewhere does not stop an answer.
  const aiVisited = useVisited(ctx.environment === "ai");
  const writing = ctx.environment === "write";
  const chatInPanel = sidebarVisible && activeSidebar === "ai" && !aiSidebarExpanded;

  return (
    <div
      className="app-shell"
      onDropCapture={folderDrop.onDropCapture}
      onDragOverCapture={(event) => {
        if (Array.from(event.dataTransfer.types).includes("Files"))
          event.preventDefault();
      }}
      style={shellStyle}
      data-wallpaper={wallpaperUrl ? (wallpaperMoves ? "live" : "still") : undefined}
      data-own-color={colorStyle ? "" : undefined}
      data-theme={settings.colorTheme}
      data-pdf-theme={settings.pdfReadingTheme}
      data-appearance={ctx.appearanceMode}
      data-resolved-appearance={resolvedAppearance}
    >
      <LiveWallpaper dark={resolvedAppearance === "dark"} />
      {folderDrop.dialog}
      {ctx.documentWordCounts && activeTextDocument ? (
        <WordCountDialog
          open={ctx.wordCountOpen}
          fileName={activeTextDocument.relativePath}
          counts={ctx.documentWordCounts}
          projectFiles={ctx.projectWordCounts}
          projectLoading={ctx.citationLibraryLoading}
          offset={ctx.wordCountOffset}
          abstractLimit={settings.maxAbstractWords}
          onClose={() => ctx.setWordCountOpen(false)}
          onNavigate={ctx.revealOutlineLine}
        />
      ) : null}
      <input
        ref={pdfReviewInputRef}
        type="file"
        accept="application/pdf,.pdf"
        hidden
        aria-label="Choose a PDF to review"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) {
            void openPdfFileForReview(file);
          }
        }}
      />
      {aiWizardOpen && (
        <SetupWizard
          initialConfig={aiConfig}
          isDesktop={aiIsDesktop}
          onApplyTheme={(colorTheme, appearanceMode) => {
            keepChosenAppearance();
            setSettings((current) => ({ ...current, colorTheme, appearanceMode }));
          }}
          colorTheme={settings.colorTheme}
          colors={settings}
          onColors={(part) => setSettings((current) => ({ ...current, ...part }))}
          appearance={resolvedAppearance}
          accessibility={settings}
          onAccessibilityChange={(key, on) =>
            setSettings((current) => ({ ...current, [key]: on }))
          }
          onComplete={(config) => {
            completeAiSetup(config);
            // Someone anonymous has no papers to look for.
            if (findAuthorPapers && config.profile.includeInContext)
              offerAuthorPapers(config.profile.displayName, (name) =>
                // Who said which one they are is not asked again.
                findAuthorPapers(config.profile.orcidId || name),
              );
          }}
          systemCapabilities={aiSystemCapabilities}
          systemCapabilitiesState={aiSystemCapabilitiesState}
          onRefreshSystemCapabilities={refreshAiSystemCapabilities}
          onImportedModel={rememberImportedLatexDoAiModel}
          legalAccepted={!legalAcceptanceRequired}
          onAcceptLegal={acceptLegalPolicies}
          onOpenExternal={openExternalLink}
          productName={productConfig.shortName}
          productSetupName={`${productConfig.shortName} Setup`}
        />
      )}
      {showLegalAcceptanceGate && (
        <LegalAcceptanceGate
          onAccept={acceptLegalPolicies}
          onOpenExternal={openExternalLink}
          productName={productConfig.shortName}
        />
      )}
      {!aiWizardOpen && !showLegalAcceptanceGate && !whatsNewOpen ? (
        <Tours
          environment={ctx.environment}
          hasPaper={activeDocumentIsLatex && hasVisibleProject}
          launchNonce={activationTourLaunchNonce}
          onPrepare={prepareActivationTutorial}
          onRestore={restoreActivationWorkspace}
          onRevealStep={revealActivationStep}
          onNeedsPaper={() =>
            setStatusMessage("Open a paper, and the tour starts there.")
          }
        />
      ) : null}
      {profileOpen && (
        <ProfileDialog
          profile={aiConfig.profile}
          onChange={(profile) => setAiConfig((c) => ({ ...c, profile }))}
          onClose={() => setProfileOpen(false)}
          onOpenExternal={openExternalLink}
          onImportOverleafProject={importOverleafProject}
          onFindPapers={
            findAuthorPapers &&
            ((author) => {
              setProfileOpen(false);
              findAuthorPapers(author);
            })
          }
          onOpenLibrary={
            hasLibrary
              ? (id) => {
                  setProfileOpen(false);
                  openLibrary(id);
                }
              : undefined
          }
        />
      )}
      {renderTitlebar(ctx)}

      <div
        inert={ctx.environment !== "write"}
        className={`environment workbench workspace-layout-${aiConfig.layoutPreset} ${ctx.focusMode ? "focus-mode" : ""}`}
        data-layout-preset={aiConfig.layoutPreset}
        data-tour-id="workspace"
      >
        {renderActivityBar(ctx)}

        {sidebarVisible ? (
          activeSidebar === "ai" ? (
            chatInPanel ? (
              renderAiSidebar(ctx, chat)
            ) : null
          ) : (
            <aside
              className={`sidebar ${activeSidebar === "sourceControl" ? "source-control-sidebar" : ""}`}
              data-view={activeSidebar}
              style={sidebarWidthStyle}
            >
              {activeSidebar === "sourceControl" ? null : (
                <div className="sidebar-header">
                  <span>
                    {activeSidebar === "explorer"
                      ? "Explorer"
                      : activeSidebar === "enterprise"
                        ? "Enterprise"
                        : activeSidebar === "reviews"
                          ? "Reviews"
                          : activeSidebar === "checks"
                            ? "Checks"
                            : activeSidebar === "warnings"
                              ? ctx.terminalAllowed
                                ? "Warnings"
                                : "Problems"
                              : activeSidebar === "discussion"
                                ? "Discussion"
                                : "History"}
                  </span>
                  <div>
                    {activeSidebar === "enterprise" ? (
                      <button
                        className="small-icon"
                        onClick={exportEnterpriseReport}
                        title="Export compliance report"
                      >
                        <Download size={14} />
                      </button>
                    ) : null}
                  </div>
                </div>
              )}
              <PanelErrorBoundary key={activeSidebar} name="This panel">
                {activeSidebar === "enterprise" ? (
                  <div className="sidebar-panel enterprise-panel">
                    <EnterpriseDashboard
                      state={enterpriseState}
                      projectName={projectName}
                      activeDocumentPath={activeTextDocument?.relativePath}
                      onChange={setEnterpriseState}
                      onExportReport={exportEnterpriseReport}
                      onStatusMessage={setStatusMessage}
                    />
                  </div>
                ) : activeSidebar === "explorer" ? (
                  <>
                    {/* One slim row, like VS Code: the folder name with its actions. */}
                    <div className="project-heading">
                      <button
                        type="button"
                        className="project-heading-name"
                        onClick={openProject}
                        title={`${projectName} — open another folder`}
                      >
                        <ChevronDown size={13} aria-hidden="true" />
                        <span>{projectName}</span>
                      </button>
                      {hasVisibleProject ? (
                        <div className="project-heading-actions">
                          <button
                            type="button"
                            className="small-icon"
                            onClick={() => ctx.openCreateDialog("file")}
                            title="New File"
                            aria-label="New File"
                          >
                            <FilePlus2 size={14} />
                          </button>
                          <button
                            type="button"
                            className="small-icon"
                            onClick={() => ctx.openCreateDialog("folder")}
                            title="New Folder"
                            aria-label="New Folder"
                          >
                            <FolderPlus size={14} />
                          </button>
                          <button
                            type="button"
                            className="small-icon"
                            onClick={() => void refreshProject()}
                            title="Refresh"
                            aria-label="Refresh"
                          >
                            <RefreshCw size={14} />
                          </button>
                        </div>
                      ) : null}
                    </div>
                    <div
                      className={`file-tree ${
                        hasVisibleProject && mode !== "author" ? "with-review" : ""
                      }`}
                    >
                      {!hasVisibleProject ? (
                        <div className="sidebar-empty-state">
                          No project open. Create a project or open an existing folder.
                        </div>
                      ) : mode === "author" ? (
                        renderFileTree(ctx)
                      ) : (
                        <>
                          {mode === "reviewer" ? (
                            <ReviewSidebar
                              chats={reviewChats}
                              activeChatId={ctx.activeReviewChatId}
                              onAddChat={handleAddReviewChat}
                              onAddComment={handleAddReviewComment}
                              onDeleteChat={(chatId) =>
                                void handleDeleteReviewChat(chatId)
                              }
                              onJumpToSelection={handleJumpToReviewSelection}
                              onInsertIntoTex={(chat) =>
                                void handleInsertReviewChatIntoTex(chat)
                              }
                              onReviewPaper={() => void ctx.reviewPaperWithAi()}
                            />
                          ) : (
                            <RebuttalSidebar
                              items={rebuttalItems}
                              onAddItem={handleAddRebuttalItem}
                              onAddRebuttalToSource={handleAddRebuttalToSource}
                              onUpdateItem={handleUpdateRebuttalItem}
                              onDeleteItem={handleDeleteRebuttalItem}
                              onGenerateLetter={handleGenerateRebuttalLetter}
                              letterPath={rebuttalLetterPath}
                              letterExists={projectHasFile(rebuttalLetterPath)}
                              onOpenLetter={() => void openRebuttalLetter()}
                              onInsertItemIntoTex={handleInsertRebuttalItemIntoTex}
                              feedbackTools={ctx.rebuttalFeedback}
                            />
                          )}
                          {/* Reviewing still needs the project files at hand. */}
                          {renderReviewFiles(ctx)}
                        </>
                      )}
                    </div>
                  </>
                ) : activeSidebar === "sourceControl" ? (
                  renderSidebarPanel(ctx)
                ) : activeSidebar === "reviews" ? (
                  <ReviewSidebar
                    chats={reviewChats}
                    activeChatId={ctx.activeReviewChatId}
                    onAddChat={handleAddReviewChat}
                    onAddComment={handleAddReviewComment}
                    onDeleteChat={(id) => void handleDeleteReviewChat(id)}
                    onJumpToSelection={handleJumpToReviewSelection}
                    onInsertIntoTex={(chat) => void handleInsertReviewChatIntoTex(chat)}
                    onReviewPaper={() => void ctx.reviewPaperWithAi()}
                  />
                ) : activeSidebar === "checks" ? (
                  <ChecksPanel
                    tools={ctx.checksTools}
                    onOpenTool={ctx.setPaperAgentTab}
                  />
                ) : activeSidebar === "warnings" ? (
                  renderWarnings(ctx)
                ) : activeSidebar === "discussion" ? (
                  <DiscussionPanel
                    discussion={ctx.discussion}
                    onOpenLink={openExternalLink}
                    onOpenShare={ctx.openShareDialog}
                  />
                ) : activeSidebar === "history" ? (
                  <HistoryPanel
                    available={ctx.discussion.available}
                    entries={ctx.projectHistory.entries}
                    loading={ctx.projectHistory.loading}
                    error={ctx.projectHistory.error}
                    hasMore={ctx.projectHistory.hasMore}
                    names={ctx.discussion.names}
                    me={ctx.discussion.me}
                    onRefresh={() => void ctx.projectHistory.refresh()}
                    onLoadOlder={() => void ctx.projectHistory.loadOlder()}
                    onOpen={(path, line) =>
                      void ctx.handleOpenProjectSearchMatch({
                        id: `history:${path}:${line}`,
                        path,
                        line,
                        column: 1,
                        endColumn: 1,
                        lineText: "",
                        matchText: "",
                        before: [],
                        after: [],
                      })
                    }
                  />
                ) : null}
              </PanelErrorBoundary>
            </aside>
          )
        ) : null}
        {sidebarVisible && (activeSidebar !== "ai" || chatInPanel) ? (
          <div
            className="sidebar-resize-handle"
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize sidebar"
            title="Drag to resize · double-click to reset"
            tabIndex={0}
            onPointerDown={startSidebarResize}
            onDoubleClick={resetSidebarWidth}
            onKeyDown={nudgeSidebar}
          />
        ) : null}

        {renderMainArea(ctx, chat)}
        {chatInPanel || aiSidebarExpanded || aiVisited ? (
          <MovableChat node={chat}>
            <PanelErrorBoundary name="The AI chat">
              {renderAiChat(ctx)}
            </PanelErrorBoundary>
          </MovableChat>
        ) : null}
      </div>

      <LibraryEnvironment ctx={ctx} chat={chat} />
      <ReviewingEnvironment ctx={ctx} />
      <ToolsEnvironment ctx={ctx} />
      <StatisticsEnvironment ctx={ctx} />
      <AiEnvironment ctx={ctx} chat={chat} />
      <StampOffer
        ready={!aiWizardOpen && !showLegalAcceptanceGate && !whatsNewOpen}
        projectId={hasVisibleProject ? ctx.projectId : null}
        tex={
          ctx.documents.find(({ relativePath }) => relativePath === ctx.rootFile)
            ?.content
        }
        isOn={settings.pdfStamp}
        turnOn={() => setSettings((current) => ({ ...current, pdfStamp: true }))}
      />
      <WordsRecorder
        file={`${ctx.projectId}/${activeTextDocument?.relativePath ?? ""}`}
        words={ctx.documentWordCounts?.total ?? null}
      />
      <WellbeingHost
        name={aiConfig.profile.displayName}
        person={person}
        ready={!aiWizardOpen && !showLegalAcceptanceGate && !whatsNewOpen}
      />

      {updateBannerVisible && availableUpdateVersion ? renderUpdateBanner(ctx) : null}

      <DiscussionNotices discussion={ctx.discussion} />

      <CrashReportPrompt />
      <DeveloperMode beforeLite={ctx.saveEverything} />
      <BlameCard
        onShowChanges={(hash) => {
          const file = ctx.activeTextDocument?.relativePath;
          if (file) void ctx.openGitCommitRevisionDiff(hash, file);
        }}
      />
      <SharingStatusWatcher
        sharing={
          ctx.collaborationState.enabled &&
          ctx.collaborationState.host?.mode !== "local"
        }
        connection={ctx.liveConnection}
      />

      <footer
        className="statusbar"
        data-state={statusbarState}
        data-mode={mode}
        aria-label="Project diagnostics"
      >
        {writing ? renderStatusbarGroup(ctx) : <div className="statusbar-group" />}
        <div className="statusbar-group">
          {readAloud.status !== "idle" && readAloud.toggle ? (
            <button
              type="button"
              className="statusbar-item statusbar-reading"
              data-reading={isReadingAloud(readAloud.status)}
              onClick={readAloud.toggle}
              title={
                isReadingAloud(readAloud.status)
                  ? "Pause listening"
                  : "Resume listening"
              }
              aria-label={
                isReadingAloud(readAloud.status)
                  ? "Pause listening"
                  : "Resume listening"
              }
            >
              {readAloud.status === "playing" ? (
                <span className="statusbar-reading-wave" aria-hidden="true">
                  <span />
                  <span />
                  <span />
                </span>
              ) : (
                <Headphones size={12} aria-hidden="true" />
              )}
              {readAloud.status === "preparing"
                ? "Preparing to read…"
                : readAloud.status === "playing"
                  ? `Reading aloud${readAloud.page ? ` · p. ${readAloud.page}` : ""}`
                  : readAloud.status === "finished"
                    ? "Finished reading"
                    : readAloud.status === "error"
                      ? "Listening stopped"
                      : `Paused${readAloud.page ? ` · p. ${readAloud.page}` : ""}`}
            </button>
          ) : null}
          {writing ? <StatusbarModeMenu mode={mode} onSelect={ctx.setMode} /> : null}
          {writing && ctx.documentWordCounts && activeTextDocument && !showWelcome ? (
            <button
              type="button"
              className="statusbar-item"
              title="Word count for this file, abstract, and sections"
              aria-label="Open word count"
              onClick={() => {
                ctx.setWordCountOffset(null);
                ctx.setWordCountOpen(true);
              }}
            >
              {ctx.documentWordCounts.total.toLocaleString(uiLocale())} words
              {ctx.documentWordCounts.sections.some(
                (section) => section.kind === "abstract",
              )
                ? ` · Abstract ${ctx.documentWordCounts.abstract.toLocaleString(uiLocale())}`
                : ""}
            </button>
          ) : null}
          {writing && activeTextDocument && !showWelcome ? <StatusBarCursor /> : null}
          {writing && activeDocumentIsLatex ? (
            <span className="statusbar-item">{statusbarEngineNames[engine]}</span>
          ) : null}
          {availableUpdateVersion ? (
            <button
              type="button"
              className="statusbar-update"
              onClick={() =>
                setDismissedUpdateVersion(
                  updateBannerVisible ? availableUpdateVersion : null,
                )
              }
              title={`${productConfig.shortName} ${availableUpdateVersion} is available`}
              aria-label={`Update available: ${availableUpdateVersion}`}
              aria-expanded={updateBannerVisible}
            >
              {updatingNow ? (
                <LoaderCircle size={12} className="spin" aria-hidden="true" />
              ) : (
                <Download size={12} aria-hidden="true" />
              )}
              {updatingNow && updateProgressPercent !== null
                ? `Updating ${Math.round(updateProgressPercent)}%`
                : updatingNow
                  ? "Updating"
                  : "Update"}
            </button>
          ) : null}
          <span className="statusbar-item" title={`${productConfig.shortName} version`}>
            v{appVersion}
          </span>
          <NotificationCenter />
        </div>
      </footer>

      {renderShareProjectDialog(ctx)}
      {renderOnlineProjectsDialog(ctx)}

      {createDialog ? renderModalBackdrop(ctx) : null}

      {settingsOpen ? (
        <div className="settings-backdrop">
          <SettingsShell
            activePage={settingsTab}
            onSelectPage={setSettingsTab}
            onClose={() => setSettingsOpen(false)}
            footer={renderSettingsFooter(ctx)}
            pages={[
              {
                id: "editor",
                title: "General",
                icon: Settings,
                group: "",
                content: renderSettingsSectionHeading(ctx),
              },
              {
                id: "extensions",
                title: "Extensions",
                icon: Puzzle,
                group: "",
                content: (
                  <ExtensionsSettings
                    catalog={extensionCatalog}
                    catalogLoading={extensionCatalogLoading}
                    catalogError={extensionCatalogError}
                    query={extensionQuery}
                    onQueryChange={setExtensionQuery}
                    categoryFilter={extensionCategoryFilter}
                    onCategoryFilterChange={setExtensionCategoryFilter}
                    installedExtensionIdSet={installedExtensionIdSet}
                    filteredExtensions={filteredExtensions}
                    onInstallExtension={installExtension}
                    onOpenExtension={openInstalledExtension}
                    detailsId={extensionDetailsId}
                    onShowDetails={openExtensionDetails}
                    onRefresh={() => void ctx.refreshExtensionCatalog()}
                    onUninstallExtension={ctx.uninstallExtension}
                    onOpenExternal={openExternalLink}
                  />
                ),
              },
              {
                id: "wellbeing",
                title: "Well-being",
                icon: HeartPulse,
                group: "",
                content: <WellbeingSettingsPage />,
              },
              {
                id: "news",
                title: "News",
                icon: Newspaper,
                group: "",
                content: (
                  <NewsSettingsPage
                    person={person}
                    onTalk={() => {
                      setSettingsOpen(false);
                      // The reviews have no room for the chat.
                      if (!["library", "ai"].includes(ctx.environment))
                        setEnvironment("write");
                      void askAiAbout(ctx, "needs");
                    }}
                  />
                ),
              },
              {
                id: "accessibility",
                title: "Accessibility",
                icon: Accessibility,
                group: "",
                content: renderAccessibilitySettings(ctx),
              },
              {
                id: "ai",
                title: "AI Assistant",
                icon: Sparkles,
                group: "",
                content: (
                  <div className="ai-settings-panel">
                    <div className="settings-section-heading">
                      <strong>Model</strong>
                    </div>
                    {renderAiSelectionCard(ctx)}

                    {activeAiSelectionValue === "customize" ? (
                      <div className="ai-customize-panel">
                        {renderAiCustomizePanel(ctx)}
                        {aiConfig.provider === "cloud" ? renderCloudForm(ctx) : null}
                        {aiConfig.provider === "ollama" ? renderCloudForm2(ctx) : null}
                      </div>
                    ) : null}
                    {activeAiSelectionValue === "customize" &&
                    aiConfig.provider === "local" &&
                    localAiProviderMode === "local-model" &&
                    selectedImportedCompatibility ? (
                      <p className="settings-hint compact">
                        {selectedImportedCompatibility.state === "compatible"
                          ? `Estimated memory: ${formatRam(
                              selectedImportedCompatibility.estimatedRamBytes ?? 0,
                            )}. Tool support: unknown.`
                          : selectedImportedCompatibility.state === "memory-pressure"
                            ? `Temporarily unavailable: estimated memory ${formatRam(
                                selectedImportedCompatibility.estimatedRamBytes ?? 0,
                              )}, currently available ${formatRam(
                                selectedImportedCompatibility.availableRamBytes ?? 0,
                              )}.`
                            : selectedImportedCompatibility.state === "unsupported"
                              ? `Not supported: ${selectedImportedCompatibility.reason ?? "estimated memory exceeds this machine."}`
                              : "Compatibility unknown. Advanced users may still try this model."}
                      </p>
                    ) : null}
                    {latexDoAiModelMessage && aiConfig.provider === "local" ? (
                      <p className="settings-hint compact">{latexDoAiModelMessage}</p>
                    ) : null}

                    <div className="settings-section-heading">
                      <strong>Context access</strong>
                    </div>
                    <label className="settings-row settings-toggle">
                      <span>
                        <strong>Chat history</strong>
                      </span>
                      <input
                        type="checkbox"
                        checked={aiConfig.access.chatHistory}
                        onChange={(event) =>
                          setAiAccess("chatHistory", event.target.checked)
                        }
                      />
                    </label>
                    <label className="settings-row settings-toggle">
                      <span>
                        <strong>Current editor</strong>
                      </span>
                      <input
                        type="checkbox"
                        checked={aiConfig.access.currentEditor}
                        onChange={(event) =>
                          setAiAccess("currentEditor", event.target.checked)
                        }
                      />
                    </label>
                    <label className="settings-row settings-toggle">
                      <span>
                        <strong>Project files</strong>
                      </span>
                      <input
                        type="checkbox"
                        checked={aiConfig.access.projectFiles}
                        onChange={(event) =>
                          setAiAccess("projectFiles", event.target.checked)
                        }
                      />
                    </label>
                    <label className="settings-row settings-toggle">
                      <span>
                        <strong>Bibliography and citations</strong>
                      </span>
                      <input
                        type="checkbox"
                        checked={aiConfig.access.bibliography}
                        onChange={(event) =>
                          setAiAccess("bibliography", event.target.checked)
                        }
                      />
                    </label>
                    <label className="settings-row settings-toggle">
                      <span>
                        <strong>Researcher profile</strong>
                      </span>
                      <input
                        type="checkbox"
                        checked={aiConfig.access.researcherProfile}
                        onChange={(event) =>
                          setAiAccess("researcherProfile", event.target.checked)
                        }
                      />
                    </label>
                    <label className="settings-row settings-toggle">
                      <span>
                        <strong>Online research</strong>
                        <small>
                          The assistant can search OpenAlex, Crossref, arXiv, Europe
                          PMC, HAL, Wikipedia, GitHub and Zenodo. Your search words are
                          sent to them; your files are not.
                        </small>
                      </span>
                      <input
                        type="checkbox"
                        checked={aiConfig.access.onlineResearch}
                        onChange={(event) =>
                          setAiAccess("onlineResearch", event.target.checked)
                        }
                      />
                    </label>

                    <div className="settings-section-heading">Writing assistance</div>
                    <label className="settings-row settings-toggle">
                      <span>
                        <strong>Intelligent completion</strong>
                        <small>
                          Off by default. When on, grey AI text continues what you are
                          writing and the editor predicts repeat edits; the word list
                          then opens only with Ctrl+Space. Tab accepts, ⌘/Ctrl+→ accepts
                          one word, Esc hides it and ⌥/Alt+\ asks for a suggestion now.
                          Plain word completion is under General.
                        </small>
                      </span>
                      <input
                        type="checkbox"
                        checked={settings.intelligentCompletion}
                        onChange={(event) =>
                          setSettings((current) => ({
                            ...current,
                            intelligentCompletion: event.target.checked,
                          }))
                        }
                      />
                    </label>

                    <VoiceSettingsSection aiConfig={aiConfig} />

                    <div className="settings-section-heading">AI edit safety</div>
                    <label className="settings-row settings-toggle">
                      <span>
                        <strong>Ask before the assistant edits files</strong>
                        <small>
                          {aiConfig.autoApproveEdits
                            ? "Edits from the AI chat are applied right away. You can still undo them in the editor."
                            : "Each edit from the AI chat is shown for approval before it is applied."}
                        </small>
                      </span>
                      <input
                        type="checkbox"
                        checked={!aiConfig.autoApproveEdits}
                        onChange={(event) =>
                          setAiConfig((current) => ({
                            ...current,
                            autoApproveEdits: !event.target.checked,
                          }))
                        }
                      />
                    </label>
                  </div>
                ),
              },
              {
                id: "language",
                title: "Language",
                icon: Globe,
                group: "Writing",
                content: renderSettingsSectionHeading2(ctx),
              },
              {
                id: "library",
                title: "Reference Library",
                icon: LibraryBig,
                group: "Writing",
                content: <LibrarySettings />,
              },
              {
                id: "conference",
                title: "Conference Checker",
                icon: GraduationCap,
                group: "Checks",
                content: renderSettingsSectionHeading3(ctx),
              },
              ...(extensionToolInstallation.projectBibliography
                ? [
                    {
                      id: "citation",
                      title: "Citation Assistant",
                      icon: Quote,
                      group: "Checks",
                      content: renderSettingsSectionHeading4(ctx),
                    },
                  ]
                : []),
              {
                id: "structure",
                title: "Structure Assistant",
                icon: ListTree,
                group: "Checks",
                content: renderSettingsSectionHeading5(ctx),
              },
              {
                id: "reproducibility",
                title: "Reproducibility",
                icon: FlaskConical,
                group: "Checks",
                content: renderSettingsSectionHeading6(ctx),
              },
              {
                id: "acronym",
                title: "Acronym Manager",
                icon: CaseSensitive,
                group: "Checks",
                content: renderSettingsSectionHeading7(ctx),
              },
              ...(extensionToolInstallation.notationManager
                ? [
                    {
                      id: "notation",
                      title: "Notation",
                      icon: Sigma,
                      group: "Checks",
                      content: renderSettingsSectionHeading10(ctx),
                    },
                  ]
                : []),
              {
                id: "pdf",
                title: "PDF Compliance",
                icon: FileCheck2,
                group: "Checks",
                content: renderSettingsSectionHeading11(ctx),
              },
              {
                id: "doctor",
                title: "Error Doctor",
                icon: Stethoscope,
                group: "Build",
                content: renderSettingsSectionHeading8(ctx),
              },
              ...(extensionToolInstallation.tikzConverter
                ? [
                    {
                      id: "tikz",
                      title: "TikZ Converter",
                      icon: PencilRuler,
                      group: "Tools",
                      content: renderSettingsSectionHeading9(ctx),
                    },
                  ]
                : []),
              {
                id: "application",
                title: "About",
                icon: Info,
                group: "Application",
                content: renderSettingsSectionHeading12(ctx),
              },
            ]}
          />
        </div>
      ) : null}

      <UpdateScreen />
      {hasVisibleProject ? (
        <FindPanel
          files={projectSearchFiles}
          activeFile={
            activeTextDocument
              ? {
                  path: normalizeRelativePath(activeTextDocument.relativePath),
                  content: activeTextDocument.content,
                }
              : null
          }
          loading={projectSearchLoading}
          error={projectSearchError}
          onOpenMatch={(match) => {
            void handleOpenProjectSearchMatch(match, { focus: false });
          }}
          onClosed={() => editorRef.current?.focus()}
        />
      ) : null}
      {ctx.pdfResults ? (
        <PdfResultsDialog
          report={ctx.pdfResults}
          onClose={() => ctx.setPdfResults(null)}
          onUseBaselines={ctx.savePdfBaselines}
          onOpenPaper={ctx.openedPaperFromPdf}
        />
      ) : null}
      {ctx.experimentOpen ? (
        <PaperExperimentPanel
          aiConfig={ctx.aiConfig}
          onOpenAiSettings={ctx.openAiSettings}
          given={ctx.experimentRequest}
          onClose={ctx.closeExperimentPanel}
        />
      ) : null}
      {ctx.paperAgentTab && ctx.paperAgentsHost ? (
        <PaperAgentsPanel
          key={ctx.paperAgentsHost.projectId}
          tab={ctx.paperAgentTab}
          onTab={ctx.setPaperAgentTab}
          host={ctx.paperAgentsHost}
          onClose={() => ctx.setPaperAgentTab(null)}
          hidden={ctx.environment !== "write"}
        />
      ) : null}
      {ctx.paperUpdate ? (
        <UpdatePaperDialog
          {...ctx.paperUpdate}
          onClose={() => ctx.setPaperUpdate(null)}
          onUpdate={ctx.updatePaper}
        />
      ) : null}
      {ctx.linkedResultsUpdate ? (
        <LinkedResultsDialog
          {...ctx.linkedResultsUpdate}
          onClose={ctx.closeLinkedResults}
          onAccepted={() => void ctx.linkedResultsAccepted()}
        />
      ) : null}
      <KeyboardShortcutsDialog
        open={ctx.shortcutsOpen}
        onClose={() => ctx.setShortcutsOpen(false)}
      />
      {whatsNewOpen && whatsNew ? (
        <WhatsNew
          result={whatsNew}
          onClose={closeWhatsNewDialog}
          onViewFullNotes={viewFullReleaseNotes}
        />
      ) : null}
      {liteOffer.shown && aiSystemCapabilities ? (
        <LiteOffer
          computer={aiSystemCapabilities}
          save={ctx.saveEverything}
          onAnswer={liteOffer.answer}
        />
      ) : featureTips.tip?.id === followInvite.id ? (
        <FollowInviteCard
          onFollow={(url) => {
            featureTips.accept();
            ctx.openExternalLink(url);
          }}
          onLater={featureTips.later}
          onNever={featureTips.never}
        />
      ) : featureTips.tip ? (
        <FeatureTipCard
          tip={featureTips.tip}
          onAccept={featureTips.accept}
          onLater={featureTips.later}
          onTurnOff={featureTips.turnOff}
        />
      ) : null}
    </div>
  );
}
