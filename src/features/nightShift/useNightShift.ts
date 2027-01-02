import { useCallback, useEffect, useRef, useState } from "react";
import { MoonStar } from "lucide-react";
import type { LinkedResult } from "../../../electron/linkedResults";
import type { AiConfig } from "../ai/aiConfig";
import { verifyCitation } from "../citations/citationVerification";
import { notify } from "../notifications/notifications";
import { readCitedSource } from "../paperAgents/citedSource";
import type { PaperAgentsHost } from "../paperAgents/panelParts";
import { searchIndexes } from "../paperAgents/searchIndexes";
import { errorText, textLimit, useAgentTask } from "../paperAgents/useAgentTask";
import {
  endNight,
  loadNight,
  openCards,
  saveNight,
  startNight,
  type Night,
  type NightCard,
  type NightTask,
} from "./night";
import { runNightShift } from "./runNightShift";

export interface NightShiftSetup {
  host: PaperAgentsHost | null;
  aiConfig: AiConfig;
  /** The paper's folder: project ids are new each time it is opened. */
  folder: string;
  rootFile: string;
  readFile(path: string): Promise<string | null>;
  replaceText(file: string, before: string, after: string): Promise<void>;
  resultsAccepted(): Promise<void>;
  compile(): Promise<void>;
}

export function useNightShift(setup: NightShiftSetup) {
  const latest = useRef(setup);
  latest.current = setup;
  const { folder, host } = setup;
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState<{ folder: string; night: Night | null }>(() => ({
    folder,
    night: folder ? loadNight(folder) : null,
  }));
  const current = useRef(shown);
  const night = shown.folder === folder ? shown.night : null;
  const working = night?.status === "working";

  const put = useCallback((owner: string, next: Night | null) => {
    // A night that was left behind must not write over the one on screen.
    if (current.current.folder !== owner) return;
    current.current = { folder: owner, night: next };
    setShown(current.current);
    if (!saveNight(owner, next) && next && next.status !== "working")
      notify(
        "The night shift's report could not be saved. Go through it before you quit.",
        {
          severity: "warning",
          source: "Night Shift",
        },
      );
  }, []);

  const { start: startTask, stop: stopTask, error } = useAgentTask(setup.aiConfig);

  /** Stops the work. What it found stays. */
  const stop = useCallback(() => {
    const { folder: owner, night: now } = current.current;
    stopTask();
    if (now?.status !== "working") return;
    put(owner, endNight(now, "stopped"));
    const { host: own, rootFile } = latest.current;
    if (own && now.tasks.results)
      void window.latexdo
        .cancelLinkedResultsRun(own.projectId, rootFile)
        .catch(() => undefined);
  }, [put, stopTask]);

  useEffect(() => {
    if (current.current.folder !== folder) {
      current.current = { folder, night: folder ? loadNight(folder) : null };
      setShown(current.current);
      setOpen(false);
    }
    // Another paper was opened: its files are no longer at hand.
    return () => {
      const { folder: owner, night: now } = current.current;
      stopTask();
      if (owner && now?.status === "working") {
        current.current = { folder: owner, night: endNight(now, "stopped") };
        saveNight(owner, current.current.night);
      }
    };
  }, [folder, stopTask]);

  // Also after a reload, when the window still counts as working.
  useEffect(() => {
    void window.latexdo?.setNightShift?.(working)?.catch(() => undefined);
  }, [working]);

  const start = useCallback(
    (tasks: NightTask[], results: string[]) => {
      const own = latest.current.host;
      const owner = latest.current.folder;
      if (!own || !owner || !tasks.length) return;
      put(owner, startNight(tasks));
      void startTask(async (run) => {
        try {
          await own.saveAll();
          const source = await own.readSource();
          const items =
            (await window.latexdo.library?.snapshot().catch(() => null))?.items ?? [];
          if (run.isStopped()) return;
          await runNightShift(tasks, results, {
            ...run,
            hasAi: !own.aiProblem,
            aiIsLocal: own.aiConfig.provider !== "cloud",
            source,
            bibliography: own.bibliography,
            sourceLimit: textLimit(own.aiConfig),
            thisYear: new Date().getFullYear(),
            wait: async (milliseconds) => {
              const until = Date.now() + milliseconds;
              while (Date.now() < until && !run.isStopped())
                await new Promise((resolve) =>
                  setTimeout(resolve, Math.min(1000, until - Date.now())),
                );
            },
            verify: (entry) => verifyCitation(entry),
            readSource: (entry) => readCitedSource(entry, items),
            search: searchIndexes,
            readFile: (path) => latest.current.readFile(path),
            runResults: (names) =>
              window.latexdo.runLinkedResults(
                own.projectId,
                latest.current.rootFile,
                names,
              ),
            update: (change) => {
              const now = current.current;
              if (now.folder === owner && now.night) put(owner, change(now.night));
            },
          });
        } finally {
          const now = current.current;
          if (!run.isStopped() && now.folder === owner && now.night) {
            const ended = endNight(now.night, "done");
            put(owner, ended);
            const count = openCards(ended).length;
            notify(
              count
                ? `The night shift is done: ${count} ${count === 1 ? "thing" : "things"} for you.`
                : "The night shift is done.",
              {
                severity: "info",
                source: "Night Shift",
                popup: true,
                icon: MoonStar,
                action: { label: "Open", run: () => setOpen(true) },
              },
            );
          }
        }
      });
    },
    [put, startTask],
  );

  const mark = useCallback(
    (id: string, decision: NightCard["decision"]) => {
      const { folder: owner, night: now } = current.current;
      if (!now) return;
      put(owner, {
        ...now,
        cards: now.cards.map((card) => (card.id === id ? { ...card, decision } : card)),
      });
    },
    [put],
  );

  /** Carries out what a card proposes. Throws, and changes nothing, if it cannot. */
  const accept = useCallback(
    async (card: NightCard, names: string[] = []) => {
      const { host: own, rootFile, replaceText, resultsAccepted } = latest.current;
      if (!own) return;
      if (card.kind === "edit") await replaceText(card.file, card.before, card.after);
      if (card.kind === "reference" && !(await own.addReference(card.paper)))
        throw new Error("The reference could not be added to your bibliography.");
      if (card.kind === "results") {
        await window.latexdo
          .acceptLinkedResults(own.projectId, rootFile, card.runId, [
            ...names,
            ...card.same,
          ])
          .catch((reason: unknown) => {
            throw new Error(errorText(reason));
          });
        await resultsAccepted();
      }
      mark(card.id, "accepted");
    },
    [mark],
  );
  const decline = useCallback((card: NightCard) => mark(card.id, "declined"), [mark]);
  const undo = useCallback(
    async (card: NightCard) => {
      if (card.kind === "edit" && card.decision === "accepted")
        await latest.current.replaceText(card.file, card.after, card.before);
      mark(card.id, undefined);
    },
    [mark],
  );
  const clear = useCallback(() => put(current.current.folder, null), [put]);

  /** The results that can be computed again. */
  const runnable = useCallback(async (): Promise<LinkedResult[]> => {
    const own = latest.current.host;
    if (!own) return [];
    const report = await window.latexdo.getLinkedResults(
      own.projectId,
      latest.current.rootFile,
    );
    return report.results.filter(({ command, inputs }) => command && inputs.length);
  }, []);

  return {
    available: Boolean(host),
    open,
    setOpen,
    night,
    error,
    start,
    stop,
    accept,
    decline,
    undo,
    clear,
    runnable,
    compile: () => latest.current.compile(),
  };
}

export type NightShift = ReturnType<typeof useNightShift>;
