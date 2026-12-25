import { chosenColor } from "../features/settings/customColor";
import { customEditorTheme } from "./editorThemes";
import { languageFor } from "../features/project/projectUtils";
import type * as Monaco from "monaco-editor";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type {
  CollaborationJoinRequest,
  HostSharingMode,
  GitChangedEvent,
} from "../types";
import type { CollaborationConnectionStatus } from "../collaboration/collaborationTypes";
import { pathForDisplay } from "../pathDisplay";
import { setSharedProject } from "../collaboration/liveDocuments";
import { useAdminOffers } from "../collaboration/adminOffers";
import { collaborationClientId } from "../collaboration/collaborationStorage";
import type { RemoteCursorPosition } from "../collaboration/remoteCursors";
import { HistoryRecorder, HistoryUploader } from "../features/history/historyRecorder";
import {
  bookmarkKey,
  monacoThemeFor,
  normalizeBookmarkLines,
  remapBookmarkLinesForContentChange,
} from "../features/settings/settings";
import {
  blameByLine,
  buildBlameAnnotations,
  inlineBlameText,
} from "../features/git/inlineBlame";
import {
  bookmarkLinesEqual,
  clampSelectionToModel,
  editorModelMatchesPath,
  isTextDocument,
  monaco,
} from "./appShared";
import { loadNotificationMode } from "../features/notifications/notifications";
import type { AppCtx08 } from "./appContext";

// The backstop for join requests when no live connection is open to push them
// (an open document hears of them at once). Slow, to spare the daily allowance.
const joinRequestPollMs = 30_000;
// Clicking someone in another file opens it, then jumps to them once their
// cursor arrives; a late arrival after this long no longer moves the view.
const followCollaboratorMs = 20_000;

function sameLines(a: Record<string, number>, b: Record<string, number>): boolean {
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key])
  );
}

export function useAppCollaboration(ctx: AppCtx08) {
  const [onlineProjectsOpen, setOnlineProjectsOpen] = useState(false);
  const {
    activeDocument,
    activePath,
    activePathRef,
    activeTextDocument,
    bookmarkDecorationsRef,
    citationSuggestTimerRef,
    collaboration,
    collaborationAvailable,
    collaborationBindingRef,
    collaborationBindingRequestIdRef,
    collaborationDisplayName,
    collaborationState,
    documentsRef,
    editorActionDisposablesRef,
    editorBlameFetchSeqRef,
    editorBlameLines,
    editorBlameStateRef,
    editorMouseDisposableRef,
    editorMutationOriginRef,
    editorRef,
    editorScrollSyncDisposableRef,
    editorScrollSyncTimerRef,
    fileBlameDecorationsRef,
    fileBlameEnabled,
    inlineBlameDecorationsRef,
    joinAttemptRef,
    joinCollaborationBusy,
    joinTokenDraft,
    latexEditorView,
    loadProject,
    nextEditAdapterRef,
    pdfScrollSyncTimerRef,
    projectId,
    projectIdRef,
    projectName,
    projectPathRef,
    realtimeBlockedDocumentsRef,
    realtimeReadyDocumentsRef,
    requireLegalAcceptance,
    resolvedAppearance,
    saveDocument,
    setBookmarkStore,
    setCollaborationBusy,
    setCollaborationCopied,
    setCollaborationPermissions,
    setCollaborationState,
    setCurrentUserRole,
    setDocuments,
    setEditorBlameLines,
    setIsProjectAdmin,
    setJoinCollaborationBusy,
    setJoinCollaborationError,
    setShareStartError,
    setJoinTokenDraft,
    setJoinWaitingMessage,
    setRealtimeBlockedDocuments,
    setRealtimeReadyDocuments,
    setShareDialogOpen,
    setStatusMessage,
    settings,
    sourceSyncClearTimerRef,
    sourceSyncDecorationsRef,
  } = ctx;
  // The live editing connection, shown as the status bar's color.
  const [liveConnection, setLiveConnection] =
    useState<CollaborationConnectionStatus>("idle");
  // Who was already announced as waiting to join, so each person is announced once.
  const seenJoinRequestsRef = useRef<Set<string> | null>(null);
  // Set below; the live connection hands pushed join requests to it.
  const joinRequestsRef = useRef<(pending: CollaborationJoinRequest[]) => void>(
    () => undefined,
  );
  // Set by the discussion; the live connection tells it when to refetch.
  const discussionSignalRef = useRef<(seq: number) => void>(() => undefined);

  // The change history: this person's edits, recorded per open shared file
  // and sent in batches (see features/history).
  const historyRecorderRef = useRef<HistoryRecorder | null>(null);
  const historyUploaderRef = useRef<{
    projectId: string;
    uploader: HistoryUploader;
  } | null>(null);
  const historyUploaderFor = useCallback((forProject: string) => {
    const current = historyUploaderRef.current;
    if (current?.projectId === forProject) return current.uploader;
    void current?.uploader.flush();
    const uploader = new HistoryUploader((changes) =>
      window.latexdo.sendProjectHistory(forProject, changes),
    );
    historyUploaderRef.current = { projectId: forProject, uploader };
    return uploader;
  }, []);
  useEffect(() => {
    // Leaving or hiding the window: send what is waiting.
    const send = () => {
      historyRecorderRef.current?.flush();
      void historyUploaderRef.current?.uploader.flush();
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") send();
    };
    window.addEventListener("beforeunload", send);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("beforeunload", send);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  // The line each person's cursor is on in the open file, by client id.
  const [collaboratorLines, setCollaboratorLines] = useState<Record<string, number>>(
    {},
  );
  const followCollaboratorRef = useRef<{ clientId: string; until: number } | null>(
    null,
  );

  const showRemoteCursors = useCallback(
    (editor: Monaco.editor.IStandaloneCodeEditor, cursors: RemoteCursorPosition[]) => {
      const model = editor.getModel();
      const lines: Record<string, number> = {};
      if (model) {
        for (const cursor of cursors) {
          if (cursor.clientId) {
            lines[cursor.clientId] = model.getPositionAt(cursor.index).lineNumber;
          }
        }
      }
      setCollaboratorLines((current) => (sameLines(current, lines) ? current : lines));
      const follow = followCollaboratorRef.current;
      if (!follow) return;
      if (Date.now() > follow.until) {
        followCollaboratorRef.current = null;
      } else if (lines[follow.clientId] !== undefined) {
        followCollaboratorRef.current = null;
        collaborationBindingRef.current?.revealCollaborator(follow.clientId);
      }
    },
    [collaborationBindingRef],
  );

  /** Jumps to a person's cursor in the open file; false when they are elsewhere. */
  const revealCollaborator = useCallback(
    (clientId: string): boolean =>
      collaborationBindingRef.current?.revealCollaborator(clientId) ?? false,
    [collaborationBindingRef],
  );

  /** Jump to this person when their cursor shows up in the file being opened. */
  const followCollaboratorOnOpen = useCallback((clientId: string) => {
    followCollaboratorRef.current = {
      clientId,
      until: Date.now() + followCollaboratorMs,
    };
  }, []);

  const handleEditorChangeRef = useRef<(path: string, value?: string) => void>(
    () => undefined,
  );

  // Before the binding below connects, so its registration belongs to this project.
  useEffect(() => {
    setSharedProject(
      collaborationState.enabled && collaborationState.token ? projectId : "",
    );
  }, [collaborationState.enabled, collaborationState.token, projectId]);

  const disposeCollaborationBinding = useCallback(() => {
    setCollaboratorLines((current) => (Object.keys(current).length ? {} : current));
    collaborationBindingRequestIdRef.current += 1;
    historyRecorderRef.current?.dispose();
    historyRecorderRef.current = null;
    const binding = collaborationBindingRef.current;
    collaborationBindingRef.current = null;
    if (binding && !binding.live) {
      // Left before its edits were sent: it is not in step any more.
      const next = new Set(realtimeReadyDocumentsRef.current);
      if (next.delete(binding.relativePath)) {
        realtimeReadyDocumentsRef.current = next;
        setRealtimeReadyDocuments(next);
      }
    }
    binding?.destroy();
  }, []);

  const connectCollaborationBinding = useCallback(
    (editor = editorRef.current) => {
      const document = documentsRef.current.find(
        (item) => item.path === activePathRef.current,
      );
      const token = collaborationState.token;
      // The visual view has no code editor; it shares the text itself.
      const visual =
        latexEditorView === "visual" &&
        document !== undefined &&
        languageFor(document.name) === "latex";

      if (
        (!editor && !visual) ||
        !document ||
        !isTextDocument(document) ||
        !projectIdRef.current ||
        !collaborationAvailable ||
        !collaborationState.enabled ||
        !token ||
        (!visual && !editorModelMatchesPath(editor, document.path))
      ) {
        disposeCollaborationBinding();
        return;
      }

      // A project hosted on someone's computer has its own backend address.
      const bindingApiBaseUrl =
        collaborationState.apiBaseUrl ?? collaboration.apiBaseUrl;
      const bindingKey = `${projectIdRef.current}:${document.relativePath}:${token}:${collaborationDisplayName}:${bindingApiBaseUrl}`;
      if (collaborationBindingRef.current?.key === bindingKey) {
        return;
      }

      disposeCollaborationBinding();
      const requestId = ++collaborationBindingRequestIdRef.current;
      setRealtimeReadyDocuments((current) => {
        if (!current.has(document.relativePath)) return current;
        const next = new Set(current);
        next.delete(document.relativePath);
        realtimeReadyDocumentsRef.current = next;
        return next;
      });
      const bindingProjectId = projectIdRef.current;
      void import("../collaboration/MonacoCollaborationBinding").then(
        ({ MonacoCollaborationBinding }) => {
          const currentDocument = documentsRef.current.find(
            (item) => item.path === activePathRef.current,
          );
          if (
            collaborationBindingRequestIdRef.current !== requestId ||
            (!visual &&
              (editorRef.current !== editor ||
                !editorModelMatchesPath(editor, document.path))) ||
            projectIdRef.current !== bindingProjectId ||
            currentDocument?.relativePath !== document.relativePath ||
            !collaborationState.enabled ||
            collaborationState.token !== token
          ) {
            return;
          }

          // Shared copies keep a history of who changed what.
          const recorder = window.latexdo.hasDiscussion?.(bindingProjectId)
            ? new HistoryRecorder({
                path: document.relativePath,
                onChange: (change) => historyUploaderFor(bindingProjectId).add(change),
              })
            : null;
          historyRecorderRef.current?.dispose();
          historyRecorderRef.current = recorder;
          collaborationBindingRef.current = new MonacoCollaborationBinding({
            editor: visual ? null : editor,
            onTextChange: visual
              ? (text) => handleEditorChangeRef.current(document.path, text)
              : undefined,
            mutationOrigin: editorMutationOriginRef.current,
            onTextTransaction: recorder ? (event) => recorder.record(event) : undefined,
            projectId: bindingProjectId,
            relativePath: document.relativePath,
            shareToken: token,
            apiBaseUrl: bindingApiBaseUrl,
            clientName: collaborationDisplayName,
            clientId: collaborationClientId(),
            color: collaboration.color,
            emoji: collaboration.emoji,
            onRemoteCursorsChange: (cursors) => {
              if (editor) showRemoteCursors(editor, cursors);
            },
            onStatusChange: (status) => {
              setLiveConnection(status);
              if (status === "connected") {
                setStatusMessage(
                  `Live collaboration syncing: ${pathForDisplay(document.relativePath)}`,
                );
              } else if (status === "error") {
                setStatusMessage("Live collaboration connection failed.");
              }
            },
            onSynced: () => {
              setRealtimeBlockedDocuments((current) => {
                if (!(document.relativePath in current)) return current;
                const next = { ...current };
                delete next[document.relativePath];
                realtimeBlockedDocumentsRef.current = next;
                return next;
              });
              setRealtimeReadyDocuments((current) => {
                const next = new Set(current).add(document.relativePath);
                realtimeReadyDocumentsRef.current = next;
                return next;
              });
              setStatusMessage(
                `Live collaboration connected: ${pathForDisplay(document.relativePath)}`,
              );
            },
            onConnectionError: (message, status) => {
              if (status && [400, 403, 404, 413, 415].includes(status)) {
                setRealtimeBlockedDocuments((current) => {
                  const next = { ...current, [document.relativePath]: message };
                  realtimeBlockedDocumentsRef.current = next;
                  return next;
                });
                setRealtimeReadyDocuments((current) => {
                  if (!current.has(document.relativePath)) return current;
                  const next = new Set(current);
                  next.delete(document.relativePath);
                  realtimeReadyDocumentsRef.current = next;
                  return next;
                });
                queueMicrotask(disposeCollaborationBinding);
                void window.latexdo
                  .readFile(bindingProjectId, document.relativePath)
                  .then((content) => {
                    if (projectIdRef.current !== bindingProjectId) return;
                    setDocuments((current) => {
                      const next = current.map((item) =>
                        item.relativePath === document.relativePath
                          ? { ...item, content, savedContent: content }
                          : item,
                      );
                      documentsRef.current = next;
                      return next;
                    });
                    setStatusMessage(
                      `Read-only authoritative copy loaded: ${pathForDisplay(document.relativePath)}`,
                    );
                  })
                  .catch((error: unknown) => {
                    setStatusMessage(
                      error instanceof Error
                        ? `Could not reload the authoritative copy: ${error.message}`
                        : "Could not reload the authoritative copy.",
                    );
                  });
              }
              setStatusMessage(`Live collaboration unavailable: ${message}`);
            },
            onPresenceChange: (users) => {
              setCollaborationState((current) => ({ ...current, users }));
            },
            onProjectChanged: (revision) => {
              setCollaborationState((current) =>
                current.revision === revision ? current : { ...current, revision },
              );
            },
            onJoinRequests: (pending) => joinRequestsRef.current(pending),
            onDiscussionChanged: (seq) => discussionSignalRef.current(seq),
          });
        },
      );
    },
    [
      collaboration.apiBaseUrl,
      collaborationDisplayName,
      collaboration.color,
      collaborationAvailable,
      collaborationState.apiBaseUrl,
      collaborationState.enabled,
      collaborationState.token,
      disposeCollaborationBinding,
      historyUploaderFor,
      latexEditorView,
      showRemoteCursors,
    ],
  );

  useEffect(() => {
    connectCollaborationBinding();
  }, [
    activePath,
    collaborationState.enabled,
    collaborationState.token,
    connectCollaborationBinding,
    projectId,
  ]);

  useEffect(() => disposeCollaborationBinding, [disposeCollaborationBinding]);

  // "Open in LatexDo" on the co-author web page sends a latexdo-app://join
  // link here. The Join field opens filled in and the person presses Join: a
  // web page never joins a project by itself.
  useEffect(() => {
    const api = window.latexdo;
    if (!api.takeJoinRequest) return;
    let disposed = false;
    const take = async () => {
      const invite = await api.takeJoinRequest().catch(() => null);
      if (disposed || !invite) return;
      setJoinTokenDraft(invite);
      setJoinCollaborationError("");
      setShareStartError("");
      setShareDialogOpen(true);
      setStatusMessage(
        "Opened from a join link. Press Join to open the shared project.",
      );
    };
    void take();
    const stop = api.onJoinRequested?.(() => void take());
    return () => {
      disposed = true;
      stop?.();
    };
  }, [
    setJoinTokenDraft,
    setJoinCollaborationError,
    setShareStartError,
    setShareDialogOpen,
    setStatusMessage,
  ]);

  useEffect(() => {
    realtimeBlockedDocumentsRef.current = {};
    realtimeReadyDocumentsRef.current = new Set();
    setRealtimeBlockedDocuments({});
    setRealtimeReadyDocuments(new Set());
  }, [projectId, collaborationState.token]);

  const applyEditorBlameDecorations = useCallback(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const model = editor.getModel();
    if (!model) return;
    if (!editorModelMatchesPath(editor, activePathRef.current)) return;

    const state = editorBlameStateRef.current;
    const now = new Date();

    const inlineDecorations: Monaco.editor.IModelDeltaDecoration[] = [];
    if (state.inlineEnabled && !state.fileBlameEnabled && state.byLine.size) {
      const position = editor.getPosition();
      if (position && position.lineNumber <= model.getLineCount()) {
        const lineNumber = position.lineNumber;
        const blame = state.byLine.get(lineNumber);
        // Nothing while typing: the lines no longer match the last commit.
        const text = !state.dirty && blame ? inlineBlameText(blame, now) : "";
        if (text) {
          const column = model.getLineMaxColumn(lineNumber);
          inlineDecorations.push({
            range: new monaco.Range(lineNumber, column, lineNumber, column),
            options: {
              // The range is empty: without this Monaco leaves the text out.
              showIfCollapsed: true,
              after: {
                content: "\u00a0\u00a0\u00a0\u00a0" + text,
                inlineClassName: "git-inline-blame",
                cursorStops: monaco.editor.InjectedTextCursorStops.None,
              },
            },
          });
        }
      }
    }
    inlineBlameDecorationsRef.current = editor.deltaDecorations(
      inlineBlameDecorationsRef.current,
      inlineDecorations,
    );

    const gutterDecorations: Monaco.editor.IModelDeltaDecoration[] = [];
    if (state.fileBlameEnabled && !state.dirty && state.byLine.size) {
      const annotations = buildBlameAnnotations([...state.byLine.values()], now);
      const lineCount = model.getLineCount();
      for (const annotation of annotations) {
        if (annotation.lineNumber > lineCount) continue;
        gutterDecorations.push({
          range: new monaco.Range(annotation.lineNumber, 1, annotation.lineNumber, 1),
          options: {
            showIfCollapsed: true,
            before: {
              content: annotation.gutterText + "\u2002",
              inlineClassName: `git-blame-gutter git-blame-heat-${annotation.heatLevel}`,
              cursorStops: monaco.editor.InjectedTextCursorStops.None,
            },
          },
        });
      }
    }
    fileBlameDecorationsRef.current = editor.deltaDecorations(
      fileBlameDecorationsRef.current,
      gutterDecorations,
    );
  }, []);

  const refreshEditorBlame = useCallback(async () => {
    const currentProject = projectIdRef.current;
    const currentPath = activePathRef.current;
    const currentDocument = documentsRef.current.find(
      (document) => document.path === currentPath,
    );
    const sequence = ++editorBlameFetchSeqRef.current;
    if (!currentProject || !currentDocument || !isTextDocument(currentDocument)) {
      setEditorBlameLines([]);
      return;
    }

    try {
      const blame = await window.latexdo.getGitBlame(
        currentProject,
        currentDocument.relativePath,
        {
          kind: "working-tree",
        },
      );
      if (
        sequence === editorBlameFetchSeqRef.current &&
        currentPath === activePathRef.current
      ) {
        setEditorBlameLines(blame);
      }
    } catch {
      if (sequence === editorBlameFetchSeqRef.current) {
        setEditorBlameLines([]);
      }
    }
  }, []);

  useEffect(() => {
    setEditorBlameLines([]);
    void refreshEditorBlame();
  }, [activePath, projectId, refreshEditorBlame]);

  useEffect(() => {
    return window.latexdo.onGitChanged((event: GitChangedEvent) => {
      if (event.projectId === projectIdRef.current) {
        void refreshEditorBlame();
      }
    });
  }, [refreshEditorBlame]);

  useEffect(() => {
    editorBlameStateRef.current = {
      byLine: blameByLine(editorBlameLines),
      dirty: activeTextDocument
        ? activeTextDocument.content !== activeTextDocument.savedContent
        : false,
      inlineEnabled: settings.inlineBlame,
      fileBlameEnabled,
    };
    applyEditorBlameDecorations();
  }, [
    editorBlameLines,
    activeTextDocument,
    settings.inlineBlame,
    fileBlameEnabled,
    applyEditorBlameDecorations,
  ]);

  useEffect(
    () => () => {
      nextEditAdapterRef.current?.dispose();
      nextEditAdapterRef.current = null;
    },
    [],
  );

  const handleEditorChange = useCallback((documentPath: string, value?: string) => {
    const nextContent = value ?? "";
    if (!documentPath) return;
    const previousDocument = documentsRef.current.find(
      (document) => document.path === documentPath,
    );
    if (previousDocument?.content === nextContent) {
      return;
    }

    if (previousDocument && isTextDocument(previousDocument)) {
      const key = bookmarkKey(
        projectPathRef.current || projectIdRef.current,
        previousDocument.relativePath,
      );
      setBookmarkStore((current) => {
        const previousLines = normalizeBookmarkLines(current[key]);
        if (!previousLines.length) {
          return current;
        }

        const remappedLines = remapBookmarkLinesForContentChange(
          previousLines,
          previousDocument.content,
          nextContent,
        );
        if (bookmarkLinesEqual(previousLines, remappedLines)) {
          return current;
        }

        const next = { ...current };
        if (remappedLines.length) {
          next[key] = remappedLines;
        } else {
          delete next[key];
        }
        return next;
      });
    }

    setDocuments((current) => {
      const nextDocuments = current.map((document) =>
        document.path === documentPath
          ? { ...document, content: nextContent }
          : document,
      );
      documentsRef.current = nextDocuments;
      return nextDocuments;
    });
  }, []);
  handleEditorChangeRef.current = handleEditorChange;

  /** An edit in the visual view, which has no code editor to pass it on. */
  const handleVisualEditorChange = useCallback(
    (documentPath: string, value: string) => {
      const binding = collaborationBindingRef.current;
      const document = documentsRef.current.find((item) => item.path === documentPath);
      if (binding && binding.relativePath === document?.relativePath) {
        binding.replaceText(value);
      }
      handleEditorChange(documentPath, value);
    },
    [handleEditorChange],
  );

  useLayoutEffect(() => {
    if (latexEditorView !== "code") {
      return;
    }

    const editor = editorRef.current;
    const model = editor?.getModel();
    if (!editor || !model || !activeDocument) {
      return;
    }

    if (!editorModelMatchesPath(editor, activeDocument.path)) {
      return;
    }

    if (model.getValue() === activeDocument.content) {
      return;
    }

    const selections = editor.getSelections() ?? [];
    const scrollTop = editor.getScrollTop();
    const scrollLeft = editor.getScrollLeft();

    editorMutationOriginRef.current.run("programmatic", () => {
      editor.executeEdits("latexdo-sync-document", [
        {
          range: model.getFullModelRange(),
          text: activeDocument.content,
          forceMoveMarkers: true,
        },
      ]);
    });

    const updatedModel = editor.getModel();
    if (updatedModel && selections.length) {
      editor.setSelections(
        selections.map((selection) => clampSelectionToModel(updatedModel, selection)),
      );
    }
    editor.setScrollTop(scrollTop);
    editor.setScrollLeft(scrollLeft);
  }, [activeDocument?.content, activeDocument?.path, latexEditorView]);

  const insertLatexBlockAtEditorPosition = useCallback(
    (text: string, position?: Monaco.IPosition | null): boolean => {
      const editor = editorRef.current;
      const model = editor?.getModel();
      const document = documentsRef.current.find(
        (item) => item.path === activePathRef.current,
      );
      if (
        !editor ||
        !model ||
        !document ||
        !editorModelMatchesPath(editor, document.path)
      ) {
        return false;
      }

      const target = position ??
        editor.getPosition() ?? {
          lineNumber: model.getLineCount(),
          column: model.getLineMaxColumn(model.getLineCount()),
        };
      const lineBefore = model
        .getLineContent(target.lineNumber)
        .slice(0, target.column - 1);
      const textToInsert = `${lineBefore.trim() ? "\n" : ""}${text}\n`;
      const startOffset = model.getOffsetAt(target);
      const range = new monaco.Range(
        target.lineNumber,
        target.column,
        target.lineNumber,
        target.column,
      );

      editor.executeEdits("latexdo-insert-block", [
        {
          range,
          text: textToInsert,
          forceMoveMarkers: true,
        },
      ]);
      editor.setPosition(model.getPositionAt(startOffset + textToInsert.length));
      editor.focus();
      return true;
    },
    [],
  );

  const editorTheme =
    chosenColor(settings) && !settings.highContrast
      ? customEditorTheme
      : monacoThemeFor(
          // Glass is around the page; the page itself is graphite.
          settings.colorTheme === "glass" ? "graphite" : settings.colorTheme,
          resolvedAppearance,
          settings.highContrast,
        );

  useEffect(
    () => () => {
      editorMouseDisposableRef.current?.dispose();
      editorScrollSyncDisposableRef.current?.dispose();
      editorScrollSyncDisposableRef.current = null;
      for (const disposable of editorActionDisposablesRef.current) {
        disposable.dispose();
      }
      editorActionDisposablesRef.current = [];
      if (editorScrollSyncTimerRef.current !== null) {
        window.clearTimeout(editorScrollSyncTimerRef.current);
        editorScrollSyncTimerRef.current = null;
      }
      if (pdfScrollSyncTimerRef.current !== null) {
        window.clearTimeout(pdfScrollSyncTimerRef.current);
        pdfScrollSyncTimerRef.current = null;
      }
      if (citationSuggestTimerRef.current !== null) {
        window.clearTimeout(citationSuggestTimerRef.current);
        citationSuggestTimerRef.current = null;
      }
      if (sourceSyncClearTimerRef.current !== null) {
        window.clearTimeout(sourceSyncClearTimerRef.current);
        sourceSyncClearTimerRef.current = null;
      }
      const editor = editorRef.current;
      if (editor) {
        sourceSyncDecorationsRef.current = editor.deltaDecorations(
          sourceSyncDecorationsRef.current,
          [],
        );
        bookmarkDecorationsRef.current = editor.deltaDecorations(
          bookmarkDecorationsRef.current,
          [],
        );
      }
    },
    [],
  );

  const openProject = async () => {
    if (requireLegalAcceptance()) {
      return;
    }
    try {
      const project = await window.latexdo.openProject();
      if (project) {
        await loadProject(project, true, false);
      }
    } catch (error) {
      setStatusMessage(
        error instanceof Error ? error.message : "Could not open folder.",
      );
    }
  };

  // A Research Space or folder opened from Finder, the Dock or the command line.
  useEffect(() => {
    return window.latexdo.onOpenRequested?.(() => {
      void (async () => {
        try {
          const project = await window.latexdo.openRequestedProject?.();
          if (project) {
            await loadProject(project, true, false);
          }
        } catch (error) {
          setStatusMessage(
            error instanceof Error ? error.message : "Could not open the file.",
          );
        }
      })();
    });
  }, [loadProject, setStatusMessage]);

  const importOverleafProject = useCallback(
    async (gitUrl: string) => {
      if (requireLegalAcceptance()) {
        return;
      }
      const project = await window.latexdo.importOverleafProject(gitUrl);
      if (project) {
        await loadProject(project, true, false);
        setStatusMessage("Overleaf project fetched locally");
      }
    },
    [loadProject, requireLegalAcceptance],
  );

  const copyToClipboard = async (text: string): Promise<void> => {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return;
    }

    const textarea = globalThis.document.createElement("textarea");
    textarea.value = text;
    textarea.style.position = "fixed";
    textarea.style.left = "-9999px";
    globalThis.document.body.append(textarea);
    textarea.focus();
    textarea.select();
    globalThis.document.execCommand("copy");
    textarea.remove();
  };

  const refreshCollaborationState = useCallback(
    async (currentProject = projectIdRef.current) => {
      if (!currentProject || !collaborationAvailable) {
        setCollaborationState({ enabled: false, users: [] });
        return;
      }

      try {
        const state = await window.latexdo.getCollaborationState(currentProject);
        setCollaborationState(state);
        if (state.currentUserRole) {
          setCurrentUserRole(state.currentUserRole);
        }
        if (typeof state.isAdmin === "boolean") {
          setIsProjectAdmin(state.isAdmin);
        }
      } catch {
        setCollaborationState({ enabled: false, users: [] });
      }
    },
    [collaborationAvailable],
  );

  // Join requests reach the owner two ways: pushed live over the open file's
  // connection the moment someone knocks, and fetched on a timer as a backstop
  // for when no file is open. Either way the owner is told at once, so a guest
  // never waits on someone who does not know they are there.
  const sharedProjectId = collaborationState.projectId ?? projectId;
  const announceJoinRequests = useCallback(
    (
      forProject: string,
      pending: CollaborationJoinRequest[],
      requireApproval?: boolean,
    ) => {
      setCollaborationState((current) => {
        if (current.projectId && current.projectId !== forProject) return current;
        const before = (current.pending ?? []).map((item) => item.clientId).join();
        const after = pending.map((item) => item.clientId).join();
        const approval = requireApproval ?? current.requireApproval;
        return before === after && current.requireApproval === approval
          ? current
          : { ...current, pending, requireApproval: approval };
      });
      const seen = seenJoinRequestsRef.current;
      seenJoinRequestsRef.current = new Set(pending.map((item) => item.clientId));
      const fresh = pending.filter((item) => !seen?.has(item.clientId));
      if (!fresh.length) return;
      const names = fresh.map((item) => item.name || "Someone").join(", ");
      const message = `${names} ${fresh.length === 1 ? "wants" : "want"} to join your project.`;
      setShareDialogOpen(true);
      setStatusMessage(message);
      const mode = loadNotificationMode();
      if (
        mode !== "do-not-disturb" &&
        mode !== "reading" &&
        !globalThis.document.hasFocus() &&
        typeof Notification !== "undefined"
      ) {
        try {
          const notification = new Notification("LatexDo", {
            body: `${message} Open LatexDo to allow it.`,
          });
          notification.onclick = () => {
            window.focus();
            notification.close();
          };
        } catch {
          // Notifications may be turned off; the Share window still shows it.
        }
      }
    },
    [setCollaborationState, setShareDialogOpen, setStatusMessage],
  );

  useEffect(() => {
    if (!sharedProjectId) return;
    joinRequestsRef.current = (pending) =>
      announceJoinRequests(sharedProjectId, pending);
  }, [announceJoinRequests, sharedProjectId]);

  useEffect(() => {
    seenJoinRequestsRef.current = null;
  }, [sharedProjectId, collaborationState.token]);

  useEffect(() => {
    if (
      !collaborationAvailable ||
      !collaborationState.enabled ||
      !collaborationState.token ||
      // Checked even with approval off: someone who was removed and asks to
      // come back always waits for the owner.
      !sharedProjectId
    ) {
      return;
    }
    let stopped = false;
    let timer: ReturnType<typeof setInterval> | null = null;
    const check = async () => {
      let result: Awaited<
        ReturnType<typeof window.latexdo.getCollaborationPermissions>
      >;
      try {
        result = await window.latexdo.getCollaborationPermissions(sharedProjectId);
      } catch {
        return;
      }
      if (stopped || !result) return;
      if (!result.isAdmin) {
        // Only the owner answers requests; guests have nothing to ask for.
        if (timer) clearInterval(timer);
        timer = null;
        return;
      }
      announceJoinRequests(
        sharedProjectId,
        result.pending ?? [],
        result.requireApproval,
      );
    };
    void check();
    timer = setInterval(() => void check(), joinRequestPollMs);
    return () => {
      stopped = true;
      if (timer) clearInterval(timer);
    };
  }, [
    announceJoinRequests,
    collaborationAvailable,
    collaborationState.enabled,
    collaborationState.token,
    sharedProjectId,
  ]);

  // The desktop app shares a project straight from this computer; there the
  // user picks how to share in the dialog before anything is exposed.
  const hostingAvailable = window.latexdo.hostsProjectsLocally === true;

  const openShareDialog = () => {
    if (!hostingAvailable) {
      void createCollaborationLink();
      return;
    }
    setShareDialogOpen(true);
    setJoinCollaborationError("");
    setShareStartError("");
    void refreshCollaborationState();
  };

  const createCollaborationLink = async (mode?: HostSharingMode) => {
    setShareDialogOpen(true);
    setJoinCollaborationError("");
    setShareStartError("");
    const currentProject = projectIdRef.current;
    if (!currentProject) {
      setStatusMessage("Paste a collaboration token or open a project to share.");
      return;
    }

    if (!collaborationAvailable) {
      setStatusMessage("Cloud collaboration is not available in this runtime.");
      return;
    }

    setCollaborationBusy(true);
    try {
      const dirtyDocuments = documentsRef.current.filter(
        (document) => document.content !== document.savedContent,
      );
      await Promise.all(dirtyDocuments.map((document) => saveDocument(document)));

      const state = mode
        ? await window.latexdo.createCollaborationLink(currentProject, {
            mode,
            projectName: projectName || undefined,
          })
        : await window.latexdo.createCollaborationLink(currentProject);
      let activeState = state;

      if (state.token && state.projectId && state.projectId !== currentProject) {
        if (state.hosted) {
          // The shared copy lives on this computer; open it directly.
          await loadProject(
            {
              id: state.projectId,
              rootPath: "",
              name: state.projectName ?? projectName,
            },
            true,
            false,
          );
        } else {
          const opened = await window.latexdo.joinCollaboration(state.token);
          if (opened.pending) {
            throw new Error(opened.message);
          }
          activeState = opened.collaboration;
          await loadProject(opened.project, true, false);
        }
      }

      setCollaborationState(activeState);
      const activeProjectId = activeState.projectId ?? projectIdRef.current;
      if (activeProjectId) {
        await loadCollaborationPermissions(activeProjectId);
      }
      const tokenOrUrl = activeState.token ?? activeState.shareUrl;
      if (activeState.hosted) {
        setStatusMessage(
          activeState.inviteCode
            ? "Sharing started. Copy the invite and send it to your collaborators."
            : "Sharing is starting…",
        );
      } else if (tokenOrUrl) {
        await copyToClipboard(tokenOrUrl);
        setCollaborationCopied(true);
        window.setTimeout(() => setCollaborationCopied(false), 1800);
        setStatusMessage("Collaboration token copied");
      } else {
        setStatusMessage("Collaboration token ready");
      }
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Could not create collaboration link";
      setStatusMessage(message);
      setShareStartError(message);
    } finally {
      setCollaborationBusy(false);
    }
  };

  const regenerateCollaborationLink = async () => {
    const currentProject = collaborationState.projectId ?? projectIdRef.current;
    if (!currentProject) {
      setStatusMessage("Open a shared project to regenerate its link.");
      return;
    }
    if (!collaborationAvailable) {
      setStatusMessage("Cloud collaboration is not available in this runtime.");
      return;
    }

    setCollaborationBusy(true);
    try {
      const state = await window.latexdo.rotateCollaborationLink(currentProject);
      setCollaborationState(state);
      const activeProjectId = state.projectId ?? currentProject;
      await loadCollaborationPermissions(activeProjectId);
      const tokenOrUrl = state.inviteCode ?? state.token ?? state.shareUrl;
      if (tokenOrUrl) {
        await copyToClipboard(tokenOrUrl);
        setCollaborationCopied(true);
        window.setTimeout(() => setCollaborationCopied(false), 1800);
        setStatusMessage(
          "New collaboration link copied. The old link no longer works.",
        );
      } else {
        setStatusMessage("Collaboration link regenerated.");
      }
    } catch (error) {
      setStatusMessage(
        error instanceof Error
          ? error.message
          : "Could not regenerate collaboration link",
      );
    } finally {
      setCollaborationBusy(false);
    }
  };

  const cancelJoinCollaboration = useCallback(() => {
    joinAttemptRef.current += 1;
    setJoinWaitingMessage("");
    setJoinCollaborationBusy(false);
  }, []);

  const joinCollaborationFromDialog = async (invite = joinTokenDraft) => {
    const token = invite.trim();
    if (!token || joinCollaborationBusy) {
      return;
    }

    const attempt = ++joinAttemptRef.current;
    setJoinCollaborationBusy(true);
    setJoinCollaborationError("");
    setStatusMessage("Joining collaboration...");
    try {
      for (const document of documentsRef.current) {
        if (document.content !== document.savedContent) await saveDocument(document);
      }
      let opened = await window.latexdo.joinCollaboration(token);
      // The owner approves newcomers: keep asking until they answer.
      while (opened.pending) {
        if (attempt !== joinAttemptRef.current) return;
        setJoinWaitingMessage(opened.message);
        setStatusMessage(opened.message);
        await new Promise((resolve) => window.setTimeout(resolve, 3000));
        if (attempt !== joinAttemptRef.current) return;
        opened = await window.latexdo.joinCollaboration(token);
      }
      if (attempt !== joinAttemptRef.current) return;
      setCollaborationState(opened.collaboration);
      setJoinTokenDraft("");
      await loadProject(opened.project, true, false);
      ctx.setWelcomeOpen(false);
      setOnlineProjectsOpen(false);
      setShareDialogOpen(false);
      setStatusMessage("Joined shared project");
      await loadCollaborationPermissions(opened.project.id);
    } catch (error) {
      if (attempt !== joinAttemptRef.current) return;
      const message =
        error instanceof Error ? error.message : "Could not join collaboration";
      setJoinCollaborationError(message);
      setStatusMessage(message);
    } finally {
      if (attempt === joinAttemptRef.current) {
        setJoinWaitingMessage("");
        setJoinCollaborationBusy(false);
      }
    }
  };

  const openLocalProjectFromLibrary = async (rootPath?: string) => {
    if (requireLegalAcceptance()) return;
    for (const document of documentsRef.current) {
      if (document.content !== document.savedContent) await saveDocument(document);
    }
    const project = rootPath
      ? await window.latexdo.openLocalProject(rootPath)
      : await window.latexdo.openProject();
    if (!project) return;
    await loadProject(project, true, false);
    ctx.setWelcomeOpen(false);
    setOnlineProjectsOpen(false);
    await loadCollaborationPermissions(project.id);
  };

  const recoverOnlineProject = async (projectId: string) => {
    // Save the current workspace before switching to the recovered copy.
    for (const document of documentsRef.current) {
      if (document.content !== document.savedContent) await saveDocument(document);
    }
    const opened = await window.latexdo.openOnlineProject(projectId);
    setCollaborationState(opened.collaboration);
    await loadProject(opened.project, true, false);
    ctx.setWelcomeOpen(false);
    setOnlineProjectsOpen(false);
    setStatusMessage(
      "Online project reopened. Use File → Export Shared Project to save a new local copy.",
    );
    await loadCollaborationPermissions(opened.project.id);
  };

  const deleteOnlineProjectFromLibrary = async (deletedId: string) => {
    await window.latexdo.deleteOnlineProject(deletedId);
    if (projectIdRef.current === deletedId) {
      disposeCollaborationBinding();
      ctx.compileRunIdRef.current += 1;
      projectIdRef.current = "";
      projectPathRef.current = "";
      activePathRef.current = "";
      documentsRef.current = [];
      ctx.setProjectId("");
      ctx.setProjectPath("");
      ctx.setProjectDisplayName("");
      ctx.setProjectEntries([]);
      ctx.setActivePath("");
      setDocuments([]);
      ctx.setRootFile("");
      ctx.rootFileRef.current = "";
      ctx.setCompileResult(null);
      ctx.setPdfData(null);
      ctx.setPdfTarget(null);
      ctx.setActiveResearchSpace(null);
      ctx.setReviewChats([]);
      ctx.setRebuttalItems([]);
      ctx.setWelcomeOpen(true);
    }
    if (collaborationState.projectId === deletedId) {
      setCollaborationState({ enabled: false, users: [] });
      setCollaborationPermissions([]);
      setIsProjectAdmin(false);
      setShareDialogOpen(false);
    }
    setStatusMessage("Online copy deleted. Local files were not changed.");
  };

  const stopCollaboration = async () => {
    const currentProject = collaborationState.projectId ?? projectIdRef.current;
    if (!currentProject || !collaborationAvailable) return;

    const hosted = Boolean(collaborationState.hosted);
    setCollaborationBusy(true);
    try {
      // Unsaved edits go into the shared copy first so they come home too.
      const dirtyDocuments = documentsRef.current.filter(
        (document) => document.content !== document.savedContent,
      );
      await Promise.all(dirtyDocuments.map((document) => saveDocument(document)));
      const state = await window.latexdo.stopCollaboration(currentProject);
      setCollaborationState(state);
      setCollaborationPermissions([]);
      if (!hosted) {
        setStatusMessage("Sharing stopped");
        return;
      }
      // Bring the shared edits home, delete the online copy, then go back to
      // the folder they came from.
      const result = await window.latexdo.saveSharedProjectToFolder(currentProject, {
        ask: false,
      });
      if (result.saved && result.project) {
        await window.latexdo.deleteSharedProject(currentProject);
        await loadProject(result.project, true, false);
        setShareDialogOpen(false);
        setStatusMessage(
          `Sharing stopped. ${result.written ?? 0} changed file(s) saved to your folder; the online copy was deleted.`,
        );
      } else {
        setStatusMessage(
          "Sharing stopped. The shared copy stays open until you save it to your folder.",
        );
      }
    } catch (error) {
      setStatusMessage(
        error instanceof Error ? error.message : "Could not stop sharing",
      );
    } finally {
      setCollaborationBusy(false);
    }
  };

  const saveSharedProjectToFolder = async () => {
    const currentProject = collaborationState.projectId ?? projectIdRef.current;
    if (!currentProject) return;
    setCollaborationBusy(true);
    try {
      const result = await window.latexdo.saveSharedProjectToFolder(currentProject);
      if (result.saved) {
        setStatusMessage(
          `Saved ${result.written ?? 0} changed file(s) to ${result.folder ?? "your folder"}.`,
        );
      }
    } catch (error) {
      setStatusMessage(
        error instanceof Error ? error.message : "Could not save to your folder",
      );
    } finally {
      setCollaborationBusy(false);
    }
  };

  /**
   * File → Export Shared Project: a local copy of the shared project in a new
   * folder, for owners and guests. The shared project stays as it is.
   */
  const exportSharedProject = async () => {
    const currentProject = collaborationState.projectId ?? projectIdRef.current;
    if (!currentProject) {
      setStatusMessage("Open a shared project to export it.");
      return;
    }
    setCollaborationBusy(true);
    setStatusMessage("Exporting the shared project…");
    try {
      const result = await window.latexdo.exportSharedProject(
        currentProject,
        collaborationState.projectName ?? projectName ?? "",
      );
      if (result.notShared) {
        setStatusMessage(
          "This project is already a folder on your computer: only shared projects need exporting.",
        );
        return;
      }
      if (!result.exported) {
        setStatusMessage("Export cancelled.");
        return;
      }
      const left = result.skipped
        ? ` ${result.skipped} file(s) with unsafe names were left out.`
        : "";
      if (result.project) {
        await loadProject(result.project, true, false);
        setStatusMessage(
          `Opened your exported copy (${result.written ?? 0} files). It is not shared.${left}`,
        );
      } else {
        setStatusMessage(
          `Exported ${result.written ?? 0} file(s) to ${result.folder ?? "a new folder"}.${left}`,
        );
      }
    } catch (error) {
      setStatusMessage(
        error instanceof Error ? error.message : "Could not export the shared project",
      );
    } finally {
      setCollaborationBusy(false);
    }
  };

  /**
   * Leaves the shared copy: stops sharing if it is on, saves the shared edits
   * into the owner's folder and opens that folder again (with Git and local
   * builds).
   */
  const returnToOwnFolder = async () => {
    const currentProject = collaborationState.projectId ?? projectIdRef.current;
    if (!currentProject) return;
    if (collaborationState.enabled) {
      await stopCollaboration();
      return;
    }
    setCollaborationBusy(true);
    try {
      const result = await window.latexdo.saveSharedProjectToFolder(currentProject, {
        ask: false,
      });
      if (result.saved && result.project) {
        await window.latexdo.deleteSharedProject(currentProject);
        await loadProject(result.project, true, false);
        setShareDialogOpen(false);
        setStatusMessage(
          `Back in your folder. ${result.written ?? 0} changed file(s) saved from the shared copy; the online copy was deleted.`,
        );
      } else {
        setShareStartError("Could not find your folder. Use Save to my folder first.");
      }
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Could not go back to your folder";
      setStatusMessage(message);
      setShareStartError(message);
    } finally {
      setCollaborationBusy(false);
    }
  };

  const changeCollaborationApproval = async (requireApproval: boolean) => {
    const currentProject = collaborationState.projectId ?? projectIdRef.current;
    if (!currentProject) return;
    try {
      setCollaborationState(
        await window.latexdo.setCollaborationApproval(currentProject, requireApproval),
      );
      setStatusMessage(
        requireApproval
          ? "New people now wait for your approval."
          : "Anyone with the invite can join.",
      );
    } catch (error) {
      setStatusMessage(
        error instanceof Error ? error.message : "Could not change the join setting",
      );
    }
  };

  const resolveCollaborationRequest = async (clientId: string, approve: boolean) => {
    const currentProject = collaborationState.projectId ?? projectIdRef.current;
    if (!currentProject) return;
    try {
      setCollaborationState(
        await window.latexdo.resolveCollaborationRequest(
          currentProject,
          clientId,
          approve,
        ),
      );
      await loadCollaborationPermissions(currentProject);
    } catch (error) {
      setStatusMessage(
        error instanceof Error ? error.message : "Could not answer the join request",
      );
    }
  };

  const [canTransferAdmin, setCanTransferAdmin] = useState(false);
  const loadCollaborationPermissions = useCallback(
    async (projectId: string) => {
      if (!collaborationAvailable) return;

      try {
        const result = await window.latexdo.getCollaborationPermissions(projectId);
        setCollaborationPermissions(result.permissions);
        setIsProjectAdmin(result.isAdmin);
        setCanTransferAdmin(result.canTransferAdmin === true);
        setCurrentUserRole(result.currentUserRole as "admin" | "editor" | "viewer");
      } catch {
        setCollaborationPermissions([]);
        setIsProjectAdmin(false);
        setCanTransferAdmin(false);
        setCurrentUserRole("viewer");
      }
    },
    [collaborationAvailable],
  );

  // Admin invitations: the invited person hears of them and answers in Share.
  const adminOfferProjectId =
    collaborationAvailable &&
    collaborationState.enabled &&
    sharedProjectId &&
    window.latexdo.hasDiscussion?.(sharedProjectId)
      ? sharedProjectId
      : null;
  const adminOffers = useAdminOffers({
    projectId: adminOfferProjectId,
    onPermissions: useCallback(
      (result) => {
        setCollaborationPermissions(result.permissions);
        setIsProjectAdmin(result.isAdmin);
        setCanTransferAdmin(result.canTransferAdmin === true);
      },
      [setCollaborationPermissions, setIsProjectAdmin],
    ),
    openShare: useCallback(() => setShareDialogOpen(true), [setShareDialogOpen]),
    watching: ctx.shareDialogOpen,
    reload: useCallback(async () => {
      if (adminOfferProjectId) await loadCollaborationPermissions(adminOfferProjectId);
    }, [adminOfferProjectId, loadCollaborationPermissions]),
  });

  return {
    onlineProjectsOpen,
    setOnlineProjectsOpen,
    recoverOnlineProject,
    deleteOnlineProjectFromLibrary,
    liveConnection,
    discussionSignalRef,
    connectCollaborationBinding,
    applyEditorBlameDecorations,
    handleEditorChange,
    handleVisualEditorChange,
    insertLatexBlockAtEditorPosition,
    editorTheme,
    openProject,
    openLocalProjectFromLibrary,
    importOverleafProject,
    copyToClipboard,
    refreshCollaborationState,
    hostingAvailable,
    openShareDialog,
    returnToOwnFolder,
    createCollaborationLink,
    regenerateCollaborationLink,
    cancelJoinCollaboration,
    joinCollaborationFromDialog,
    stopCollaboration,
    saveSharedProjectToFolder,
    exportSharedProject,
    changeCollaborationApproval,
    resolveCollaborationRequest,
    loadCollaborationPermissions,
    canTransferAdmin,
    adminOffers,
    collaboratorLines,
    revealCollaborator,
    followCollaboratorOnOpen,
  };
}
