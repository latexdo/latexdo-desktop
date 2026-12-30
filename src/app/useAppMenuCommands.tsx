import { setEnvironment, type Environment } from "../features/environments/environment";
import { grammarConsentMessage } from "../features/proofreading/proofreading";
import { notify } from "../features/notifications/notifications";
import { figureToTikzExtensionId } from "../extensions";
import { useCallback, useEffect, useRef, useState } from "react";
import { FileText } from "lucide-react";
import type { OpenDocument, OpenProject } from "../types";
import type { PdfResultsReport } from "../../electron/linkedResultsPdf";
import type { LinkedResult, LinkedResultsReport } from "../../electron/linkedResults";
import { describeLinkedResult, describeReuse } from "../checks/linkedResults";
import { applyPaperDates, findPaperDates } from "../features/paperUpdate/paperDates";
import type { PaperUpdate } from "../features/paperUpdate/UpdatePaperDialog";
import { requestFind } from "../components/FindPanel";
import { openPdfDiff } from "../features/pdfDiff/pdfDiffStore";
import { emitProductEvent } from "../features/onboarding/core/ProductEvents";
import { flattenEntries } from "../features/project/projectUtils";
import { toolTabIds, type ToolTabKey } from "../features/workspace/toolTabs";
import type { LayoutPreset } from "../features/ai/aiConfig";
import type { LatexToolbarCommand, PanelKind, SidebarView } from "./appShared";
import { isTextDocument } from "./appShared";
import type { ExperimentRequest } from "../features/paperExperiment/PaperExperimentPanel";
import type { AppCtx20 } from "./appContext";
import type { PaperAgentTab } from "../features/paperAgents/PaperAgentsPanel";
import type { ViewLayoutMode } from "./useAppViewLayout";

const editorCommandPrefix = "editor:";

const sidebarCommands: Record<string, SidebarView> = {
  "view.explorer": "explorer",
  "view.sourceControl": "sourceControl",
  "view.ai": "ai",
  "view.discussion": "discussion",
  "view.history": "history",
  "view.checks": "checks",
  "view.warnings": "warnings",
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

const paperAgentCommands: Record<string, PaperAgentTab> = {
  "tools.checkClaims": "claims",
  "tools.suggestReferences": "references",
  "tools.checkSubmission": "submission",
  "tools.checkArtifacts": "artifacts",
  "tools.paperVersions": "versions",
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

const environmentPrefix = "view.environment.";
/** Commands that mean the same in the library and among the reviews. */
const staysInPlace =
  /^(?:app\.|help\.shortcuts|tools\.(?:reviewPdf|aiSettings)|view\.extensions|edit\.|file\.save|view\.toggle(?:WordWrap|Minimap))/;

/** Scripts read the disk, not the editor. The paper's text does not matter. */
const unsavedScriptFile = (documents: OpenDocument[]) =>
  documents.find(
    (document) =>
      isTextDocument(document) &&
      document.content !== document.savedContent &&
      !/\.(tex|ltx|bib|sty|cls)$/i.test(document.relativePath),
  );

/**
 * Carries out the application menu (File, Edit, Selection, View, Go, Build,
 * Insert, Tools, Help). The main process owns the menu and its shortcuts and
 * sends each chosen item here by id.
 */
export function useAppMenuCommands(ctx: AppCtx20) {
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [linkedResultsUpdate, setLinkedResultsUpdate] = useState<{
    projectId: string;
    rootFile: string;
    results: LinkedResult[];
    embedding: LinkedResultsReport["embedding"];
    /** Part of updating the whole paper: every result, without asking which. */
    wholePaper?: boolean;
  } | null>(null);
  const [paperUpdate, setPaperUpdate] = useState<PaperUpdate | null>(null);
  const [pdfResults, setPdfResults] = useState<
    (PdfResultsReport & { fileName: string; inspectionId: string }) | null
  >(null);
  const [experimentOpen, setExperimentOpen] = useState(false);
  const [experimentRequest, setExperimentRequest] = useState<ExperimentRequest | null>(
    null,
  );
  /** Runs the experiment of a paper that is open; one at a time. */
  const runExperimentOf = (request: ExperimentRequest) => {
    if (experimentOpen) {
      notify("Close the experiment that is open first.", { source: "Review" });
      return;
    }
    setExperimentRequest(request);
    setExperimentOpen(true);
  };
  const closeExperimentPanel = () => {
    setExperimentOpen(false);
    setExperimentRequest(null);
  };
  const [paperAgentTab, setPaperAgentTab] = useState<PaperAgentTab | null>(null);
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
      const action = editor.getAction(actionId);
      if (!action?.isSupported()) {
        const needsSelection = /selection/i.test(actionId) && !!action;
        latest.current.setStatusMessage(
          needsSelection
            ? "Select some text first."
            : "Open a LaTeX file to use this command.",
        );
        return;
      }
      void action.run();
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

    const recordResults = async () => {
      const c = latest.current;
      const { projectId, rootFile, setStatusMessage } = c;
      if (!projectId || c.hideProjectEntries) {
        setStatusMessage("Open a project first.");
        return;
      }
      const report = await window.latexdo.getLinkedResults(projectId, rootFile);
      if (!report.exists) {
        setStatusMessage(
          "Add a latexdo-results.json to the paper folder to link its results.",
        );
        return;
      }
      const recordable = report.results.filter((result) =>
        ["outdated", "changed", "unrecorded"].includes(result.status),
      );
      if (!recordable.length) {
        const blocked = report.results.some((result) => result.status !== "current");
        setStatusMessage(
          report.problems[0] ??
            (blocked
              ? "Some results have no readable script or data. See Problems."
              : "All linked results are up to date."),
        );
        return;
      }
      const allId = "all results";
      const choice = await c.askQuickPick({
        title: "Record Linked Results",
        placeholder: "Which values come from the current script and data?",
        items: [
          ...recordable.map((result) => ({
            id: result.name,
            label: result.name,
            description: result.value,
            detail: describeLinkedResult(result),
          })),
          ...(recordable.length > 1
            ? [{ id: allId, label: `All ${recordable.length} results` }]
            : []),
        ],
      });
      const picked = choice?.item?.id;
      if (!picked) return;
      const unsaved = latest.current.documentsRef.current.some(
        (document) =>
          isTextDocument(document) &&
          /(^|\/)latexdo-results\.json$/.test(document.relativePath) &&
          document.content !== document.savedContent,
      );
      if (unsaved) {
        setStatusMessage("Save latexdo-results.json first.");
        return;
      }
      const names =
        picked === allId ? recordable.map((result) => result.name) : [picked];
      const recorded = await window.latexdo.recordLinkedResults(
        projectId,
        rootFile,
        names,
      );
      await latest.current.reloadOpenDocumentsFromDisk();
      latest.current.recheckLinkedResults();
      setStatusMessage(
        `Recorded ${names.length} result${names.length === 1 ? "" : "s"}.${describeReuse(report, recorded)}`,
      );
    };

    const askToUpdatePaper = async () => {
      const c = latest.current;
      if (!c.projectId || c.hideProjectEntries) {
        c.setStatusMessage("Open a project first.");
        return;
      }
      const [source, report] = await Promise.all([
        c.readPaperFile(c.rootFile),
        window.latexdo.getLinkedResults(c.projectId, c.rootFile),
      ]);
      setPaperUpdate({
        dates: findPaperDates(source ?? "", new Date()),
        results: report.results.filter((item) => item.command && item.inputs.length)
          .length,
      });
    };

    const updateResults = async () => {
      const c = latest.current;
      const { projectId, rootFile, setStatusMessage } = c;
      if (!projectId || c.hideProjectEntries) {
        setStatusMessage("Open a project first.");
        return;
      }
      const unsaved = unsavedScriptFile(c.documentsRef.current);
      if (unsaved) {
        setStatusMessage(`Save ${unsaved.relativePath} first.`);
        return;
      }
      const report = await window.latexdo.getLinkedResults(projectId, rootFile);
      if (!report.exists) {
        setStatusMessage(
          "Add a latexdo-results.json to the paper folder to link its results.",
        );
        return;
      }
      const results = report.results.filter(
        (result) => result.command && result.inputs.length,
      );
      if (!results.length) {
        setStatusMessage(
          report.problems[0] ??
            'Give a result a "script" in latexdo-results.json first.',
        );
        return;
      }
      setLinkedResultsUpdate({
        projectId,
        rootFile,
        results,
        embedding: report.embedding,
      });
    };

    const run = async (command: string) => {
      const c = latest.current;
      if (c.requireLegalAcceptance()) return;
      // Tells feature tips what has been used.
      emitProductEvent({ type: "command:run", command });

      if (command.startsWith(environmentPrefix)) {
        setEnvironment(command.slice(environmentPrefix.length) as Environment);
        return;
      }
      // The rest is done to the paper, so that is where it is shown.
      if (!staysInPlace.test(command)) setEnvironment("write");

      if (command.startsWith(editorCommandPrefix)) {
        runEditorAction(command.slice(editorCommandPrefix.length));
        return;
      }
      if (command === "view.extensions") {
        c.openExtensionDetails("");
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
      if (command in paperAgentCommands) {
        if (!c.projectId || c.hideProjectEntries) {
          c.setStatusMessage("Open a project first.");
          return;
        }
        setPaperAgentTab(paperAgentCommands[command]);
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
        case "tools.updatePaper":
          await askToUpdatePaper();
          return;
        case "tools.updateResults":
          await updateResults();
          return;
        case "tools.inspectPdfResults": {
          const open = Boolean(c.projectId) && !c.hideProjectEntries;
          const report = await window.latexdo.inspectPdfResults(
            open ? c.projectId : null,
            open ? c.rootFile : null,
          );
          if (report) setPdfResults(report);
          return;
        }
        case "tools.runExperiment":
          setExperimentOpen(true);
          return;
        case "tools.recordResults":
          await recordResults();
          return;
        case "tools.proofread":
          if (c.proofreadingSettings && !c.proofreadingSettings.enabled) {
            if (
              !window.confirm(grammarConsentMessage(c.proofreadingSettings.serverUrl))
            )
              return;
            await c.saveProofreadingSettings({
              ...c.proofreadingSettings,
              enabled: true,
            });
          }
          // Asked for by hand, so the answer is shown, not only listed.
          notify(await c.runProofreading(), { popup: true });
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

  /** Before the window is loaded anew. Throws when a file could not be saved. */
  const saveEverything = useCallback(async () => {
    const { documentsRef, saveDocument } = latest.current;
    for (const document of documentsRef.current)
      if (isTextDocument(document) && document.content !== document.savedContent)
        await saveDocument(document);
  }, []);

  /** Date first, then the numbers, and the PDF last so that it shows both. */
  const updatePaper = useCallback(
    async (choice: { dates: boolean; results: boolean }) => {
      const c = latest.current;
      const { projectId, rootFile } = c;
      if (!projectId) return;
      const unsaved = choice.results && unsavedScriptFile(c.documentsRef.current);
      if (unsaved) throw new Error(`Save ${unsaved.relativePath} first.`);
      if (choice.dates) {
        const isRoot = (document: { relativePath: string }) =>
          document.relativePath === rootFile;
        const active = c.documentsRef.current.find(
          (document) => document.path === c.activePathRef.current,
        );
        const editor = c.editorRef.current;
        const model = editor?.getModel();
        if (editor && model && active && isRoot(active)) {
          // In the editor, so Undo takes it back and co-authors see it.
          const dates = findPaperDates(model.getValue(), new Date());
          editor.pushUndoStop();
          editor.executeEdits(
            "latexdo-update-paper",
            dates.map(({ start, end, after }) => {
              const from = model.getPositionAt(start);
              const to = model.getPositionAt(end);
              return {
                range: {
                  startLineNumber: from.lineNumber,
                  startColumn: from.column,
                  endLineNumber: to.lineNumber,
                  endColumn: to.column,
                },
                text: after,
              };
            }),
          );
          editor.pushUndoStop();
        } else {
          if (c.collaborationState.enabled || c.collaborationState.hosted)
            throw new Error(
              `Open ${rootFile} first, so your co-authors see the change.`,
            );
          const open = c.documentsRef.current.find(isRoot);
          if (open && isTextDocument(open) && open.content !== open.savedContent)
            await c.saveDocument(open);
          const source = await window.latexdo.readFile(projectId, rootFile);
          await window.latexdo.writeFile(
            projectId,
            rootFile,
            applyPaperDates(source, findPaperDates(source, new Date())),
          );
          await c.reloadOpenDocumentsFromDisk();
        }
      }
      if (choice.results) {
        const report = await window.latexdo.getLinkedResults(projectId, rootFile);
        setPaperUpdate(null);
        setLinkedResultsUpdate({
          projectId,
          rootFile,
          results: report.results.filter((item) => item.command && item.inputs.length),
          embedding: report.embedding,
          wholePaper: true,
        });
        return;
      }
      setPaperUpdate(null);
      // The editor hands over its new text first.
      await new Promise((resolve) => setTimeout(resolve));
      await latest.current.compile();
    },
    [],
  );

  /** Left without new numbers: the paper still gets its PDF with the new date. */
  const closeLinkedResults = useCallback(() => {
    const whole = linkedResultsUpdate?.wholePaper;
    setLinkedResultsUpdate(null);
    if (whole) void latest.current.compile();
  }, [linkedResultsUpdate]);

  const linkedResultsAccepted = useCallback(async () => {
    const accepted = linkedResultsUpdate;
    setLinkedResultsUpdate(null);
    const c = latest.current;
    // Another project may have been opened meanwhile.
    if (!accepted || c.projectId !== accepted.projectId) return;
    await c.reloadOpenDocumentsFromDisk();
    c.recheckLinkedResults();
    await c.compile();
    const report = await window.latexdo.getLinkedResults(
      accepted.projectId,
      accepted.rootFile,
    );
    const reuse = describeReuse(accepted, report).trim();
    if (reuse) c.setStatusMessage(reuse);
  }, [linkedResultsUpdate]);

  const savePdfBaselines = useCallback(
    async (choices: Array<{ result: string; compareWith: string }>) => {
      const c = latest.current;
      if (!pdfResults || !c.projectId) return;
      const unsaved = c.documentsRef.current.some(
        (document) =>
          isTextDocument(document) &&
          /(^|\/)latexdo-results\.json$/.test(document.relativePath) &&
          document.content !== document.savedContent,
      );
      if (unsaved) throw new Error("Save latexdo-results.json first.");
      await window.latexdo.addBaselines(
        c.projectId,
        c.rootFile,
        pdfResults.inspectionId,
        choices,
      );
      setPdfResults(null);
      await c.reloadOpenDocumentsFromDisk();
      c.recheckLinkedResults();
      c.setStatusMessage(
        `Saved. Write \\resultdiff{${choices[0]!.compareWith}} in the paper to print the difference.`,
      );
    },
    [pdfResults],
  );

  /** Switches to a paper that was just downloaded from its PDF. */
  const openedPaperFromPdf = useCallback(
    async ({ project, found }: { project: OpenProject; found: boolean }) => {
      const c = latest.current;
      for (const document of c.documentsRef.current) {
        if (isTextDocument(document) && document.content !== document.savedContent) {
          await c.saveDocument(document);
        }
      }
      setPdfResults(null);
      await c.loadProject(project, true, false);
      c.setWelcomeOpen(false);
      await c.loadCollaborationPermissions(project.id);
      c.setStatusMessage(
        found
          ? "This is your own copy. Edit the paper or its code, then choose Tools > Update Linked Results."
          : "The authors' repository has the code, but not the paper with its latexdo-results.json.",
      );
    },
    [],
  );

  return {
    shortcutsOpen,
    setShortcutsOpen,
    runMenuCommand,
    saveEverything,
    linkedResultsUpdate,
    closeLinkedResults,
    linkedResultsAccepted,
    paperUpdate,
    setPaperUpdate,
    updatePaper,
    pdfResults,
    setPdfResults,
    savePdfBaselines,
    openedPaperFromPdf,
    experimentOpen,
    experimentRequest,
    runExperimentOf,
    closeExperimentPanel,
    setExperimentOpen,
    paperAgentTab,
    setPaperAgentTab,
  };
}
