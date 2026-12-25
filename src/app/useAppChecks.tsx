import { useCallback, useEffect, useRef, useState } from "react";
import {
  builtInChecks,
  findLeftovers,
  findMissingParts,
  fixPrompt,
  runCustomCheck,
  writingCheck,
} from "../features/checks/checkList";
import { toFinding } from "../features/checks/checkProblems";
import { buildProofreadingRequest } from "../features/proofreading/proofreading";
import {
  changeChecks,
  paperMark,
  readChecks,
  useProjectChecks,
  type CheckFinding,
  type CheckOutcome,
} from "../features/checks/checksStore";
import type { ChecksTools } from "../features/checks/ChecksPanel";
import { AgentStopped, type AgentRun } from "../features/paperAgents/agentTools";
import { errorText, textLimit } from "../features/paperAgents/useAgentTask";
import { abortGeneration } from "../features/ai/aiClient";
import {
  askAssistant,
  newExperimentRequestId,
} from "../features/paperExperiment/askAssistant";
import type { AppSettings } from "../features/settings/settings";
import type { CompileResult } from "../types";
import type { AppCtx23 } from "./appContext";

/** Which setting switches each group of paper checks on. */
const switches: Record<string, keyof AppSettings> = {
  structure: "structureAssistantEnabled",
  citations: "citationAssistantEnabled",
  venue: "conferenceCheckerEnabled",
  submission: "pdfComplianceEnabled",
  acronyms: "acronymManagerEnabled",
  notation: "notationManagerEnabled",
  reproducibility: "reproducibilityEnabled",
};
/** Long enough to read which check is running; most take a few milliseconds. */
const shortestRunMs = 450;
const pause = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

/** The Checks panel: runs the chosen checks one after the other. */
export function useAppChecks(ctx: AppCtx23) {
  const latest = useRef(ctx);
  latest.current = ctx;
  const projectId = ctx.paperAgentsHost?.projectId ?? "";
  const checks = useProjectChecks(projectId);
  const [running, setRunning] = useState<{
    id: string;
    done: number;
    total: number;
  } | null>(null);
  const [paper, setPaper] = useState("");
  const job = useRef<{ stopped: boolean; requestId: string } | null>(null);

  const stop = useCallback(() => {
    const current = job.current;
    if (!current) return;
    current.stopped = true;
    job.current = null;
    if (current.requestId)
      void abortGeneration(current.requestId).catch(() => undefined);
    setRunning(null);
  }, []);
  // Another project, another paper: nothing may be written into the wrong list.
  useEffect(() => stop, [projectId, stop]);

  // Notice when the paper has changed since a check looked at it.
  const visible = ctx.sidebarVisible && ctx.activeSidebar === "checks";
  const { documents } = ctx;
  useEffect(() => {
    if (!visible || !projectId) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void latest.current.paperAgentsHost
        ?.readSource()
        .then((source) => {
          if (!cancelled) setPaper(paperMark(source.text));
        })
        .catch(() => undefined);
    }, 700);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [documents, projectId, visible]);

  const run = useCallback(async (ids: string[]) => {
    const host = latest.current.paperAgentsHost;
    if (!host || job.current || !ids.length) return;
    const project = host.projectId;
    const task = { stopped: false, requestId: "" };
    job.current = task;
    const agent: AgentRun = {
      ask: (messages) => {
        task.requestId = newExperimentRequestId();
        return askAssistant(latest.current.aiConfig, messages, task.requestId);
      },
      isStopped: () => task.stopped,
    };

    // Two checks look at the build; the paper is built once for both.
    let built: CompileResult | null = null;
    const build = async () => {
      built ??= (await latest.current.compile()) ?? null;
      if (!built) throw new Error("The paper could not be compiled.");
      return built;
    };

    const findingsOf = async (id: string): Promise<CheckFinding[]> => {
      const c = latest.current;
      if (id === "compile") {
        const result = await build();
        const errors = result.diagnostics.filter(
          (item) => item.severity === "error" && !item.isCascade,
        );
        if (result.ok) return [];
        if (errors.length) return errors.map(toFinding);
        return result.diagnostics.length
          ? result.diagnostics.slice(0, 5).map(toFinding)
          : [{ message: "The paper does not compile. See Output for the reason." }];
      }
      if (id === "warnings") {
        const result = await build();
        if (!result.ok)
          throw new Error("The paper has to compile first: LaTeX stopped too early.");
        return result.diagnostics
          .filter((item) => item.severity === "warning")
          .map(toFinding);
      }
      if (id === "writing") {
        const open = c.activeTextDocument;
        if (!open || !/\.tex$/i.test(open.name))
          throw new Error("Open a .tex file of your paper to check its writing.");
        const request = buildProofreadingRequest(open.content, 0);
        const result = await window.latexdo.proofreadDocument(
          open.relativePath,
          request.content,
          request.options,
        );
        if (result.error) throw new Error(result.error);
        return result.diagnostics.map(toFinding);
      }
      if (id === "leftovers") return findLeftovers(await host.readSource());
      const own = readChecks(project).custom.find((check) => check.id === id);
      if (own) {
        if (c.paperAgentsHost?.aiProblem) throw new Error(c.paperAgentsHost.aiProblem);
        return await runCustomCheck(
          own,
          await host.readSource(),
          agent,
          textLimit(c.aiConfig),
        );
      }
      const check = builtInChecks.find((item) => item.id === id);
      if (!check?.categories) throw new Error("This check no longer exists.");
      const only = Object.fromEntries(
        Object.entries(switches).map(([name, setting]) => [setting, name === id]),
      );
      let problem: unknown = null;
      const found = await c.checkPaper(
        { ...c.settings, ...only },
        c.activeTextDocument,
        (_, error) => {
          problem = error;
        },
      );
      if (!found) throw new Error("No LaTeX file could be read.");
      if (problem) throw problem;
      return [
        ...(id === "structure" ? findMissingParts(await host.readSource()) : []),
        ...found.map(toFinding),
      ];
    };

    try {
      for (const [index, id] of ids.entries()) {
        setRunning({ id, done: index, total: ids.length });
        const begun = Date.now();
        let outcome: Omit<CheckOutcome, "at" | "paper">;
        let mark = "";
        try {
          mark = paperMark((await host.readSource()).text);
          const findings = await findingsOf(id);
          outcome = { state: findings.length ? "problems" : "passed", findings };
        } catch (error) {
          if (error instanceof AgentStopped) return;
          outcome = { state: "broken", findings: [], reason: errorText(error) };
        }
        await pause(Math.max(0, shortestRunMs - (Date.now() - begun)));
        if (task.stopped) return;
        setPaper(mark);
        changeChecks(project, (current) =>
          // An own check can be removed while it runs.
          id === writingCheck.id ||
          builtInChecks.some((item) => item.id === id) ||
          current.custom.some((item) => item.id === id)
            ? {
                ...current,
                outcomes: {
                  ...current.outcomes,
                  [id]: { ...outcome, at: Date.now(), paper: mark },
                },
              }
            : current,
        );
      }
    } finally {
      if (job.current === task) {
        job.current = null;
        setRunning(null);
      }
    }
  }, []);

  const fix = useCallback(
    async (items: { title: string; findings: CheckFinding[] }[]) => {
      const c = latest.current;
      if (!items.length) return;
      if (c.paperAgentsHost?.aiProblem) {
        c.setStatusMessage(c.paperAgentsHost.aiProblem);
        c.openAiSettings();
        return;
      }
      const api = await c.openAiSidebarApi();
      const count = items.reduce((sum, item) => sum + item.findings.length, 0);
      const sent = api?.sendPrompt(
        fixPrompt(items),
        `Fix ${count} ${count === 1 ? "problem" : "problems"} from the checks: ${items.map((item) => item.title).join(", ")}`,
      );
      if (!sent)
        c.setStatusMessage(
          api
            ? "The AI is still answering. Stop it or wait, then try again."
            : "The AI chat could not open.",
        );
    },
    [],
  );

  const tools: ChecksTools | null = ctx.paperAgentsHost
    ? {
        host: ctx.paperAgentsHost,
        checks,
        paper,
        live: ctx.diagnostics,
        writing: ctx.proofreadingSettings?.enabled === true,
        running,
        run,
        stop,
        fix,
      }
    : null;
  return { checksTools: tools };
}
