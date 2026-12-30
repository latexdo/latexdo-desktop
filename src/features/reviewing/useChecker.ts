/* The Checker: one press, and everything about a paper is looked at. */
import { useCallback, useEffect, useRef, useState } from "react";
import type { AiConfig } from "../ai/aiConfig";
import { isAiReady } from "../ai/aiConfig";
import { isLocalRuntimeAvailable } from "../ai/aiClient";
import { resolveAiRuntime } from "../ai/product/aiRuntimeResolver";
import { setEnvironment } from "../environments/environment";
import { AgentStopped } from "../paperAgents/agentTools";
import { errorText, textLimit, useAgentTask } from "../paperAgents/useAgentTask";
import { codeUser, takeCode } from "../paperExperiment/inUse";
import { startWaiting, type Waiting } from "../waiting/waiting";
import { compareWithCode } from "./codeCheck";
import {
  changePaperCheck,
  findRelated,
  hasOwnTitle,
  titlesOf,
  type CheckStep,
  type PaperCheck,
} from "./paperCheck";
import { getReviewedPapers, type ReviewedPaper } from "./reviewedPapers";

export function useChecker(
  paper: ReviewedPaper,
  data: Uint8Array | null,
  config: AiConfig,
  onShow: () => void,
) {
  const task = useAgentTask(config);
  const [steps, setSteps] = useState<CheckStep[]>([]);
  const [problems, setProblems] = useState<string[]>([]);
  const waiting = useRef<Waiting | null>(null);
  /** The code is only given back by whoever took it. */
  const giveBack = useRef<(() => void) | null>(null);
  const search = useRef<AbortController | null>(null);

  const release = useCallback(() => {
    if (!giveBack.current) return;
    giveBack.current();
    giveBack.current = null;
    void window.latexdo.closeExperiment().catch(() => undefined);
  }, []);

  const stopTask = task.stop;
  const stop = useCallback(() => {
    search.current?.abort();
    waiting.current?.end("stopped");
    waiting.current = null;
    stopTask();
    release();
  }, [release, stopTask]);
  // A paper that is closed is not checked any longer.
  useEffect(() => stop, [stop]);

  const start = (link: string, whenDone: () => void) => {
    if (!data || task.running) return;
    const busyWith = link ? codeUser() : null;
    if (busyWith) {
      setProblems([
        busyWith === "experiment"
          ? "Close the experiment that is open first."
          : "The Checker still reads another paper.",
      ]);
      return;
    }
    if (link) giveBack.current = takeCode("checker");
    const { id } = paper;
    const keep = (part: PaperCheck) => {
      if (getReviewedPapers().some((other) => other.id === id))
        changePaperCheck(id, part);
    };
    keep({ codeLink: link });
    setSteps([]);
    setProblems([]);
    const step = (next: CheckStep) =>
      setSteps((all) =>
        all.some(({ name }) => name === next.name)
          ? all.map((other) => (other.name === next.name ? next : other))
          : [...all, next],
      );
    const { provider } = resolveAiRuntime(config);
    const watched = startWaiting({
      kind: "check",
      model: provider,
      onThisComputer: provider !== "cloud",
      about: paper.title,
      show: () => {
        setEnvironment("review");
        onShow();
      },
    });
    waiting.current = watched;
    const controller = new AbortController();
    search.current = controller;

    void task.start(async (run) => {
      const failed: string[] = [];
      const part = async (name: string, work: () => Promise<void>) => {
        try {
          await work();
        } catch (error) {
          if (run.isStopped() || error instanceof AgentStopped)
            throw new AgentStopped();
          setSteps((all) =>
            all.map((other) =>
              other.state === "asking" &&
              (name === "web") === (other.name === closeWork)
                ? { ...other, state: "failed" }
                : other,
            ),
          );
          failed.push(errorText(error));
          setProblems([...failed]);
        }
      };
      try {
        const { readPdfText } = await import("../paperAgents/pdfText");
        const [{ pages }, titles] = await Promise.all([
          readPdfText(data),
          titlesOf(paper, data),
        ]);
        const text = pages.join("\n\n");
        // What is printed on the page, before the name of a file.
        const title = hasOwnTitle(paper) ? paper.title : (titles[1] ?? paper.title);
        if (run.isStopped()) throw new AgentStopped();
        let compared = false;
        await Promise.all([
          part("web", async () => {
            step({ name: closeWork, state: "asking" });
            const related = await findRelated(title, text, {
              signal: controller.signal,
            });
            if (run.isStopped()) throw new AgentStopped();
            keep({ related });
            const missing = related.found.filter(({ cited }) => !cited).length;
            step({
              name: closeWork,
              state: "done",
              note: missing ? `${missing} not cited` : "Nothing missing",
            });
          }),
          part("code", async () => {
            if (!link) return;
            const opened = await window.latexdo.openGivenExperimentPaper(
              paper.fileName,
              data,
            );
            if (!opened) throw new Error("The PDF could not be read.");
            if (run.isStopped()) {
              // It was opened just after everything was closed.
              if (!codeUser()) void window.latexdo.closeExperiment();
              throw new AgentStopped();
            }
            const comparison = await compareWithCode(
              opened.text,
              link,
              {
                ...run,
                fetchCode: (address) =>
                  window.latexdo.fetchExperimentCode(opened.paperId, address),
                readFiles: (paths) =>
                  window.latexdo.readExperimentFiles(opened.paperId, paths),
              },
              textLimit(config),
              (name, state, note) => {
                if (run.isStopped()) return;
                step({ name, state, note });
                watched.note(name);
              },
            );
            if (run.isStopped()) throw new AgentStopped();
            keep({ comparison });
            compared = true;
          }),
        ]);
        release();
        // One silent database does not take away what was found.
        watched.end(failed.length && !compared ? "failed" : "ready");
        if (compared) whenDone();
      } catch (error) {
        if (!run.isStopped()) {
          release();
          watched.end("failed");
        }
        throw error;
      }
    });
  };

  return {
    running: task.running,
    ready: isAiReady(config, isLocalRuntimeAvailable()),
    away: config.provider === "cloud",
    steps,
    problems: task.error ? [task.error] : problems,
    start,
    stop,
  };
}

const closeWork = "Search close work";
