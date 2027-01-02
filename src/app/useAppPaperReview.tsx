import { useCallback, useRef } from "react";
import { createReviewId } from "../features/review/rebuttalSource";
import { emitProductEvent } from "../features/onboarding/core/ProductEvents";
import { isAiConfigured } from "../components/AiSidebar";
import {
  buildPaperReviewPrompt,
  paperReviewDisplayText,
  type PaperReviewContext,
} from "../features/ai/paperReview";
import type { AppCtx18 } from "./appContext";

/**
 * "Review": the AI agent reviews the open paper as a peer reviewer would,
 * with everything LatexDo knows about the author's settings and project.
 */
export function useAppPaperReview(ctx: AppCtx18) {
  const latest = useRef(ctx);
  latest.current = ctx;

  /** What the review prompt is built from; read at click time. */
  const paperReviewContext = useCallback((focus?: string): PaperReviewContext => {
    const c = latest.current;
    const compileDiagnostics = c.compileResult?.diagnostics ?? [];
    const profile = c.aiConfig.profile;
    const earlier = c.reviewChats.filter((chat) => chat.kind === "paper").at(-1);
    return {
      projectName: c.projectName,
      rootFile: c.rootFile,
      engine: c.engine,
      activeFilePath: c.activeTextDocument?.relativePath ?? null,
      researchSpaceFolders: c.activeResearchSpace?.folders.map((folder) => ({
        name: folder.name,
        kind: folder.kind,
      })),
      access: c.aiConfig.access,
      proofreading: c.proofreadingSettings,
      spellCheckLanguages: c.spellCheckerSettings?.enabled
        ? c.spellCheckerSettings.languages
        : [],
      lastBuild: c.compileResult
        ? {
            ok: c.compileResult.ok,
            errors: compileDiagnostics
              .filter((diagnostic) => diagnostic.severity === "error")
              .map(
                (diagnostic) =>
                  `${diagnostic.file}:${diagnostic.line} ${diagnostic.message}`,
              ),
            warningCount: compileDiagnostics.filter(
              (diagnostic) => diagnostic.severity === "warning",
            ).length,
          }
        : null,
      previousReviews: c.rebuttalItems
        .filter((item) => item.reviewerComment.trim())
        .map((item) => ({
          reviewer: item.reviewer,
          comment: item.reviewerComment,
          response: item.authorComment,
        })),
      annotations: c.reviewChats
        .filter((chat) => chat.kind !== "paper")
        .map((chat) => ({
          filePath: chat.filePath,
          excerpt: chat.selection.text,
          comments: chat.comments.map((comment) => comment.text),
        })),
      earlierReview: earlier?.comments[0]
        ? {
            text: earlier.comments[0].text,
            at: earlier.comments[0].timestamp,
            replies: earlier.comments.slice(1).map((comment) => comment.text),
          }
        : null,
      hasResearcherProfile: Boolean(
        profile.includeInContext &&
        (profile.displayName || profile.affiliation || profile.papers.length),
      ),
      focus,
    };
  }, []);

  const reviewPaperWithAi = useCallback(
    async (focus?: string) => {
      const c = latest.current;
      if (c.requireLegalAcceptance()) return;
      if (!c.projectId || c.hideProjectEntries || !c.rootFile) {
        c.setStatusMessage("Open a LaTeX project to review its paper.");
        return;
      }
      const { access } = c.aiConfig;
      if (!access.projectFiles && !access.currentEditor) {
        c.setStatusMessage(
          'Turn on "Project files" or "Current editor" in AI settings so the AI can read the paper.',
        );
        c.openAiSettings();
        return;
      }
      if (!isAiConfigured(c.aiConfig, c.aiIsDesktop)) {
        c.setStatusMessage("Choose an AI provider to review the paper.");
        c.openAiSettings();
        return;
      }

      const sourceProjectId = c.projectId;
      const sourceRootFile = c.rootFile;
      const reviewContext = paperReviewContext(focus);
      const api = await c.openAiSidebarApi();
      if (latest.current.projectId !== sourceProjectId) return;
      const sent = api?.sendPrompt(
        buildPaperReviewPrompt(reviewContext),
        paperReviewDisplayText(reviewContext),
        (text) => {
          const current = latest.current;
          if (current.projectId !== sourceProjectId) return;
          current.setReviewChats((chats) => [
            ...chats,
            {
              id: createReviewId(),
              filePath: sourceRootFile,
              selection: {
                startLine: 1,
                startColumn: 1,
                endLine: 1,
                endColumn: 1,
                text: "Paper review",
              },
              kind: "paper",
              comments: [
                {
                  id: createReviewId(),
                  author: "LatexDo AI",
                  text,
                  timestamp: Date.now(),
                },
              ],
            },
          ]);
          // Stay in the AI chat the person is reading; the Reviews badge and
          // status message point at the new thread.
          current.setStatusMessage(
            "Paper review added to Reviews. You can reply there.",
          );
        },
      );
      if (!sent) {
        c.setStatusMessage(
          api
            ? "The AI is still answering. Stop it or wait, then review again."
            : "The AI chat could not open.",
        );
        return;
      }
      emitProductEvent({
        type: "feature:used",
        featureId: "command.tools.reviewPaper",
      });
      c.setStatusMessage("Reviewing the paper with AI…");
    },
    [paperReviewContext],
  );

  return { reviewPaperWithAi, paperReviewContext };
}
