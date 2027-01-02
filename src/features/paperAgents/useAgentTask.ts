import { useCallback, useEffect, useRef, useState } from "react";
import { abortGeneration } from "../ai/aiClient";
import type { AiConfig } from "../ai/aiConfig";
import { askAssistant, newExperimentRequestId } from "../paperExperiment/askAssistant";
import { AgentStopped, type AgentRun } from "./agentTools";

export function errorText(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  // Electron puts its own words before an error from the main process.
  return message.replace(/^Error invoking remote method '[^']*': (?:\w*Error: )?/, "");
}

/** How much text fits in one question: local models read far less. */
export const textLimit = (config: AiConfig) =>
  config.provider === "cloud" ? 60_000 : 9_000;

/** One task at a time, with what it is doing, its error and a way to stop it. */
export function useAgentTask(aiConfig: AiConfig) {
  const [running, setRunning] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const current = useRef<{ stopped: boolean; requestId: string } | null>(null);
  const config = useRef(aiConfig);
  config.current = aiConfig;

  const stop = useCallback(() => {
    const task = current.current;
    if (!task) return;
    task.stopped = true;
    current.current = null;
    if (task.requestId) void abortGeneration(task.requestId).catch(() => undefined);
    setRunning(false);
    setNote("");
  }, []);
  useEffect(() => stop, [stop]);

  const start = useCallback(
    async (work: (run: AgentRun, note: (text: string) => void) => Promise<void>) => {
      if (current.current) return;
      const task = { stopped: false, requestId: "" };
      current.current = task;
      setRunning(true);
      setNote("");
      setError("");
      try {
        await work(
          {
            ask: (messages, options) => {
              task.requestId = newExperimentRequestId();
              return askAssistant(config.current, messages, task.requestId, options);
            },
            isStopped: () => task.stopped,
          },
          (text) => {
            if (!task.stopped) setNote(text);
          },
        );
      } catch (reason) {
        if (!task.stopped && !(reason instanceof AgentStopped))
          setError(errorText(reason));
      } finally {
        if (current.current === task) {
          current.current = null;
          setRunning(false);
          setNote("");
        }
      }
    },
    [],
  );

  return { running, note, error, setError, start, stop };
}

export type AgentTask = ReturnType<typeof useAgentTask>;
