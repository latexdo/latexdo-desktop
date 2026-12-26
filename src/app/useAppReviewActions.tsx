import { uiLocale } from "../uiLocale";
import { writeProjectFile } from "../collaboration/liveDocuments";
import type { PdfClickLocation } from "../PdfPreview";
import { countLatexWords } from "../latex/wordCount";
import type { OnMount } from "@monaco-editor/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { emitProductEvent } from "../features/onboarding/core/ProductEvents";
import {
  generateRebuttalLetter,
  isUneditedRebuttalLetter,
  manuscriptTitleFromSource,
  nextRebuttalLetterName,
  rebuttalLetterFileName,
  defaultReviewerName,
} from "../rebuttalGenerator";
import { locateReviewSelection } from "../features/review/reviewAnchor";
import { setCursorPosition } from "../features/editor/cursorStore";
import { createReviewId, rebuttalMacro } from "../features/review/rebuttalSource";
import { escapeLatexText, removeInsertedReviewMarkup } from "../reviewMarkup";
import type { RebuttalItem, ReviewChat } from "../types";
import { formatCitation } from "../latex/citationStyle";
import { getLatexListEnterEdit } from "../latex/listContinuation";
import {
  GenerateStepNextEditModelClient,
  nextEditModelAvailable,
  type NextEditModelClient,
} from "../features/editor/nextEdit/nextEditModelClient";
import {
  registerInlineCompletion,
  registerInlineCompletionKeys,
} from "../features/editor/inlineCompletion/registerInlineCompletion";
import {
  registerWordListKeys,
  setAiWritesGreyText,
} from "../features/editor/wordCompletion/wordListKeys";
import {
  findSeedFromSelection,
  requestFind,
  type FindScope,
} from "../components/FindPanel";
import type * as Monaco from "monaco-editor";

function openFindFromEditor(
  editor: Monaco.editor.IStandaloneCodeEditor,
  scope: FindScope,
) {
  const model = editor.getModel();
  const selection = editor.getSelection();
  requestFind({
    scope,
    query: findSeedFromSelection(
      model && selection && !selection.isEmpty()
        ? model.getValueInRange(selection)
        : "",
    ),
  });
}
import { AiSemanticNextEditPredictor } from "../features/editor/nextEdit/semanticPredictor";
import { installMonacoNextEdit } from "../features/editor/nextEdit/monacoNextEditAdapter";
import { pointAtBlame } from "../features/git/BlameCard";
import {
  flattenEntries,
  languageFor,
  normalizeRelativePath,
} from "../features/project/projectUtils";
import {
  editorModelMatchesPath,
  isTextDocument,
  monaco,
  offsetFromLineColumn,
} from "./appShared";
import type { AppCtx13 } from "./appContext";
import { reformulatingContextKey } from "../features/ai/reformulationProgress";
import { notify } from "../features/notifications/notifications";

export function useAppReviewActions(ctx: AppCtx13) {
  const {
    activeBookmarkLines,
    activeCollaborationReadOnlyMessage,
    activePathRef,
    aiConfig,
    aiIsDesktop,
    allProjectEntries,
    applyBookmarkDecorations,
    applyEditorBlameDecorations,
    applyLatexPrettier,
    applyLatexToolbarCommand,
    askAiAboutSelection,
    cancelReformulation,
    citationSearchPopupRef,
    compile,
    compileEntry,
    connectCollaborationBinding,
    documentsRef,
    editorActionDisposablesRef,
    editorBlameDisposablesRef,
    editorBlameStateRef,
    editorMouseDisposableRef,
    editorMutationOriginRef,
    editorRef,
    editorScrollSyncDisposableRef,
    fileBlameDecorationsRef,
    forwardSyncRef,
    inlineBlameDecorationsRef,
    jumpToBookmark,
    mode,
    nextEditAdapterRef,
    nextEditConfig,
    openCitationSearch,
    openDocument,
    openLinkAtCursor,
    pendingGraphCitationRef,
    applyPendingFigure,
    pendingSourceRef,
    projectEntriesRef,
    projectIdRef,
    rootFileRef,
    projectPathRef,
    rebuttalItems,
    reformulateSelectionWithAi,
    refreshProject,
    revealPendingSource,
    reviewChats,
    saveReviewData,
    scheduleEditorScrollSync,
    setCitationSearchAnchor,
    setDocuments,
    setEditorCursorLine,
    setFileBlameEnabled,
    setRebuttalItems,
    setReviewChats,
    setActiveReviewChatId,
    setWelcomeOpen,
    setStatusMessage,
    settings,
    settingsRef,
    syncCitationSearchAnchor,
    toggleBookmarkAtCurrentLine,
    triggerCitationCompletionIfNeeded,
    finishCitationInsert,
  } = ctx;

  // The ghost-text provider is registered once per editor mount and
  // asks this ref for a client, so AI setting changes apply immediately.
  const wordCountPositionRef = useRef<Monaco.IPosition | null>(null);
  const sentenceCompletionClientRef = useRef<NextEditModelClient | null>(null);
  useEffect(() => {
    sentenceCompletionClientRef.current =
      settings.intelligentCompletion && nextEditModelAvailable(aiConfig, aiIsDesktop)
        ? new GenerateStepNextEditModelClient(aiConfig, nextEditConfig, aiIsDesktop)
        : null;
    setAiWritesGreyText(sentenceCompletionClientRef.current !== null);
  }, [aiConfig, aiIsDesktop, nextEditConfig, settings.intelligentCompletion]);

  // The AI selection actions are registered once per editor mount and call
  // the handlers through this ref, so they always see the current AI settings.
  const aiSelectionActionsRef = useRef({
    reformulateSelectionWithAi,
    askAiAboutSelection,
    cancelReformulation,
  });
  aiSelectionActionsRef.current = {
    reformulateSelectionWithAi,
    askAiAboutSelection,
    cancelReformulation,
  };

  // Editor actions live for the whole mount, including document switches.
  const bookmarkActionsRef = useRef({ toggleBookmarkAtCurrentLine, jumpToBookmark });
  bookmarkActionsRef.current = { toggleBookmarkAtCurrentLine, jumpToBookmark };

  // The review thread whose passage sits under a click in the editor, so the
  // editor and the review sidebar stay linked both ways.
  const reviewChatsRef = useRef(reviewChats);
  reviewChatsRef.current = reviewChats;
  const reviewChatAt = (
    editor: Monaco.editor.IStandaloneCodeEditor,
    position: Monaco.IPosition,
    wholeLine: boolean,
  ): ReviewChat | null => {
    const model = editor.getModel();
    const document = documentsRef.current.find(
      (item) => item.path === activePathRef.current,
    );
    if (!model || !document) return null;
    const documentPath = normalizeRelativePath(document.relativePath);
    const content = model.getValue();
    for (const chat of reviewChatsRef.current) {
      if (normalizeRelativePath(chat.filePath) !== documentPath) continue;
      const range = locateReviewSelection(content, chat.selection);
      if (!range) continue;
      const inside = wholeLine
        ? position.lineNumber === range.startLine
        : monaco.Range.containsPosition(
            new monaco.Range(
              range.startLine,
              range.startColumn,
              range.endLine,
              range.endColumn,
            ),
            position,
          );
      if (inside) return chat;
    }
    return null;
  };

  /** Next-edit predictions are "intelligent completion": off unless enabled. */
  const installNextEdit = (editor: Monaco.editor.IStandaloneCodeEditor) => {
    nextEditAdapterRef.current?.dispose();
    nextEditAdapterRef.current = null;
    if (!settings.intelligentCompletion) return;
    const mountedDocument = documentsRef.current.find(
      (item) => item.path === activePathRef.current,
    );
    if (
      mountedDocument &&
      isTextDocument(mountedDocument) &&
      editorModelMatchesPath(editor, mountedDocument.path)
    ) {
      const semanticPredictor =
        nextEditConfig.semanticEnabled && aiConfig.provider !== "off"
          ? new AiSemanticNextEditPredictor(
              new GenerateStepNextEditModelClient(
                aiConfig,
                nextEditConfig,
                aiIsDesktop,
              ),
            )
          : undefined;
      nextEditAdapterRef.current = installMonacoNextEdit({
        editor,
        monaco,
        documentKey: `${projectIdRef.current || projectPathRef.current || "project"}:${mountedDocument.relativePath}`,
        language: languageFor(mountedDocument.name),
        config: nextEditConfig,
        semanticPredictor,
        mutationOrigin: editorMutationOriginRef.current,
        // One search for repeat edits per pause in typing, not per keystroke.
        patternDebounceMs: 90,
      });
    }
  };
  const installNextEditRef = useRef(installNextEdit);
  installNextEditRef.current = installNextEdit;
  // Turning the setting on or off applies to the open editor at once.
  useEffect(() => {
    const editor = editorRef.current;
    if (editor) installNextEditRef.current(editor);
  }, [settings.intelligentCompletion, editorRef]);

  const handleEditorMount: OnMount = (editor) => {
    editorRef.current = editor;
    setEditorCursorLine(editor.getPosition()?.lineNumber ?? null);
    nextEditAdapterRef.current?.dispose();
    nextEditAdapterRef.current = null;
    editorMouseDisposableRef.current?.dispose();
    editorScrollSyncDisposableRef.current?.dispose();
    for (const disposable of editorActionDisposablesRef.current) {
      disposable.dispose();
    }
    for (const disposable of editorBlameDisposablesRef.current) {
      disposable.dispose();
    }
    editorBlameDisposablesRef.current = [
      editor.onDidChangeCursorPosition((event) => {
        setEditorCursorLine(event.position.lineNumber);
        setCursorPosition(event.position.lineNumber, event.position.column);
        applyEditorBlameDecorations();
        triggerCitationCompletionIfNeeded(editor);
      }),
      editor.onDidChangeCursorSelection((event) => {
        if (!event.selection.isEmpty()) {
          emitProductEvent({ type: "editor:selection-created" });
        }
      }),
      editor.onDidChangeModelContent(() => {
        triggerCitationCompletionIfNeeded(editor);
      }),
      editor.onDidPaste((event) => {
        const model = editor.getModel();
        if (!model || !activePathRef.current.endsWith(".tex")) return;
        void ctx.addPreambleForPaste(editor, model.getValueInRange(event.range));
      }),
      editor.onDidChangeModel(() => {
        setEditorCursorLine(editor.getPosition()?.lineNumber ?? null);
        inlineBlameDecorationsRef.current = [];
        fileBlameDecorationsRef.current = [];
        applyEditorBlameDecorations();
        triggerCitationCompletionIfNeeded(editor);
        // A source jump may have been requested before React switched models.
        requestAnimationFrame(() => revealPendingSource());
      }),
    ];
    const citationSearchBlurDisposable = editor.onDidBlurEditorWidget?.(() => {
      // Moving focus into the search bar itself must not close it.
      window.setTimeout(() => {
        if (!citationSearchPopupRef.current?.contains(document.activeElement)) {
          setCitationSearchAnchor(null);
        }
      }, 0);
    });
    if (citationSearchBlurDisposable) {
      editorBlameDisposablesRef.current.push(citationSearchBlurDisposable);
    }
    // Only the name itself opens the card, never the text of the paper.
    let pointedLine = 0;
    const leaveBlame = (atOnce = false) => {
      if (pointedLine || atOnce) pointAtBlame(null, atOnce);
      pointedLine = 0;
    };
    editorBlameDisposablesRef.current.push(
      editor.onMouseMove((event) => {
        const name = event.target.element?.closest(
          ".git-inline-blame, .git-blame-gutter",
        );
        const line = event.target.position?.lineNumber ?? 0;
        const state = editorBlameStateRef.current;
        const blame = name && !state.dirty ? state.byLine.get(line) : undefined;
        if (!name || !blame) return leaveBlame();
        if (line === pointedLine) return;
        pointedLine = line;
        const { left, top, bottom } = name.getBoundingClientRect();
        pointAtBlame({ blame, place: { left, top, bottom } });
      }),
      editor.onMouseLeave(() => leaveBlame()),
      editor.onDidScrollChange(() => leaveBlame(true)),
      editor.onDidChangeModelContent(() => leaveBlame(true)),
    );
    editorActionDisposablesRef.current = [
      monaco.languages.registerHoverProvider("latex", {
        provideHover: (model, position) => {
          if (editorRef.current?.getModel() !== model) return null;
          const counts = countLatexWords(model.getValue());
          const section = counts.sections.find(
            (item) =>
              item.line === position.lineNumber && position.column >= item.column,
          );
          if (!section) return null;
          return {
            contents: [
              {
                value: `**${section.kind === "abstract" ? "Abstract" : section.kind}: ${section.words.toLocaleString(uiLocale())} words**`,
              },
              {
                value: `Current file: **${counts.total.toLocaleString(uiLocale())} words**. Section counts include subheadings and their text. Right-click → Word count for the breakdown and counting rules.`,
              },
            ],
          };
        },
      }),
      editor.addAction({
        id: "latexdo.wordCount",
        label: "Word count: abstract, sections and total",
        contextMenuGroupId: "navigation",
        contextMenuOrder: 2,
        precondition: "editorLangId == latex",
        run: () => {
          const position = wordCountPositionRef.current ?? editor.getPosition();
          wordCountPositionRef.current = null;
          ctx.setWordCountOffset(
            position ? (editor.getModel()?.getOffsetAt(position) ?? null) : null,
          );
          ctx.setWordCountOpen(true);
        },
      }),
      // LatexDo AI selection actions — visible only when there is a selection.
      editor.addAction({
        id: "latexdo.ai.reformulateSelection",
        label: "Reformulate with AI",
        contextMenuGroupId: "2_ai",
        contextMenuOrder: 0,
        precondition: "editorHasSelection",
        keybindings: [
          monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyR,
        ],
        run: () => {
          void aiSelectionActionsRef.current.reformulateSelectionWithAi();
        },
      }),
      editor.addAction({
        id: "latexdo.ai.askAboutSelection",
        label: "Ask AI about Selection",
        contextMenuGroupId: "2_ai",
        contextMenuOrder: 1,
        precondition: "editorHasSelection",
        keybindings: [
          monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyA,
        ],
        run: () => {
          aiSelectionActionsRef.current.askAiAboutSelection();
        },
      }),
      editor.addAction({
        id: "latexdo.ai.cancelReformulation",
        label: "Cancel Reformulation",
        // Only while a reformulation runs, so Escape still dismisses
        // completions, the find widget and everything else Monaco handles.
        precondition: `editorTextFocus && ${reformulatingContextKey}`,
        keybindings: [monaco.KeyCode.Escape],
        run: () => {
          aiSelectionActionsRef.current.cancelReformulation();
        },
      }),
      // Completion items run commands by their global id; editor.addAction
      // would register "<editorId>:<id>", which a suggestion cannot reach.
      // Cmd/Ctrl+F opens LatexDo's find panel (this file or all files)
      // instead of Monaco's in-file widget; Shift adds the whole project.
      editor.addAction({
        id: "latexdo.find",
        label: "Find",
        keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyF],
        run: () => openFindFromEditor(editor, "file"),
      }),
      editor.addAction({
        id: "latexdo.findInFiles",
        label: "Find in All Files",
        keybindings: [
          monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyF,
        ],
        run: () => openFindFromEditor(editor, "project"),
      }),
      registerInlineCompletion({
        monaco,
        editor,
        getClient: () => sentenceCompletionClientRef.current,
        suggestsWords: () => settingsRef.current.wordCompletion,
      }),
      ...registerInlineCompletionKeys(editor, monaco),
      ...registerWordListKeys(editor, monaco),
      monaco.editor.registerCommand("latexdo.citation.accepted", () =>
        finishCitationInsert(editor),
      ),
      monaco.editor.registerCommand("latexdo.citation.openSearch", () =>
        openCitationSearch(),
      ),
      editor.addAction({
        id: "latexdo.citation.search",
        label: "Search Bibliography",
        keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyMod.Alt | monaco.KeyCode.KeyC],
        run: () => openCitationSearch(),
      }),
      editor.addAction({
        id: "latexdo.toggleFileBlame",
        label: "Git: Toggle File Blame Annotations",
        keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyMod.Alt | monaco.KeyCode.KeyB],
        run: () => setFileBlameEnabled((current) => !current),
      }),
      editor.addAction({
        id: "latexdo.toggleBookmark",
        label: "Toggle Bookmark",
        keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.F2],
        run: () => bookmarkActionsRef.current.toggleBookmarkAtCurrentLine(),
      }),
      editor.addAction({
        id: "latexdo.nextBookmark",
        label: "Go to Next Bookmark",
        keybindings: [monaco.KeyMod.Alt | monaco.KeyCode.F2],
        run: () => bookmarkActionsRef.current.jumpToBookmark("next"),
      }),
      editor.addAction({
        id: "latexdo.previousBookmark",
        label: "Go to Previous Bookmark",
        keybindings: [monaco.KeyMod.Alt | monaco.KeyMod.Shift | monaco.KeyCode.F2],
        run: () => bookmarkActionsRef.current.jumpToBookmark("previous"),
      }),
      editor.addAction({
        id: "latexdo.showCompletionDetails",
        label: "Completion: Show Details",
        keybindings: [monaco.KeyCode.RightArrow],
        precondition:
          "suggestWidgetVisible && suggestWidgetHasFocusedSuggestion && !suggestWidgetDetailsVisible",
        run: (targetEditor) => {
          targetEditor.trigger("keyboard", "toggleSuggestionDetails", null);
        },
      }),
      editor.addAction({
        id: "latexdo.hideCompletionDetails",
        label: "Completion: Hide Details",
        keybindings: [monaco.KeyCode.LeftArrow],
        precondition:
          "suggestWidgetVisible && suggestWidgetHasFocusedSuggestion && suggestWidgetDetailsVisible",
        run: (targetEditor) => {
          targetEditor.trigger("keyboard", "toggleSuggestionDetails", null);
        },
      }),
      editor.addAction({
        id: "latexdo.openLinkAtCursor",
        label: "Open Link at Cursor",
        contextMenuGroupId: "navigation",
        contextMenuOrder: 4,
        run: () => openLinkAtCursor(),
      }),
      editor.addAction({
        id: "latexdo.formatLatexTable",
        label: "Format LaTeX Table",
        contextMenuGroupId: "1_modification",
        contextMenuOrder: 1,
        run: () => applyLatexToolbarCommand("formatTable"),
      }),
      editor.addAction({
        id: "latexdo.prettierLists",
        label: "Tidy Document",
        keybindings: [monaco.KeyMod.Shift | monaco.KeyMod.Alt | monaco.KeyCode.KeyF],
        contextMenuGroupId: "1_modification",
        contextMenuOrder: 0,
        run: () => applyLatexPrettier(),
      }),
      // Writers expect Cmd/Ctrl+B and +I to format text, as in Overleaf; the
      // keys keep their workbench meaning (Cmd/Ctrl+B: sidebar) outside TeX.
      editor.addAction({
        id: "latexdo.bold",
        label: "Bold",
        keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyB],
        precondition: "editorLangId == latex",
        run: () => applyLatexToolbarCommand("bold"),
      }),
      editor.addAction({
        id: "latexdo.italic",
        label: "Italic",
        keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyI],
        precondition: "editorLangId == latex",
        run: () => applyLatexToolbarCommand("italic"),
      }),
      editor.addAction({
        id: "latexdo.continueLatexList",
        label: "Continue or Close LaTeX List",
        keybindings: [monaco.KeyCode.Enter],
        precondition:
          "editorTextFocus && editorLangId == 'latex' && !suggestWidgetVisible",
        run: (targetEditor) => {
          const model = targetEditor.getModel();
          const position = targetEditor.getPosition();
          const selections = targetEditor.getSelections() ?? [];

          if (
            !model ||
            !position ||
            selections.length !== 1 ||
            !selections[0].isEmpty()
          ) {
            targetEditor.trigger("keyboard", "type", { text: "\n" });
            return;
          }

          const edit = getLatexListEnterEdit(
            model.getValue(),
            model.getOffsetAt(position),
          );
          if (!edit) {
            targetEditor.trigger("keyboard", "type", { text: "\n" });
            return;
          }

          const start = model.getPositionAt(edit.startOffset);
          const end = model.getPositionAt(edit.endOffset);
          targetEditor.executeEdits("latex-list-enter", [
            {
              range: new monaco.Range(
                start.lineNumber,
                start.column,
                end.lineNumber,
                end.column,
              ),
              text: edit.text,
              forceMoveMarkers: true,
            },
          ]);

          const cursor = model.getPositionAt(edit.startOffset + edit.cursorOffset);
          targetEditor.setPosition(cursor);
          targetEditor.revealPositionInCenterIfOutsideViewport(cursor);
        },
      }),
    ];
    applyBookmarkDecorations(editor, activeBookmarkLines);
    editorMouseDisposableRef.current = editor.onMouseDown((event) => {
      wordCountPositionRef.current = event.event.rightButton
        ? (event.target.position ?? null)
        : null;
      if (
        event.target.type === monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN &&
        event.target.position &&
        event.event.leftButton &&
        event.event.detail === 1
      ) {
        event.event.preventDefault();
        // The review icon opens its thread instead of toggling a bookmark.
        const reviewChat = event.target.element?.classList.contains(
          "review-comment-glyph",
        )
          ? reviewChatAt(editor, event.target.position, true)
          : null;
        if (reviewChat) {
          ctx.setActiveReviewChatId(reviewChat.id);
          ctx.openSidebar("reviews");
          return;
        }
        editor.setPosition(event.target.position);
        bookmarkActionsRef.current.toggleBookmarkAtCurrentLine();
        return;
      }
      if (
        event.target.type === monaco.editor.MouseTargetType.CONTENT_TEXT &&
        event.target.position &&
        event.event.leftButton &&
        event.event.detail === 1
      ) {
        const reviewChat = reviewChatAt(editor, event.target.position, false);
        if (reviewChat) ctx.setActiveReviewChatId(reviewChat.id);
      }
      if (event.event.detail === 2 && event.target.position) {
        void forwardSyncRef.current?.(event.target.position);
      }
    });
    editorScrollSyncDisposableRef.current = editor.onDidScrollChange((event) => {
      syncCitationSearchAnchor(editor);
      if (event.scrollTopChanged) {
        scheduleEditorScrollSync();
      }
    });
    requestAnimationFrame(() => {
      revealPendingSource();
      triggerCitationCompletionIfNeeded(editor);
    });
    installNextEdit(editor);
    const pendingCitation = pendingGraphCitationRef.current;
    if (pendingCitation && editorModelMatchesPath(editor, pendingCitation.path)) {
      pendingGraphCitationRef.current = null;
      const model = editor.getModel();
      if (
        !model ||
        model.getValue() !== pendingCitation.content ||
        activeCollaborationReadOnlyMessage
      ) {
        setStatusMessage(
          "The source changed or is read-only. Return to the graph and try the citation again.",
        );
      } else {
        const { plan, key } = pendingCitation;
        const start = model.getPositionAt(plan.rangeStartOffset);
        const end = model.getPositionAt(plan.rangeEndOffset);
        editor.pushUndoStop();
        editor.executeEdits("knowledge-graph", [
          {
            range: new monaco.Range(
              start.lineNumber,
              start.column,
              end.lineNumber,
              end.column,
            ),
            text: plan.text,
            forceMoveMarkers: true,
          },
        ]);
        editor.pushUndoStop();
        setStatusMessage(`Inserted ${formatCitation(plan.command, plan.keys)}.`);
        emitProductEvent({ type: "citation:inserted", key });
      }
    }
    applyPendingFigure(editor);
    connectCollaborationBinding(editor);
    editor.focus();
  };

  // Info status messages are only logged, so a missing selection is raised as
  // a warning to pop up a toast; the status bar copy is deduplicated.
  const warnSelectionRequired = (message: string) => {
    notify(message, { severity: "warning", source: "Review" });
    setStatusMessage(message);
  };

  const handleAddReviewChat = useCallback(() => {
    const editor = editorRef.current;
    const document = documentsRef.current.find((d) => d.path === activePathRef.current);
    if (!editor || !document || !editorModelMatchesPath(editor, document.path)) {
      setStatusMessage("Open a document before starting a review thread.");
      return;
    }

    const selection = editor.getSelection();
    if (!selection || selection.isEmpty()) {
      warnSelectionRequired("Please select some text to review.");
      return;
    }

    const model = editor.getModel();
    if (!model) {
      setStatusMessage("Could not read the active editor selection.");
      return;
    }

    const selectedText = model.getValueInRange(selection);
    if (!selectedText.trim()) {
      warnSelectionRequired("Please select some text to review.");
      return;
    }

    const newChat: ReviewChat = {
      id: createReviewId(),
      filePath: document.relativePath,
      selection: {
        startLine: selection.startLineNumber,
        startColumn: selection.startColumn,
        endLine: selection.endLineNumber,
        endColumn: selection.endColumn,
        text: selectedText,
      },
      comments: [],
    };

    setReviewChats((prev) => {
      const next = [...prev, newChat];
      return next;
    });
    ctx.openSidebar("reviews");
    setStatusMessage("Started a review thread. Add your comment in Reviews.");
  }, []);

  const handleAddRebuttalToSource = useCallback(() => {
    const editor = editorRef.current;
    const document = documentsRef.current.find((d) => d.path === activePathRef.current);
    const model = editor?.getModel();
    if (
      !editor ||
      !model ||
      !document ||
      !editorModelMatchesPath(editor, document.path)
    ) {
      setStatusMessage("Open a TeX file before adding a rebuttal block.");
      return;
    }

    const selection = editor.getSelection();
    const selectedText = selection ? model.getValueInRange(selection) : "";
    if (!selection || !selectedText.trim()) {
      warnSelectionRequired("Please select some text to review.");
      return;
    }

    // The comment and answer start empty and are filled in from the sidebar,
    // which keeps the block in the source in step.
    const newItem: RebuttalItem = {
      id: createReviewId(),
      filePath: document.relativePath,
      originalText: selectedText,
      revisedText: selectedText,
      insertedInTex: true,
      reviewerComment: "",
      authorComment: "",
      modificationMade: selectedText,
    };

    editor.executeEdits("rebuttal-mode", [
      {
        range: selection,
        text: rebuttalMacro(newItem),
        forceMoveMarkers: true,
      },
    ]);

    setRebuttalItems((prev) => [
      ...prev,
      { ...newItem, reviewer: prev.at(-1)?.reviewer || defaultReviewerName },
    ]);
    setStatusMessage(
      "Added a rebuttal block. Fill in the comment and your answer in the sidebar.",
    );
  }, []);

  const [rebuttalLetterPath, setRebuttalLetterPath] = useState(rebuttalLetterFileName);

  /** Writes the response letter into the project, opens it and compiles it. */
  const handleGenerateRebuttalLetter = useCallback(async () => {
    const currentProject = projectIdRef.current;
    if (!currentProject) {
      setStatusMessage("Open a project before creating the response letter.");
      return;
    }

    try {
      // The title comes from this paper, never from another project.
      const rootPath = normalizeRelativePath(rootFileRef.current ?? "");
      const openRoot = documentsRef.current.find(
        (document) =>
          isTextDocument(document) &&
          normalizeRelativePath(document.relativePath) === rootPath,
      );
      const rootSource =
        openRoot && isTextDocument(openRoot)
          ? openRoot.content
          : rootPath && (await window.latexdo.fileExists(currentProject, rootPath))
            ? await window.latexdo.readFile(currentProject, rootPath)
            : "";
      const tex = generateRebuttalLetter(rebuttalItems, {
        manuscriptTitle: manuscriptTitleFromSource(rootSource) ?? undefined,
      });

      const projectFiles = new Set(
        flattenEntries(projectEntriesRef.current)
          .filter((entry) => entry.type === "file")
          .map((entry) => normalizeRelativePath(entry.relativePath)),
      );
      let outName = rebuttalLetterFileName;
      if (await window.latexdo.fileExists(currentProject, outName)) {
        const existing = await window.latexdo.readFile(currentProject, outName);
        const openLetter = documentsRef.current.find(
          (document) =>
            isTextDocument(document) &&
            normalizeRelativePath(document.relativePath) === outName,
        );
        const edited =
          !isUneditedRebuttalLetter(existing) ||
          Boolean(
            openLetter &&
            isTextDocument(openLetter) &&
            openLetter.content !== openLetter.savedContent,
          );
        if (
          edited &&
          !window.confirm(
            `You edited ${outName} after it was created.\n\n` +
              "OK: replace it with a new letter (your edits are lost).\n" +
              "Cancel: keep your edited letter and save the new one as a separate file.",
          )
        ) {
          outName = nextRebuttalLetterName((name) => projectFiles.has(name));
        }
      }

      await writeProjectFile(currentProject, outName, tex);
      await refreshProject(currentProject);
      setRebuttalLetterPath(outName);
      setDocuments((current) => {
        const nextDocuments = current.map((document) =>
          normalizeRelativePath(document.relativePath) === outName
            ? { ...document, content: tex, savedContent: tex }
            : document,
        );
        documentsRef.current = nextDocuments;
        return nextDocuments;
      });
      const entry = flattenEntries(projectEntriesRef.current).find(
        (candidate) =>
          candidate.type === "file" &&
          normalizeRelativePath(candidate.relativePath) === outName,
      );
      if (entry) {
        await openDocument(entry);
        setStatusMessage(
          `Saved the response letter as ${outName} in your project folder.`,
        );
        await compileEntry(entry);
      } else {
        setStatusMessage(
          `Saved the response letter as ${outName} in your project folder.`,
        );
      }
    } catch (e) {
      const err = e instanceof Error ? e.message : String(e);
      setStatusMessage(`Could not create the response letter: ${err}`);
    }
  }, [compileEntry, openDocument, rebuttalItems, refreshProject]);

  const openRebuttalLetter = useCallback(async () => {
    const entry = flattenEntries(projectEntriesRef.current).find(
      (candidate) =>
        candidate.type === "file" &&
        normalizeRelativePath(candidate.relativePath) === rebuttalLetterPath,
    );
    if (entry) await openDocument(entry);
    else setStatusMessage(`${rebuttalLetterPath} is no longer in the project.`);
  }, [openDocument, projectEntriesRef, rebuttalLetterPath, setStatusMessage]);

  const handleAddReviewComment = useCallback(
    (chatId: string, text: string) => {
      text = text.trim();
      if (!text) return;
      setReviewChats((prev) => {
        const next = prev.map((chat) => {
          if (chat.id === chatId) {
            return {
              ...chat,
              comments: [
                ...chat.comments,
                {
                  id: createReviewId(),
                  author:
                    ctx.collaborationDisplayName?.trim() ||
                    (mode === "reviewer" ? "Reviewer" : "Author"),
                  text,
                  timestamp: Date.now(),
                },
              ],
            };
          }
          return chat;
        });
        return next;
      });
    },
    [mode, ctx.collaborationDisplayName],
  );

  const removeReviewChatFromTex = useCallback(
    async (chat: ReviewChat): Promise<boolean> => {
      if (!chat.insertedInTex) {
        return true;
      }

      const currentProject = projectIdRef.current;
      if (!currentProject) {
        setStatusMessage("No project open. Could not remove review markup.");
        return false;
      }

      const normalizedPath = normalizeRelativePath(chat.filePath);
      const openDoc = documentsRef.current.find(
        (document) => normalizeRelativePath(document.relativePath) === normalizedPath,
      );

      let content: string;
      try {
        content =
          openDoc?.content ??
          (await window.latexdo.readFile(currentProject, chat.filePath));
      } catch {
        setStatusMessage("Could not read the file for this review thread.");
        return false;
      }

      const preferredStartIndex =
        offsetFromLineColumn(
          content,
          chat.selection.startLine,
          chat.selection.startColumn,
        ) ?? undefined;
      const removal = removeInsertedReviewMarkup(
        content,
        chat.selection.text,
        preferredStartIndex,
      );

      if (!removal.removed) {
        setStatusMessage(
          "Could not find the inserted review markup in the TeX source.",
        );
        return false;
      }

      if (openDoc) {
        setDocuments((current) => {
          const nextDocuments = current.map((document) =>
            document.path === openDoc.path
              ? { ...document, content: removal.content }
              : document,
          );
          documentsRef.current = nextDocuments;
          return nextDocuments;
        });
      } else {
        try {
          await writeProjectFile(currentProject, chat.filePath, removal.content);
          void compile();
        } catch {
          setStatusMessage("Could not update the file for this review thread.");
          return false;
        }
      }

      return true;
    },
    [compile, setDocuments],
  );

  const handleDeleteReviewChat = useCallback(
    async (chatId: string) => {
      if (!window.confirm("Delete this review chat?")) return;
      const chat = reviewChats.find((candidate) => candidate.id === chatId);
      if (!chat) return;
      const removedFromTex = await removeReviewChatFromTex(chat);
      // A thread whose markup was edited or removed by hand must stay deletable.
      if (
        !removedFromTex &&
        !window.confirm(
          "The comment for this thread was not found in the TeX source. Delete the thread anyway?",
        )
      ) {
        return;
      }

      setReviewChats((prev) => {
        const next = prev.filter((c) => c.id !== chatId);
        return next;
      });
      setStatusMessage(
        !removedFromTex
          ? "Deleted review thread. Remove its comment from the TeX source if it is still there."
          : chat.insertedInTex
            ? "Deleted review thread and removed it from the TeX source."
            : "Deleted review thread.",
      );
    },
    [removeReviewChatFromTex, reviewChats],
  );

  const handleInsertReviewChatIntoTex = useCallback(
    async (chat: ReviewChat) => {
      const currentProject = projectIdRef.current;
      if (!currentProject) {
        setStatusMessage("No project open.");
        return;
      }
      if (chat.insertedInTex) {
        setStatusMessage("This review thread is already in the TeX source.");
        return;
      }
      const comments = chat.comments.filter((comment) => comment.text.trim());
      if (comments.length === 0) {
        setStatusMessage(
          "Write at least one message before inserting the thread into TeX.",
        );
        return;
      }

      const normalizedPath = normalizeRelativePath(chat.filePath);
      const openDoc = documentsRef.current.find(
        (document) => normalizeRelativePath(document.relativePath) === normalizedPath,
      );
      let content: string;
      try {
        content =
          openDoc?.content ??
          (await window.latexdo.readFile(currentProject, chat.filePath));
      } catch {
        setStatusMessage("Could not read the file for this review thread.");
        return;
      }

      const selectionText = chat.selection.text;
      // Prefer the recorded selection range; fall back to searching for the text.
      let start = -1;
      const candidate = offsetFromLineColumn(
        content,
        chat.selection.startLine,
        chat.selection.startColumn,
      );
      if (candidate !== null) {
        if (
          content.slice(candidate, candidate + selectionText.length) === selectionText
        ) {
          start = candidate;
        }
      }
      if (start === -1) {
        start = content.indexOf(selectionText);
      }
      if (start === -1) {
        setStatusMessage(
          "Could not find the reviewed text in the file — it may have been edited.",
        );
        return;
      }

      const commentLatex = comments
        .map(
          (comment) =>
            `\\textbf{${escapeLatexText(comment.author)}:} ${escapeLatexText(comment.text)}`,
        )
        .join(" \\par ");
      const afterSelection = content.slice(start + selectionText.length);
      const commentPrefix = selectionText.endsWith("\n") ? "" : "\n";
      const commentSuffix = afterSelection.startsWith("\n") ? "" : "\n";
      const nextContent =
        content.slice(0, start) +
        `${selectionText}${commentPrefix}\\latexdoreviewercomment{${commentLatex}}${commentSuffix}` +
        afterSelection;

      if (openDoc) {
        setDocuments((current) => {
          const nextDocuments = current.map((document) =>
            document.path === openDoc.path
              ? { ...document, content: nextContent }
              : document,
          );
          documentsRef.current = nextDocuments;
          return nextDocuments;
        });
      } else {
        await writeProjectFile(currentProject, chat.filePath, nextContent);
        void compile();
      }

      setReviewChats((prev) => {
        const next = prev.map((existing) =>
          existing.id === chat.id ? { ...existing, insertedInTex: true } : existing,
        );
        return next;
      });
      setStatusMessage(
        "Inserted review thread into the TeX source — it will render on the next compile.",
      );
    },
    [compile, rebuttalItems, saveReviewData],
  );

  const handleJumpToReviewSelection = useCallback(
    async (chat: ReviewChat) => {
      // A review of the whole paper is about no passage in particular.
      if (chat.kind === "paper") {
        setActiveReviewChatId(chat.id);
        return;
      }
      const chatPath = normalizeRelativePath(chat.filePath);
      const entry = allProjectEntries.find(
        (e) => e.type === "file" && normalizeRelativePath(e.relativePath) === chatPath,
      );
      if (!entry) {
        setStatusMessage(`${chat.filePath} is no longer in this project.`);
        return;
      }

      setActiveReviewChatId(chat.id);
      setWelcomeOpen(false);
      await openDocument(entry);
      const content = documentsRef.current.find(
        (document) => document.path === entry.path,
      )?.content;
      const range =
        content === undefined ? null : locateReviewSelection(content, chat.selection);
      if (content !== undefined && !range) {
        setStatusMessage(
          "The reviewed text was rewritten. Showing where it used to be.",
        );
      }
      const target = range ?? chat.selection;
      if (
        range &&
        (range.startLine !== chat.selection.startLine ||
          range.startColumn !== chat.selection.startColumn ||
          range.endLine !== chat.selection.endLine ||
          range.endColumn !== chat.selection.endColumn)
      ) {
        // Remember where the passage moved to.
        setReviewChats((prev) =>
          prev.map((existing) =>
            existing.id === chat.id
              ? { ...existing, selection: { ...existing.selection, ...range } }
              : existing,
          ),
        );
      }
      pendingSourceRef.current = {
        path: entry.path,
        line: target.startLine,
        column: target.startColumn,
        endLine: target.endLine,
        endColumn: target.endColumn,
      };
      requestAnimationFrame(() => revealPendingSource());
    },
    [
      allProjectEntries,
      openDocument,
      revealPendingSource,
      setActiveReviewChatId,
      setWelcomeOpen,
    ],
  );

  const handleAddPdfReview = async (point: PdfClickLocation) => {
    const project = projectIdRef.current;
    const pdfPath = ctx.pdfPathRef.current;
    if (!project || !pdfPath) {
      setStatusMessage("Compile the document before adding a PDF review.");
      return;
    }
    if (
      documentsRef.current.some(
        (document) => document.content !== document.savedContent,
      )
    ) {
      warnSelectionRequired(
        "Compile your changes before adding a PDF review so the mark matches the source.",
      );
      return;
    }
    try {
      const source = await window.latexdo.backwardSyncTex(
        project,
        pdfPath,
        point.page,
        point.x,
        point.y,
      );
      if (projectIdRef.current !== project || ctx.pdfPathRef.current !== pdfPath)
        return;
      if (!source) {
        warnSelectionRequired(
          "No source text was found here. Click a word in the PDF and try again.",
        );
        return;
      }
      const entry = allProjectEntries.find(
        (item) =>
          item.type === "file" &&
          normalizeRelativePath(item.relativePath) ===
            normalizeRelativePath(source.file),
      );
      if (!entry) {
        setStatusMessage(
          "The source file for this PDF point is no longer in the project.",
        );
        return;
      }
      const content =
        documentsRef.current.find((document) => document.path === entry.path)
          ?.content ?? (await window.latexdo.readFile(project, entry.relativePath));
      if (projectIdRef.current !== project || ctx.pdfPathRef.current !== pdfPath)
        return;
      const line = content.split("\n")[source.line - 1];
      if (!line?.trim()) {
        warnSelectionRequired(
          "Click a word in the PDF to attach a review to its source text.",
        );
        return;
      }
      const range = point.word
        ? locateReviewSelection(content, {
            text: point.word,
            startLine: source.line,
            startColumn: Math.max(1, source.column),
            endLine: source.line,
            endColumn: Math.max(1, source.column) + point.word.length,
          })
        : null;
      const selection = range
        ? { ...range, text: point.word! }
        : {
            startLine: source.line,
            startColumn: 1,
            endLine: source.line,
            endColumn: line.length + 1,
            text: line,
          };
      const chat: ReviewChat = {
        id: createReviewId(),
        filePath: entry.relativePath,
        selection,
        comments: [],
      };
      setReviewChats((current) => [...current, chat]);
      ctx.setActiveReviewChatId(chat.id);
      ctx.openSidebar("reviews");
      await handleJumpToReviewSelection(chat);
      setStatusMessage("PDF review added. Write your comment in the review thread.");
    } catch (error) {
      warnSelectionRequired(
        error instanceof Error ? error.message : "Could not add a PDF review.",
      );
    }
  };

  return {
    handleEditorMount,
    handleAddPdfReview,
    handleAddReviewChat,
    handleAddRebuttalToSource,
    handleGenerateRebuttalLetter,
    rebuttalLetterPath,
    openRebuttalLetter,
    handleAddReviewComment,
    handleDeleteReviewChat,
    handleInsertReviewChatIntoTex,
    handleJumpToReviewSelection,
  };
}
