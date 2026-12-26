import { useCallback, useEffect, useRef, useState } from "react";
import { loadPaperSource } from "../checks/paperSource";
import { isAiConfigured } from "../components/AiSidebar";
import { displayNameWithTitle } from "../features/ai/researcherProfile";
import type { PaperAgentsHost } from "../features/paperAgents/panelParts";
import {
  reviewAnswer,
  type RebuttalFeedback,
} from "../features/paperAgents/rebuttalFeedback";
import type { RebuttalFeedbackTools } from "../features/paperAgents/RebuttalFeedbackView";
import { textLimit, useAgentTask } from "../features/paperAgents/useAgentTask";
import { openPdfDiff } from "../features/pdfDiff/pdfDiffStore";
import { isTextDocument } from "./appShared";
import type { AppCtx21 } from "./appContext";

/** What the "Prepare your paper" panel and the rebuttal feedback work with. */
export function useAppPaperAgents(ctx: AppCtx21) {
  const latest = useRef(ctx);
  latest.current = ctx;
  const { aiConfig, projectId } = ctx;

  const aiProblem = !isAiConfigured(aiConfig, ctx.aiIsDesktop)
    ? "This needs the AI assistant."
    : !aiConfig.access.projectFiles || !aiConfig.access.bibliography
      ? 'This needs access to "Project files" and "Bibliography and citations".'
      : null;

  const readSource = useCallback(async () => {
    const c = latest.current;
    const source = await loadPaperSource(c.rootFile, c.readPaperFile);
    if (!source.text.trim()) throw new Error("The paper's main .tex file is empty.");
    return source;
  }, []);

  const buildPaper = useCallback(async () => {
    const c = latest.current;
    const active = c.documentsRef.current.find(
      (document) => document.path === c.activePathRef.current,
    );
    // Compiling then builds that figure, not the paper.
    if (active?.name.endsWith(".asy"))
      throw new Error("Open the paper's .tex file first.");
    const result = await c.compile();
    if (!result?.ok || !result.pdfPath)
      throw new Error("The paper does not compile. Fix the errors in Problems first.");
    return {
      data: new Uint8Array(await window.latexdo.readPdf(c.projectId!, result.pdfPath)),
      path: result.pdfPath,
    };
  }, []);
  const buildPdf = useCallback(async () => (await buildPaper()).data, [buildPaper]);

  const saveAll = useCallback(async () => {
    const c = latest.current;
    const unsaved = () =>
      latest.current.documentsRef.current.filter(
        (document) =>
          isTextDocument(document) && document.content !== document.savedContent,
      );
    for (const document of unsaved()) await c.saveDocument(document);
  }, []);

  const host: PaperAgentsHost | null =
    projectId && !ctx.hideProjectEntries
      ? {
          projectId,
          aiConfig,
          aiProblem,
          bibliography: ctx.citationAnalysis.entries,
          knownNames: [
            displayNameWithTitle({ ...aiConfig.profile, title: "" }),
            aiConfig.profile.affiliation.trim(),
          ]
            .filter(Boolean)
            .join(", "),
          readSource,
          buildPdf,
          buildPaper,
          saveAll,
          openPlace: (file, line) =>
            void ctx.openDiagnostic({
              file,
              line,
              column: 1,
              severity: "warning",
              message: "",
            }),
          addReference: ctx.addReference,
          openAiSettings: ctx.openAiSettings,
          runExperiment: () => ctx.setExperimentOpen(true),
          comparePdf: (hash, label) =>
            openPdfDiff({
              kind: "picker",
              original: { kind: "revision", ref: { kind: "commit", hash }, label },
              modified: { kind: "current" },
            }),
        }
      : null;

  // --- Feedback on the answers to reviewers ---------------------------------
  const { start, stop, error } = useAgentTask(aiConfig);
  const [feedback, setFeedback] = useState<Record<string, RebuttalFeedback>>({});
  const [checking, setChecking] = useState<string | null>(null);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    // Another project has other reviewers.
    stop();
    setFeedback({});
    setChecking(null);
    setProblem("");
  }, [projectId, stop]);

  const check = useCallback(
    (ids: string[] | null) => {
      const items = latest.current.rebuttalItems.filter(
        (item) =>
          (!ids || ids.includes(item.id)) &&
          item.reviewerComment.trim() &&
          item.authorComment.trim(),
      );
      if (!items.length) {
        setProblem("Fill in the reviewer's comment and your response first.");
        return;
      }
      setProblem("");
      void start(async (run) => {
        try {
          const source = await readSource().catch(() => null);
          for (const item of items) {
            if (run.isStopped()) return;
            setChecking(item.id);
            const result = await reviewAnswer(
              item,
              source,
              run,
              textLimit(latest.current.aiConfig),
            );
            if (run.isStopped()) return;
            setFeedback((current) => ({ ...current, [item.id]: result }));
          }
        } finally {
          if (!run.isStopped()) setChecking(null);
        }
      });
    },
    [readSource, start],
  );

  const rebuttalFeedback: RebuttalFeedbackTools = {
    feedback,
    checking,
    error: problem || error,
    onCheck: (id) => (aiProblem ? ctx.openAiSettings() : check([id])),
    onCheckAll: () => (aiProblem ? ctx.openAiSettings() : check(null)),
    onStop: () => {
      stop();
      setChecking(null);
    },
  };

  return { paperAgentsHost: host, rebuttalFeedback };
}
