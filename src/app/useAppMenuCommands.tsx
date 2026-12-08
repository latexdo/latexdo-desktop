import { figureToTikzExtensionId } from "../extensions";
import { useCallback, useEffect, useRef, useState } from "react";
import { FileText } from "lucide-react";
import { requestFind } from "../components/FindPanel";
import { openPdfDiff } from "../features/pdfDiff/pdfDiffStore";
import { emitProductEvent } from "../features/onboarding/core/ProductEvents";
import { flattenEntries } from "../features/project/projectUtils";
import { toolTabIds, type ToolTabKey } from "../features/workspace/toolTabs";
import type { LayoutPreset } from "../features/ai/aiConfig";
import type { LatexToolbarCommand, PanelKind, SidebarView } from "./appShared";
import { isTextDocument } from "./appShared";
import type { AppCtx20 } from "./appContext";
import type { ViewLayoutMode } from "./useAppViewLayout";

const editorCommandPrefix = "editor:";

const sidebarCommands: Record<string, SidebarView> = {
  "view.explorer": "explorer",
  "view.sourceControl": "sourceControl",
  "view.extensions": "extensions",
  "view.ai": "ai",
  "view.discussion": "discussion",
  "view.history": "history",
};

const panelCommands: Record<string, PanelKind> = {
  "view.problems": "problems",
  "view.output": "output",
  "view.terminal": "terminal",
};

const layoutCommands: Record<string, LayoutPreset> = {
  "view.layout.focus": "focus",
  "view.layout.balanced": "balanced",
  "view.layout.power": "power",
};

const viewModeCommands: Record<string, ViewLayoutMode> = {
  "view.mode.split": "split",
  "view.mode.editor": "editor",
  "view.mode.pdf": "pdf",
};

const insertCommands: Record<string, LatexToolbarCommand> = {
  "insert.underline": "underline",
  "insert.math": "math",
  "insert.section": "section",
  "insert.subsection": "subsection",
  "insert.equation": "equation",
  "insert.itemize": "itemize",
  "insert.enumerate": "enumerate",
  "insert.cite": "cite",
  "insert.ref": "ref",
  "insert.href": "href",
  "insert.formatTable": "formatTable",
};

/**
 * Carries out the application menu (File, Edit, Selection, View, Go, Build,
 * Insert, Tools, Help). The main process owns the menu and its shortcuts and
 * sends each chosen item here by id.
 */
export function useAppMenuCommands(ctx: AppCtx20) {
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const runMenuCommandRef = useRef<(command: string) => void>(() => undefined);
  // The listener is registered once; commands always see the latest state.
  const latest = useRef(ctx);
  latest.current = ctx;

  useEffect(() => {
    const runEditorAction = (actionId: string) => {
      const editor = latest.current.editorRef.current;
      if (!editor) {
        latest.current.setStatusMessage("Open a file in the editor first.");
        return;
      }
      editor.focus();
      void editor.getAction(actionId)?.run();
    };

    const goToFile = async () => {
      const { askQuickPick, projectEntries, hideProjectEntries, openDocument } =
        latest.current;
      const files = hideProjectEntries
        ? []
        : flattenEntries(projectEntries).filter((entry) => entry.type === "file");
      if (!files.length) {
        latest.current.setStatusMessage("Open a project to go to its files.");
        return;
      }
      const choice = await askQuickPick({
        title: "Go to File",
        placeholder: "Search files by name",
        items: files.map((entry) => ({
          id: entry.path,
          label: entry.name,
          description: entry.relativePath,
          icon: <FileText size={14} />,
        })),
      });
      const entry = files.find((file) => file.path === choice?.item?.id);
      if (entry) {
        await openDocument(entry);
      }
    };

    const stepTab = (offset: number) => {
      const tabs = latest.current.workspaceTabs;
      if (tabs.length < 2) return;
      const index = Math.max(
        0,
        tabs.findIndex((tab) => tab.active),
      );
      tabs[(index + offset + tabs.length) % tabs.length].onSelect();
    };

    const saveAll = async () => {
      const { documentsRef, saveDocument, setStatusMessage } = latest.current;
      const dirty = documentsRef.current.filter(
        (document) =>
          isTextDocument(document) && document.content !== document.savedContent,
      );
      for (const document of dirty) {
        await saveDocument(document);
      }
      setStatusMessage(
        dirty.length
          ? `Saved ${dirty.length} file${dirty.length === 1 ? "" : "s"}`
          : "All files are saved.",
      );
    };

    const changeResearchSpace = async (
      change: (
        projectId: string,
        projectName: string,
      ) => Promise<Awaited<ReturnType<typeof window.latexdo.saveResearchSpaceAs>>>,
      doneMessage: string,
    ) => {
      const {
        projectId,
        projectName,
        hideProjectEntries,
        loadProject,
        setStatusMessage,
      } = latest.current;
      if (!projectId || hideProjectEntries) {
        setStatusMessage("Open a project first.");
        return;
      }
      const project = await change(projectId, projectName);
      if (project) {
        await loadProject(project, false, false);
        setStatusMessage(doneMessage);
      }
    };

    const run = async (command: string) => {
      const c = latest.current;
      if (c.requireLegalAcceptance()) return;
      // Tells feature tips what has been used.
      emitProductEvent({ type: "command:run", command });

      if (command.startsWith(editorCommandPrefix)) {
        runEditorAction(command.slice(editorCommandPrefix.length));
        return;
      }
      if (command in sidebarCommands) {
        c.openSidebar(sidebarCommands[command]);
        return;
      }
      if (command in panelCommands) {
        c.openPanel(panelCommands[command]);
        return;
      }
      if (command in layoutCommands) {
        c.applyLayoutPreset(layoutCommands[command]);
        return;
      }
      if (command in viewModeCommands) {
        await c.setLayoutMode(viewModeCommands[command]);
        return;
      }
      if (command in insertCommands) {
        c.editorRef.current?.focus();
        c.applyLatexToolbarCommand(insertCommands[command]);
        return;
      }
      if (command.startsWith("view.tool.")) {
        const key = command.slice("view.tool.".length) as ToolTabKey;
        if (key === "tikzConverter" && !c.extensionToolAvailability.tikzConverter) {
          // An extension: show its store page so it can be installed (or enabled).
          c.openExtensionDetails(figureToTikzExtensionId);
          c.setStatusMessage(
            c.extensionToolInstallation.tikzConverter
              ? "Turn on the Figure → TikZ Converter in Settings to use it."
              : "The Figure → TikZ Converter is an extension. Install it to use it.",
          );
          return;
        }
        if (key in toolTabIds) c.openToolTab(toolTabIds[key]);
        return;
      }

      switch (command) {
        case "app.settings":
          c.setSettingsOpen(true);
          return;
        case "file.newProject":
          await c.createProject();
          return;
        case "file.newResearchSpace":
          await c.createResearchSpace();
          return;
        case "file.saveResearchSpaceAs":
          await changeResearchSpace(
            window.latexdo.saveResearchSpaceAs,
            "Research Space saved",
          );
          return;
        case "file.addFolderToResearchSpace":
          await changeResearchSpace(
            window.latexdo.addFolderToResearchSpace,
            "Folder added to the Research Space",
          );
          return;
        case "file.save":
          await c.saveActiveAndCompile();
          return;
        case "file.saveAll":
          await saveAll();
          return;
        case "file.reloadFromDisk":
          await c.reloadOpenDocumentsFromDisk({ includeUnsaved: true });
          return;
        case "file.share":
          c.openShareDialog();
          return;
        case "file.onlineProjects":
          c.setOnlineProjectsOpen(true);
          return;
        case "file.exportSharedProject":
          await c.exportSharedProject();
          return;
        case "edit.find":
        case "edit.findInFiles": {
          const scope = command === "edit.findInFiles" ? "project" : "file";
          const editor = c.editorRef.current;
          if (editor?.hasTextFocus()) {
            // The editor's own action seeds the query from its selection.
            runEditorAction(
              scope === "project" ? "latexdo.findInFiles" : "latexdo.find",
            );
          } else {
            requestFind({ scope });
          }
          return;
        }
        case "view.toggleSidebar":
          // The menu owns Cmd/Ctrl+B; while writing in the visual editor it
          // means Bold, as in a word processor.
          if (document.activeElement?.closest("[data-visual-editor]")) {
            document.execCommand("bold");
            return;
          }
          c.toggleSidebar();
          return;
        case "view.togglePanel":
          c.togglePanel();
          return;
        case "view.togglePreview":
          await c.togglePreview();
          return;
        case "view.toggleFocusMode":
          c.toggleFocusMode();
          return;
        case "view.resetPaneSizes":
          c.resetPaneSizes();
          return;
        case "view.toggleWordWrap":
          c.setSettings((current) => ({ ...current, wordWrap: !current.wordWrap }));
          return;
        case "view.toggleMinimap":
          c.setSettings((current) => ({ ...current, minimap: !current.minimap }));
          return;
        case "go.file":
          await goToFile();
          return;
        case "go.nextTab":
          stepTab(1);
          return;
        case "go.previousTab":
          stepTab(-1);
          return;
        case "go.syncPdf":
          await c.handleEditorCursorToPdf();
          return;
        case "build.compile":
          await c.compile();
          return;
        case "build.stop":
          await c.cancelCompile();
          return;
        case "build.downloadPdf":
          await c.downloadPdf();
          return;
        case "build.comparePdf":
          openPdfDiff({ kind: "picker" });
          return;
        case "tools.reviewPaper":
          await c.reviewPaperWithAi();
          return;
        case "tools.reviewPdf":
          c.reviewPaper();
          return;
        case "tools.proofread":
          await c.runProofreading();
          return;
        case "tools.aiSettings":
          c.openAiSettings();
          return;
        case "help.welcome":
          c.showWelcomePage();
          return;
        case "help.shortcuts":
          setShortcutsOpen(true);
          return;
      }
    };

    const runReporting = (command: string) => {
      void run(command).catch((error: unknown) => {
        latest.current.setStatusMessage(
          error instanceof Error ? error.message : "That command did not complete.",
        );
      });
    };
    runMenuCommandRef.current = runReporting;
    const unsubscribe = window.latexdo.onMenuCommand(runReporting);
    return () => {
      runMenuCommandRef.current = () => undefined;
      unsubscribe();
    };
  }, []);

  /** Runs a menu command from inside the app (e.g. a feature tip's button). */
  const runMenuCommand = useCallback(
    (command: string) => runMenuCommandRef.current(command),
    [],
  );

  return { shortcutsOpen, setShortcutsOpen, runMenuCommand };
}
