import {
  saveOpenDocument,
  setOpenTabs,
  writeProjectFile,
} from "../collaboration/liveDocuments";
import { mergeReviewData } from "../../collaborations/reviewData.mjs";
import { useCallback, useEffect, useRef } from "react";
import { ensureMetadataIgnore } from "../features/project/metadataIgnore";
import {
  projectDataFolder,
  projectDataPath,
  reviewPathsForDisk,
  reviewPathsFromDisk,
} from "../features/project/projectDataPath";
import { normalizeLatexDoReviewMarkup, usesLatexDoReviewMacros } from "../reviewMarkup";
import type { OpenDocument, ProjectEntry, RebuttalItem, ReviewChat } from "../types";
import {
  isProjectSearchablePath,
  type ProjectSearchFile,
} from "../search/projectSearch";
import { isBibFile, isTexFile } from "../latex/citationAnalysis";
import { pathForDisplay } from "../pathDisplay";
import { figureBytesToDataUrl, figurePreviewMimeType } from "../figurePreview";
import {
  bookmarksStorageKey,
  hasProjectTreeLimitEntry,
  projectListOptionsFromSettings,
} from "../features/settings/settings";
import {
  flattenEntries,
  normalizeRelativePath,
} from "../features/project/projectUtils";
import {
  normalizeRebuttalItem,
  removeLegacyReviewPlaceholders,
} from "../features/review/reviewState";
import {
  OpenDocumentOptions,
  isPreviewAssetMimeType,
  isTextDocument,
  reviewSnapshot,
} from "./appShared";
import type { AppCtx02 } from "./appContext";
import { markDocumentsSaved } from "./markDocumentsSaved";

const reviewDataFile = ".latexdo/review_data.json";

export function useAppProjectFiles(ctx: AppCtx02) {
  const {
    activePath,
    activePathRef,
    allProjectEntries,
    bookmarkStore,
    documents,
    documentsRef,
    engine,
    engineRef,
    figurePreviewCacheRef,
    hideProjectEntries,
    hideProjectEntriesRef,
    projectEntriesRef,
    projectId,
    projectIdRef,
    projectPath,
    projectPathRef,
    projectSearchRefreshNonce,
    rebuttalItems,
    reviewChats,
    reviewDataReadyRef,
    reviewSaveQueueRef,
    reviewSavedSnapshotRef,
    rootFile,
    rootFileRef,
    setActivePath,
    setCitationLibraryError,
    setCitationLibraryLoading,
    setCitationProjectFiles,
    setDocuments,
    setProjectEntries,
    setProjectSearchError,
    setProjectSearchFiles,
    setProjectSearchLoading,
    setRebuttalItems,
    setReviewChats,
    setStatusMessage,
    settings,
    settingsRef,
  } = ctx;

  useEffect(() => {
    projectIdRef.current = projectId;
    figurePreviewCacheRef.current.clear();
  }, [projectId]);

  useEffect(() => {
    projectPathRef.current = projectPath;
  }, [projectPath]);

  useEffect(() => {
    hideProjectEntriesRef.current = hideProjectEntries;
  }, [hideProjectEntries]);

  useEffect(() => {
    setOpenTabs(() => ({
      projectId: projectIdRef.current,
      documents: documentsRef.current,
    }));
  }, [documentsRef, projectIdRef]);

  useEffect(() => {
    activePathRef.current = activePath;
  }, [activePath]);

  useEffect(() => {
    rootFileRef.current = rootFile;
  }, [rootFile]);

  useEffect(() => {
    engineRef.current = engine;
  }, [engine]);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    window.localStorage.setItem(bookmarksStorageKey, JSON.stringify(bookmarkStore));
  }, [bookmarkStore]);

  useEffect(() => {
    if (!projectId || hideProjectEntries) {
      setCitationProjectFiles([]);
      setCitationLibraryError("");
      setCitationLibraryLoading(false);
      return;
    }

    const sourceEntries = allProjectEntries.filter(
      (entry) =>
        entry.type === "file" && (isTexFile(entry.name) || isBibFile(entry.name)),
    );

    if (!sourceEntries.length) {
      setCitationProjectFiles([]);
      setCitationLibraryError("");
      setCitationLibraryLoading(false);
      return;
    }

    let cancelled = false;
    setCitationLibraryLoading(true);

    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const openDocuments = new Map(
            documentsRef.current.map((document) => [
              normalizeRelativePath(document.relativePath),
              document.content,
            ]),
          );
          // One unreadable file must not hide the rest of the bibliography.
          const unreadable: string[] = [];
          const reads = await Promise.all(
            sourceEntries.map(async (entry) => {
              const normalizedPath = normalizeRelativePath(entry.relativePath);
              try {
                const content =
                  openDocuments.get(normalizedPath) ??
                  (await window.latexdo.readFile(projectId, entry.relativePath));
                return { path: normalizedPath, content };
              } catch {
                unreadable.push(pathForDisplay(entry.relativePath));
                return null;
              }
            }),
          );
          const files = reads.filter(
            (file): file is { path: string; content: string } => file !== null,
          );

          if (!cancelled) {
            setCitationProjectFiles(files);
            setCitationLibraryError(
              unreadable.length
                ? `Could not read ${unreadable.join(", ")}; citations from ${
                    unreadable.length === 1 ? "it are" : "them are"
                  } missing.`
                : "",
            );
          }
        } catch (error) {
          if (!cancelled) {
            setCitationLibraryError(
              error instanceof Error
                ? error.message
                : "Could not scan project citations",
            );
          }
        } finally {
          if (!cancelled) {
            setCitationLibraryLoading(false);
          }
        }
      })();
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [allProjectEntries, documents, hideProjectEntries, projectId]);

  useEffect(() => {
    if (!projectId || hideProjectEntries) {
      setProjectSearchFiles([]);
      setProjectSearchError("");
      setProjectSearchLoading(false);
      return;
    }

    const sourceEntries = allProjectEntries.filter(
      (entry) => entry.type === "file" && isProjectSearchablePath(entry.relativePath),
    );

    if (!sourceEntries.length) {
      setProjectSearchFiles([]);
      setProjectSearchError("");
      setProjectSearchLoading(false);
      return;
    }

    let cancelled = false;
    setProjectSearchLoading(true);

    const timer = window.setTimeout(() => {
      void (async () => {
        const openDocuments = new Map(
          documentsRef.current.map((document) => [
            normalizeRelativePath(document.relativePath),
            document.content,
          ]),
        );
        const reads = await Promise.all(
          sourceEntries.map(async (entry) => {
            const normalizedPath = normalizeRelativePath(entry.relativePath);
            try {
              const content =
                openDocuments.get(normalizedPath) ??
                (await window.latexdo.readFile(projectId, entry.relativePath));
              return {
                file: { path: normalizedPath, content } satisfies ProjectSearchFile,
                error: "",
              };
            } catch (error) {
              return {
                file: null,
                error:
                  error instanceof Error
                    ? `${pathForDisplay(entry.relativePath)}: ${error.message}`
                    : pathForDisplay(entry.relativePath),
              };
            }
          }),
        );

        if (cancelled) {
          return;
        }

        const files = reads
          .map((read) => read.file)
          .filter((file): file is ProjectSearchFile => Boolean(file));
        const failedReads = reads.filter((read) => read.error);
        setProjectSearchFiles(files);
        setProjectSearchError(
          failedReads.length
            ? `Skipped ${failedReads.length} unreadable file${
                failedReads.length === 1 ? "" : "s"
              }.`
            : "",
        );
        setProjectSearchLoading(false);
      })().catch((error) => {
        if (!cancelled) {
          setProjectSearchError(
            error instanceof Error ? error.message : "Could not scan project files.",
          );
          setProjectSearchLoading(false);
        }
      });
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    allProjectEntries,
    documents,
    hideProjectEntries,
    projectId,
    projectSearchRefreshNonce,
  ]);

  const refreshProject = useCallback(async (id = projectIdRef.current) => {
    if (!id) {
      return [];
    }
    const entries = await window.latexdo.listProject(
      id,
      projectListOptionsFromSettings(settingsRef.current),
    );
    // Another project was opened while this one was read.
    if (projectIdRef.current && projectIdRef.current !== id) return entries;
    setProjectEntries(entries);
    if (hasProjectTreeLimitEntry(entries)) {
      setStatusMessage("Project tree was limited. Adjust tree limits in Settings.");
    }
    return entries;
  }, []);

  useEffect(() => {
    if (!projectId || hideProjectEntries) {
      return;
    }
    void refreshProject(projectId);
  }, [
    hideProjectEntries,
    projectId,
    refreshProject,
    settings.projectTreeIgnoredNames,
    settings.projectTreeMaxDepth,
    settings.projectTreeMaxEntries,
  ]);

  const openDocument = useCallback(
    async (
      entry: ProjectEntry,
      targetProject = projectIdRef.current,
      options: OpenDocumentOptions = {},
    ) => {
      if (entry.type !== "file") {
        return;
      }

      const existing = documentsRef.current.find(
        (document) => document.path === entry.path,
      );
      if (existing) {
        setActivePath(entry.path);
        activePathRef.current = entry.path;
        return;
      }

      const assetMimeType = figurePreviewMimeType(entry.relativePath);
      if (isPreviewAssetMimeType(assetMimeType)) {
        try {
          const bytes = await window.latexdo.readAsset(
            targetProject,
            entry.relativePath,
          );
          if (projectIdRef.current !== targetProject) return;
          const assetDataUrl = figureBytesToDataUrl(bytes, assetMimeType);
          const document: OpenDocument = {
            path: entry.path,
            relativePath: entry.relativePath,
            name: entry.name,
            kind: "asset",
            content: "",
            savedContent: "",
            assetMimeType,
            assetDataUrl,
            assetBytes: bytes,
            assetSizeBytes: bytes.byteLength,
          };
          setDocuments((current) => {
            if (current.some((item) => item.path === document.path)) {
              documentsRef.current = current;
              return current;
            }
            const nextDocuments = [...current, document];
            documentsRef.current = nextDocuments;
            return nextDocuments;
          });
          setActivePath(entry.path);
          activePathRef.current = entry.path;
          if (options.announce !== false) {
            setStatusMessage(`Opened ${pathForDisplay(entry.relativePath)}`);
          }
        } catch (error) {
          if (options.announce !== false) {
            setStatusMessage(
              error instanceof Error
                ? error.message
                : `Could not open ${pathForDisplay(entry.relativePath)}`,
            );
          }
        }
        return;
      }

      let content: string;
      try {
        content = await window.latexdo.readFile(targetProject, entry.relativePath);
      } catch (error) {
        if (options.announce !== false) {
          setStatusMessage(
            error instanceof Error
              ? error.message
              : `Could not open ${pathForDisplay(entry.relativePath)}`,
          );
        }
        return;
      }
      // Opened too late: in another project, saving it would replace that
      // project's file of the same name.
      if (projectIdRef.current !== targetProject) return;
      const document: OpenDocument = {
        path: entry.path,
        relativePath: entry.relativePath,
        name: entry.name,
        kind: "text",
        content,
        savedContent: content,
      };
      setDocuments((current) => {
        if (current.some((item) => item.path === document.path)) {
          documentsRef.current = current;
          return current;
        }
        const nextDocuments = [...current, document];
        documentsRef.current = nextDocuments;
        return nextDocuments;
      });
      setActivePath(entry.path);
      activePathRef.current = entry.path;
      if (options.announce !== false) {
        setStatusMessage(`Opened ${pathForDisplay(entry.relativePath)}`);
      }
    },
    [],
  );

  const ensurePreambleMacros = (content: string): string => {
    const macroStart = "% --- LatexDo Review & Rebuttal Macros ---";
    const macroEnd = "% ----------------------------------------";
    const macros = String.raw`${macroStart}
\usepackage{xcolor}
\definecolor{LatexDoDiffAdd}{HTML}{1A7F37}
\definecolor{LatexDoDiffRemove}{HTML}{B42318}
\definecolor{LatexDoRule}{HTML}{8C959F}
\makeatletter
\@ifundefined{latexdoBlockTitle}{%
  \long\def\latexdoBlockTitle#1{%
    \par\noindent\textbf{\MakeUppercase{#1}}\par\nobreak\vspace{0.25em}%
  }%
}{}
\@ifundefined{latexdoDiffRemoved}{%
  \long\def\latexdoDiffRemoved#1{%
    \par\noindent{\ttfamily\color{LatexDoDiffRemove}- }{\color{LatexDoDiffRemove}#1}\par%
  }%
}{}
\@ifundefined{latexdoDiffAdded}{%
  \long\def\latexdoDiffAdded#1{%
    \par\noindent{\ttfamily\color{LatexDoDiffAdd}+ }{\color{LatexDoDiffAdd}#1}\par%
  }%
}{}
\@ifundefined{latexdoreviewercomment}{%
  \long\def\latexdoreviewercomment#1{%
    \par\smallskip
    \noindent{\color{LatexDoRule}\rule{2pt}{1.35em}}\hspace{0.65em}%
    \begin{minipage}[t]{0.92\linewidth}%
      \footnotesize\textbf{Reviewer comment.} #1%
    \end{minipage}\par
    \smallskip
  }%
}{}
\@ifundefined{reviewercomment}{%
  \long\def\reviewercomment#1#2{%
    #1\latexdoreviewercomment{#2}%
  }%
}{}
\@ifundefined{rebuttal}{%
  \long\def\rebuttal#1#2#3#4{%
    \par\medskip
    \noindent{\color{LatexDoRule}\rule{\linewidth}{0.4pt}}\par
    \latexdoBlockTitle{Text}#1\par
    \latexdoBlockTitle{Reviewer comment}#2\par
    \latexdoBlockTitle{Author answer}#3\par
    \latexdoBlockTitle{Changes (diff)}
    \latexdoDiffRemoved{#1}
    \latexdoDiffAdded{#4}
    \noindent{\color{LatexDoRule}\rule{\linewidth}{0.4pt}}\par
    \medskip
  }%
}{}
\makeatother
${macroEnd}
`;
    const macroStartIndex = content.indexOf(macroStart);
    if (macroStartIndex !== -1) {
      const macroEndIndex = content.indexOf(macroEnd, macroStartIndex);
      if (macroEndIndex !== -1) {
        return (
          content.slice(0, macroStartIndex) +
          macros +
          content.slice(macroEndIndex + macroEnd.length).replace(/^\n/, "")
        );
      }
    }
    const docStart = content.indexOf("\\begin{document}");
    if (docStart === -1) return macros + content;
    return content.slice(0, docStart) + macros + content.slice(docStart);
  };

  const findProjectEntry = (relativePath: string): ProjectEntry | undefined => {
    const normalizedPath = normalizeRelativePath(relativePath);
    return flattenEntries(projectEntriesRef.current).find(
      (entry) =>
        entry.type === "file" &&
        normalizeRelativePath(entry.relativePath) === normalizedPath,
    );
  };

  const findOpenDocument = (relativePath: string): OpenDocument | undefined => {
    const normalizedPath = normalizeRelativePath(relativePath);
    return documentsRef.current.find(
      (document) => normalizeRelativePath(document.relativePath) === normalizedPath,
    );
  };

  const projectUsesLatexDoReviewMacros = async (
    currentProject: string,
  ): Promise<boolean> => {
    if (
      documentsRef.current.some((document) => usesLatexDoReviewMacros(document.content))
    ) {
      return true;
    }

    const openDocumentPaths = new Set(
      documentsRef.current.map((document) =>
        normalizeRelativePath(document.relativePath),
      ),
    );
    const texEntries = flattenEntries(projectEntriesRef.current).filter(
      (entry) =>
        entry.type === "file" &&
        entry.name.endsWith(".tex") &&
        !openDocumentPaths.has(normalizeRelativePath(entry.relativePath)),
    );

    for (const entry of texEntries) {
      // A file LatexDo cannot read (e.g. not UTF-8) must not block the build.
      const content = await window.latexdo
        .readFile(currentProject, entry.relativePath)
        .catch(() => "");
      if (usesLatexDoReviewMacros(content)) {
        return true;
      }
    }

    return false;
  };

  const normalizeReviewMarkupForCompile = async (
    currentProject: string,
  ): Promise<Map<string, string>> => {
    const normalizedContents = new Map<string, string>();
    const texEntries = flattenEntries(projectEntriesRef.current).filter(
      (entry) => entry.type === "file" && entry.name.endsWith(".tex"),
    );

    for (const entry of texEntries) {
      const openDocument = findOpenDocument(entry.relativePath);
      // An unreadable file is left untouched rather than failing the build.
      const content =
        openDocument?.content ??
        (await window.latexdo
          .readFile(currentProject, entry.relativePath)
          .catch(() => null));
      if (content === null) continue;
      const normalizedContent = normalizeLatexDoReviewMarkup(content);

      if (normalizedContent !== content) {
        await writeProjectFile(currentProject, entry.relativePath, normalizedContent);
        normalizedContents.set(
          normalizeRelativePath(entry.relativePath),
          normalizedContent,
        );
      }
    }

    return normalizedContents;
  };

  const saveDocumentsForCompile = async (
    currentProject: string,
    dirtyDocuments: OpenDocument[],
  ): Promise<void> => {
    const rootRelativePath = rootFileRef.current;
    const contentsAtStart = new Map(
      documentsRef.current.map((document) => [
        normalizeRelativePath(document.relativePath),
        document.content,
      ]),
    );
    const rootEntry = findProjectEntry(rootRelativePath);
    const rootDocument = findOpenDocument(rootRelativePath);
    const savedContents = await normalizeReviewMarkupForCompile(currentProject);

    const reviewMacrosNeeded = await projectUsesLatexDoReviewMacros(currentProject);
    if (reviewMacrosNeeded && rootEntry) {
      // As it is now: typing went on while the files above were read.
      const openRoot = findOpenDocument(rootRelativePath);
      if (openRoot) {
        contentsAtStart.set(normalizeRelativePath(rootRelativePath), openRoot.content);
      }
      const rootContent =
        openRoot?.content ??
        (await window.latexdo.readFile(currentProject, rootEntry.relativePath));
      const rootContentWithMacros = ensurePreambleMacros(rootContent);
      if (
        rootContentWithMacros !== rootContent ||
        openRoot?.content !== openRoot?.savedContent
      ) {
        await writeProjectFile(
          currentProject,
          rootEntry.relativePath,
          rootContentWithMacros,
        );
        savedContents.set(
          normalizeRelativePath(rootEntry.relativePath),
          rootContentWithMacros,
        );
      }
    }

    await Promise.all(
      dirtyDocuments
        .filter(
          (document) =>
            isTextDocument(document) &&
            normalizeRelativePath(document.relativePath) !==
              normalizeRelativePath(rootRelativePath) &&
            !savedContents.has(normalizeRelativePath(document.relativePath)),
        )
        .map(async (document) => {
          await saveOpenDocument(currentProject, document);
          savedContents.set(
            normalizeRelativePath(document.relativePath),
            document.content,
          );
        }),
    );

    if (
      !reviewMacrosNeeded &&
      rootDocument &&
      rootDocument.content !== rootDocument.savedContent
    ) {
      const normalizedPath = normalizeRelativePath(rootDocument.relativePath);
      if (!savedContents.has(normalizedPath)) {
        await saveOpenDocument(currentProject, rootDocument);
        savedContents.set(normalizedPath, rootDocument.content);
      }
    }

    if (savedContents.size > 0) {
      const writes = new Map(
        [...savedContents].map(([path, written]) => [
          path,
          { from: contentsAtStart.get(path) ?? written, written },
        ]),
      );
      setDocuments((current) => {
        const nextDocuments = markDocumentsSaved(current, writes);
        documentsRef.current = nextDocuments;
        return nextDocuments;
      });
    }
  };

  const deletedReviewIds = useRef<string[]>([]);
  const latestReviewState = useRef({ chats: reviewChats, items: rebuttalItems });
  latestReviewState.current = { chats: reviewChats, items: rebuttalItems };
  const reviewLoadGeneration = useRef(0);
  const reviewRetryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const failedReviewProject = useRef<string | null>(null);
  const pendingReviewEdits = useRef<{
    project: string;
    chats: ReviewChat[];
    items: RebuttalItem[];
  } | null>(null);
  useEffect(
    () => () => {
      reviewLoadGeneration.current++;
      if (reviewRetryTimer.current) clearTimeout(reviewRetryTimer.current);
    },
    [],
  );

  const saveReviewData = useCallback(
    async (chats: ReviewChat[], items: RebuttalItem[]) => {
      const currentProject = projectIdRef.current;
      if (!currentProject) return;
      if (!reviewDataReadyRef.current) {
        // The stored review data never loaded for this project; writing now
        // would overwrite it with a partial view.
        if (failedReviewProject.current === currentProject) {
          pendingReviewEdits.current = { project: currentProject, chats, items };
          setStatusMessage(
            "Review changes are kept in this window but are not being saved yet. Retrying the saved review file automatically.",
          );
        }
        return;
      }

      // Serialize writes so a slow earlier save cannot land after (and
      // overwrite) a newer one.
      const write = reviewSaveQueueRef.current.then(async () => {
        await ensureMetadataIgnore(currentProject);
        let previous: { chats?: ReviewChat[] } = {};
        try {
          previous = JSON.parse(reviewSavedSnapshotRef.current || "{}");
        } catch {
          /* No valid baseline yet. */
        }
        const remaining = new Set(chats.map((chat) => chat.id));
        deletedReviewIds.current = [
          ...new Set([
            ...deletedReviewIds.current,
            ...(previous.chats ?? [])
              .filter((chat) => !remaining.has(chat.id))
              .map((chat) => chat.id),
          ]),
        ];
        const data = JSON.stringify(
          {
            ...reviewPathsForDisk(projectDataFolder(currentProject), { chats, items }),
            ...(deletedReviewIds.current.length
              ? { deletedChatIds: deletedReviewIds.current }
              : {}),
          },
          null,
          2,
        );
        const filePath = projectDataPath(currentProject, reviewDataFile);
        await writeProjectFile(currentProject, filePath, data);
      });
      reviewSaveQueueRef.current = write.catch(() => undefined);
      try {
        await write;
        if (projectIdRef.current === currentProject) {
          reviewSavedSnapshotRef.current = reviewSnapshot(chats, items);
        }
      } catch (e) {
        console.error("Failed to save review data", e);
        setStatusMessage(
          "Could not save review data — your latest review change may be lost. Check your connection and try again.",
        );
      }
    },
    [],
  );

  const loadReviewData = useCallback(
    async (id: string) => {
      const generation = ++reviewLoadGeneration.current;
      deletedReviewIds.current = [];
      if (reviewRetryTimer.current) clearTimeout(reviewRetryTimer.current);
      reviewDataReadyRef.current = false;
      failedReviewProject.current = null;
      pendingReviewEdits.current = null;
      const current = () =>
        generation === reviewLoadGeneration.current && projectIdRef.current === id;
      const filePath = projectDataPath(id, reviewDataFile);
      const attempt = async (retry: number): Promise<void> => {
        try {
          // Let an earlier save finish before reading the same file again.
          await reviewSaveQueueRef.current;
          const exists = await window.latexdo.fileExists(id, filePath);
          if (!current()) return;
          const content = exists ? await window.latexdo.readFile(id, filePath) : "{}";
          if (!current()) return;
          const parsed = JSON.parse(content.replace(/^\uFEFF/, ""));
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
            throw new Error("The saved review file must contain a JSON object.");
          }
          const { chats, items } = reviewPathsFromDisk(projectDataFolder(id), parsed);
          deletedReviewIds.current = Array.isArray(parsed.deletedChatIds)
            ? parsed.deletedChatIds
            : [];
          if (
            (chats != null && !Array.isArray(chats)) ||
            (items != null && !Array.isArray(items))
          ) {
            throw new Error("The saved review file has invalid chats or items.");
          }
          const nextItems = (items ?? []).map(normalizeRebuttalItem);
          const normalizedChats = removeLegacyReviewPlaceholders(chats ?? []);
          const pending = pendingReviewEdits.current;
          const recovered = failedReviewProject.current === id;
          const merge = <T extends { id: string }>(saved: T[], edited: T[]) => [
            ...new Map([...saved, ...edited].map((item) => [item.id, item])).values(),
          ];
          const nextChats =
            pending?.project === id
              ? merge(normalizedChats.chats, pending.chats)
              : normalizedChats.chats;
          const mergedItems =
            pending?.project === id ? merge(nextItems, pending.items) : nextItems;
          reviewSavedSnapshotRef.current =
            normalizedChats.changed || pending?.project === id
              ? ""
              : reviewSnapshot(nextChats, mergedItems);
          setReviewChats(nextChats);
          setRebuttalItems(mergedItems);
          reviewDataReadyRef.current = true;
          failedReviewProject.current = null;
          pendingReviewEdits.current = null;
          if (recovered)
            setStatusMessage(
              "Review data recovered. Review saving is available again.",
            );
          if (normalizedChats.changed || pending?.project === id)
            await saveReviewData(nextChats, mergedItems);
        } catch (e) {
          if (!current()) return;
          failedReviewProject.current = id;
          if (retry === 0) {
            console.error("Failed to load review data", e);
            const detail = e instanceof Error ? e.message : String(e);
            setStatusMessage(
              `Could not read ${filePath}: ${detail}. Existing review data is preserved; retrying automatically. Keep this window open for unsaved review edits.`,
            );
          }
          // Back off while offline; a later successful read restores saving without a reload.
          reviewRetryTimer.current = setTimeout(
            () => {
              if (current()) void attempt(retry + 1);
            },
            Math.min(3000 * 2 ** Math.min(retry, 4), 30000),
          );
        }
      };
      await attempt(0);
    },
    [saveReviewData],
  );

  // Review metadata is not an open editor document, so refresh it independently
  // of the editor binding. Merge replies before updating state, preserving drafts.
  useEffect(() => {
    if (!projectId || !ctx.collaborationState?.enabled) return;
    // The cleanup flips this while a sync awaits, so it is a property that each
    // check reads afresh after an await.
    const run = { stopped: false };
    let reading = false;
    const sync = async () => {
      if (reading || !reviewDataReadyRef.current || run.stopped) return;
      reading = true;
      try {
        await reviewSaveQueueRef.current;
        if (run.stopped) return;
        const path = projectDataPath(projectId, reviewDataFile);
        if (!(await window.latexdo.fileExists(projectId, path))) return;
        const remote = reviewPathsFromDisk(
          projectDataFolder(projectId),
          JSON.parse(await window.latexdo.readFile(projectId, path)),
        );
        if (run.stopped || projectIdRef.current !== projectId) return;
        const local = latestReviewState.current;
        let previous: { chats?: ReviewChat[] } = {};
        try {
          previous = JSON.parse(reviewSavedSnapshotRef.current || "{}");
        } catch {
          /* No valid baseline yet. */
        }
        const removed = (previous.chats ?? [])
          .filter((chat) => !local.chats.some((item) => item.id === chat.id))
          .map((chat) => chat.id);
        const merged = mergeReviewData(remote, {
          ...local,
          deletedChatIds: [...deletedReviewIds.current, ...removed],
        });
        deletedReviewIds.current = merged.deletedChatIds;
        if (JSON.stringify(merged.chats) !== JSON.stringify(local.chats)) {
          setReviewChats(merged.chats);
        }
      } catch {
        // Keep local replies and retry after a transient disconnect.
      } finally {
        reading = false;
      }
    };
    void sync();
    const timer = window.setInterval(() => void sync(), 3000);
    return () => {
      run.stopped = true;
      window.clearInterval(timer);
    };
  }, [projectId, ctx.collaborationState?.enabled]);

  // One place saves review data, from the committed state. Handlers only
  // update state, so a save can never write a stale copy of the other list.
  useEffect(() => {
    const snapshot = reviewSnapshot(reviewChats, rebuttalItems);
    if (snapshot === reviewSavedSnapshotRef.current) return;
    void saveReviewData(reviewChats, rebuttalItems);
  }, [rebuttalItems, reviewChats, saveReviewData]);

  return {
    refreshProject,
    openDocument,
    ensurePreambleMacros,
    saveDocumentsForCompile,
    saveReviewData,
    loadReviewData,
  };
}
