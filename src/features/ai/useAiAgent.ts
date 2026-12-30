import { useCallback, useEffect, useRef, useState, type SetStateAction } from "react";
import type { AiConfig } from "./aiConfig";
import {
  availableAgentToolSchemas,
  type AgentContext,
  type EditProposal,
} from "./aiTools";
import type {
  ChatMessage,
  GenerateRequest,
  GenerationStep,
  ToolSchema,
} from "./aiTypes";
import {
  buildResearchSystemPrompt,
  buildSystemPrompt,
  buildTurnContext,
} from "./aiSystemPrompt";
import {
  beginThinking,
  endSteps,
  keptSteps,
  stepOf,
  thinkMore,
  type AgentStep,
} from "./agentSteps";
import { followCitations, readPaper } from "./researchPapers";
import { buildResearchContext } from "./researcherProfile";
import { fitToolResults } from "./aiCloud";
import { placesOff } from "./researchPlaces";
import { searchResearch } from "./researchSearch";
import { librarySummaryFor } from "../library/libraryTools";
import { getCustomDictionaryWords } from "../proofreading/customDictionary";
import { generateStep, abortGeneration } from "./aiClient";
import {
  asksForChange,
  isSmallTalk,
  runAgent,
  parseJsonToolCall,
  type AgentEvent,
  noAnswer,
} from "./aiAgent";
import { resolveAiRuntime } from "./product/aiRuntimeResolver";
import {
  attachMentionedFiles,
  expandSlashCommand,
  extractFileMentions,
} from "./aiMentions";

export interface UiMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  /** Interleaved tool activity for display. */
  activity: { name: string; ok: boolean; summary: string }[];
  /** What it thought, searched and read, in order. */
  steps?: AgentStep[];
  pending?: boolean;
}

/**
 * What someone wrote, with the questions they were answering: "yes" needs its
 * question. Nothing else the assistant said counts as asked for.
 */
export const conversationOf = (messages: readonly UiMessage[]): string =>
  messages
    .slice(-14)
    .map(({ role, text }, at, recent) =>
      role === "user"
        ? text
        : recent[at + 1]?.role === "user"
          ? (text.match(/[^.!?؟？。\n]+[?？؟]/g) ?? []).join(" ").trim()
          : "",
    )
    .filter(Boolean)
    .join("\n");

interface PersistedAiAgentState {
  version: 1;
  messages: UiMessage[];
  history: ChatMessage[];
  updatedAt: number;
}

const maxPersistedUiMessages = 80;
const maxPersistedHistoryMessages = 80;
const maxPersistedContentLength = 12_000;

const accessDenied = (setting: string) =>
  Promise.reject(new Error(`${setting} access is disabled in AI settings.`));
/** Stop means stop, also for an edit that was already being prepared. */
const stopped = () => Promise.reject(new Error("Stopped by the user."));
const noProjectOpen = <T>() =>
  Promise.reject<T>(new Error("No LatexDo project is open."));

function newId(): string {
  return `m_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function trimText(value: string): string {
  return value.length > maxPersistedContentLength
    ? `${value.slice(0, maxPersistedContentLength)}\n\n[trimmed]`
    : value;
}

function normalizeUiMessage(raw: unknown): UiMessage | null {
  const value = raw as Partial<UiMessage>;
  if (
    typeof value.id !== "string" ||
    (value.role !== "user" && value.role !== "assistant") ||
    typeof value.text !== "string"
  ) {
    return null;
  }
  const activity = Array.isArray(value.activity)
    ? value.activity
        .map((item) => {
          const activityItem = item as Partial<UiMessage["activity"][number]>;
          if (
            typeof activityItem.name !== "string" ||
            typeof activityItem.ok !== "boolean" ||
            typeof activityItem.summary !== "string"
          ) {
            return null;
          }
          return {
            name: activityItem.name.slice(0, 120),
            ok: activityItem.ok,
            summary: trimText(activityItem.summary).slice(0, 400),
          };
        })
        .filter((item): item is UiMessage["activity"][number] => item !== null)
    : [];
  const steps = keptSteps(value.steps);
  return {
    id: value.id,
    role: value.role,
    text: trimText(value.text),
    activity,
    ...(steps.length ? { steps } : {}),
    pending: false,
  };
}

function normalizeChatMessage(raw: unknown): ChatMessage | null {
  const value = raw as Partial<ChatMessage>;
  if (
    (value.role !== "system" &&
      value.role !== "user" &&
      value.role !== "assistant" &&
      value.role !== "tool") ||
    typeof value.content !== "string"
  ) {
    return null;
  }
  return {
    role: value.role,
    content: trimText(value.content),
    toolCalls: Array.isArray(value.toolCalls) ? value.toolCalls : undefined,
    toolCallId: typeof value.toolCallId === "string" ? value.toolCallId : undefined,
    name: typeof value.name === "string" ? value.name : undefined,
  };
}

/**
 * Keeps the system prompt and the most recent messages. The kept part starts
 * on a user message so no tool result is separated from its call.
 */
export function trimHistory(history: ChatMessage[], max: number): ChatMessage[] {
  const system = history[0]?.role === "system" ? history[0] : null;
  const rest = system ? history.slice(1) : history;
  let tail = rest.slice(-Math.max(1, max - (system ? 1 : 0)));
  const firstUser = tail.findIndex((message) => message.role === "user");
  tail = firstUser === -1 ? [] : tail.slice(firstUser);
  return system ? [system, ...tail] : tail;
}

function loadPersistedState(storageKey?: string): PersistedAiAgentState | null {
  if (!storageKey) return null;
  try {
    const raw = JSON.parse(
      window.localStorage.getItem(storageKey) ?? "null",
    ) as Partial<PersistedAiAgentState> | null;
    if (!raw || raw.version !== 1) return null;
    const messages = Array.isArray(raw.messages)
      ? raw.messages
          .map(normalizeUiMessage)
          .filter((message): message is UiMessage => message !== null)
          .slice(-maxPersistedUiMessages)
      : [];
    const history = Array.isArray(raw.history)
      ? trimHistory(
          raw.history
            .map(normalizeChatMessage)
            .filter((message): message is ChatMessage => message !== null),
          maxPersistedHistoryMessages,
        )
      : [];
    return {
      version: 1,
      messages,
      history,
      updatedAt: typeof raw.updatedAt === "number" ? raw.updatedAt : 0,
    };
  } catch {
    return null;
  }
}

function savePersistedState(
  storageKey: string | undefined,
  messages: UiMessage[],
  history: ChatMessage[],
): void {
  if (!storageKey) return;
  const payload: PersistedAiAgentState = {
    version: 1,
    messages: messages
      .map(normalizeUiMessage)
      .filter((message): message is UiMessage => message !== null)
      .slice(-maxPersistedUiMessages),
    history: trimHistory(
      history
        .map(normalizeChatMessage)
        .filter((message): message is ChatMessage => message !== null)
        // A whole paper stands in it: each question brings its own.
        .filter(({ role, content }) => role !== "system" || content.length < 20_000),
      maxPersistedHistoryMessages,
    ),
    updatedAt: Date.now(),
  };
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(payload));
  } catch {
    // Ignore quota/private-mode failures; chat still works for this session.
  }
}

function clearPersistedState(storageKey?: string): void {
  if (!storageKey) return;
  try {
    window.localStorage.removeItem(storageKey);
  } catch {
    // Ignore localStorage failures.
  }
}

export function supportsNativeTools(config: AiConfig): boolean {
  const runtime = resolveAiRuntime(config);
  if (runtime.provider === "cloud") return true;
  if (runtime.provider === "ollama") return true;
  // The local runtime calls tools in the model's own format, with arguments
  // constrained by a grammar.
  return runtime.provider === "local";
}

/** Characters of history a local model gets; older tool results go first. */
const localHistoryBudgetChars = 60_000;

function buildRequest(
  config: AiConfig,
  requestId: string,
  messages: ChatMessage[],
  tools: ToolSchema[],
): GenerateRequest {
  const runtime = resolveAiRuntime(config);
  const local = runtime.provider === "local" || runtime.provider === "ollama";
  return {
    requestId,
    provider: runtime.provider,
    // Claude clears old tool results server-side; local models get a budget.
    messages: local ? fitToolResults(messages, localHistoryBudgetChars) : messages,
    tools,
    options: {
      modelId: runtime.provider === "local" ? runtime.modelId : config.modelId,
      fileName: runtime.provider === "local" ? runtime.fileName : undefined,
      // Agent turns read, edit and debug LaTeX: worth the deeper reasoning.
      effort: "high",
      maxTokens: local ? 4096 : 32_000,
      ollamaBaseUrl:
        runtime.provider === "ollama" ? runtime.baseUrl : config.ollamaBaseUrl,
      ollamaModel: runtime.provider === "ollama" ? runtime.model : config.ollamaModel,
      cloudVendor: config.cloud.vendor,
      cloudBaseUrl:
        runtime.provider === "cloud" ? runtime.baseUrl : config.cloud.baseUrl,
      cloudModel: runtime.provider === "cloud" ? runtime.model : config.cloud.model,
      cloudCredentialId:
        runtime.provider === "cloud" ? runtime.credentialId : config.cloud.credentialId,
    },
  };
}

const deepSteps = 45;
const researchToolNames = new Set([
  "search_research",
  "read_paper",
  "follow_citations",
]);

interface SendOptions {
  /** Leaves the paper and the library out of this turn. */
  only?: "needs";
  /**
   * Someone reads and asks: these words alone tell the model what to do. It
   * gets no tools and hears nothing of the project that is open.
   */
  reading?: string;
  displayText?: string;
  /** Many searches and papers: it may take more steps, each paper a bit shorter. */
  deep?: boolean;
  /** What they asked, when the text also tells how to research it. */
  question?: string;
  onComplete?: (text: string) => void;
}

export function useAiAgent(config: AiConfig, ctx: AgentContext, storageKey?: string) {
  const persistedStateRef = useRef<PersistedAiAgentState | null>(null);
  if (persistedStateRef.current === null) {
    persistedStateRef.current = loadPersistedState(storageKey) ?? {
      version: 1,
      messages: [],
      history: [],
      updatedAt: 0,
    };
  }
  const [messages, setMessagesState] = useState<UiMessage[]>(
    () => persistedStateRef.current?.messages ?? [],
  );
  const messagesRef = useRef<UiMessage[]>(messages);
  const [isRunning, setIsRunning] = useState(false);
  const [status, setStatus] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const activeRequestId = useRef<string>("");
  /** Changes with every turn and every new chat, so a late one can tell. */
  const turnRef = useRef(0);
  // The full model-facing transcript, kept in parallel to the UI messages.
  const historyRef = useRef<ChatMessage[]>(persistedStateRef.current?.history ?? []);
  // The project listing an earlier turn sent; unchanged listings aren't resent.
  const lastSentFilesRef = useRef<string[] | null>(null);

  const setMessages = useCallback((next: SetStateAction<UiMessage[]>) => {
    setMessagesState((current) => {
      const resolved = typeof next === "function" ? next(current) : next;
      messagesRef.current = resolved;
      return resolved;
    });
  }, []);

  useEffect(() => {
    messagesRef.current = messages;
    if (!storageKey) return;
    const timer = window.setTimeout(() => {
      savePersistedState(storageKey, messages, historyRef.current);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [messages, storageKey]);

  // Step-by-step approval: in "ask" mode the agent pauses on each mutating
  // action until the user approves or declines.
  const [pendingApproval, setPendingApproval] = useState<EditProposal | null>(null);
  const approvalResolverRef = useRef<((ok: boolean) => void) | null>(null);

  const resolveApproval = useCallback((ok: boolean) => {
    const resolve = approvalResolverRef.current;
    approvalResolverRef.current = null;
    setPendingApproval(null);
    resolve?.(ok);
  }, []);

  const requestApprovalInteractive = useCallback(
    (proposal: EditProposal): Promise<boolean> =>
      new Promise<boolean>((resolve) => {
        approvalResolverRef.current = resolve;
        setPendingApproval(proposal);
        setStatus("Waiting for your approval…");
      }),
    [],
  );

  const clearPendingApproval = useCallback((approved: boolean) => {
    const resolve = approvalResolverRef.current;
    approvalResolverRef.current = null;
    setPendingApproval(null);
    resolve?.(approved);
  }, []);

  const abort = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    if (activeRequestId.current) void abortGeneration(activeRequestId.current);
    clearPendingApproval(false);
    // A turn stopped just before the next one begins no longer reports its end.
    setMessages((current) =>
      current.map((message) =>
        message.pending
          ? {
              ...message,
              pending: false,
              steps: endSteps(message.steps ?? [], Date.now()),
            }
          : message,
      ),
    );
    setIsRunning(false);
    setStatus("Stopped.");
  }, [clearPendingApproval, setMessages]);

  const send = useCallback(
    async (userText: string, options?: SendOptions) => {
      const text = userText.trim();
      if (!text || isRunning || abortRef.current) return;
      const controller = new AbortController();
      abortRef.current = controller;
      const turn = ++turnRef.current;
      const isCurrent = () => turnRef.current === turn;
      const runTurn = async () => {
        const displayText = options?.displayText?.trim() || text;

        const { reading } = options ?? {};
        const maxSteps = options?.deep
          ? Math.max(config.maxAgentSteps, deepSteps)
          : config.maxAgentSteps;
        const access = config.access;
        // Talking about what someone wants to see needs nothing of their paper.
        const onlyNeeds = options?.only === "needs" || Boolean(reading);
        const hasProject = !onlyNeeds && (ctx.hasProject?.() ?? true);
        // Give the model the project layout up front so it can answer questions
        // about any file in the project without being told which one.
        let projectFiles: string[] = [];
        if (hasProject && access.projectFiles) {
          try {
            projectFiles = await ctx.listFiles();
          } catch {
            projectFiles = [];
          }
        }
        const sel =
          access.currentEditor && !onlyNeeds
            ? ctx.selection()
            : { text: "", hasSelection: false };
        // Small local models are unreliable at tool calling, so inline the open
        // document into the system prompt (replaced each turn, so only one copy
        // ever lives in the transcript). Tool-capable providers read on demand.
        const nativeTools = supportsNativeTools(config);
        const runtimeProvider = resolveAiRuntime(config).provider;
        const runtimeIsLocal =
          runtimeProvider === "local" || runtimeProvider === "ollama";
        const activePath =
          access.currentEditor && !onlyNeeds ? ctx.activeFilePath() : null;
        const activeDocument =
          !nativeTools && activePath
            ? { path: activePath, text: ctx.documentText() }
            : null;
        const toolCapabilities = {
          hasKnowledgeGraph:
            access.currentEditor && ctx.workspaceTab?.()?.kind === "knowledge-graph",
          hasLibrary: !onlyNeeds && Boolean(ctx.library),
          hasNeeds: !reading && Boolean(ctx.needs),
          hasOnlineResearch: !onlyNeeds,
          hasProject,
          hasActiveDocument: Boolean(activePath),
          hasSelection: sel.hasSelection,
          access,
        };
        // With many tools a small model picks a wrong one for a plain question.
        const onlyResearch =
          runtimeIsLocal &&
          options?.question !== undefined &&
          !asksForChange(options.question);
        const availableTools =
          reading || (runtimeIsLocal && isSmallTalk(text))
            ? []
            : availableAgentToolSchemas(toolCapabilities).filter(
                ({ name }) => !onlyResearch || researchToolNames.has(name),
              );
        const forResearch = ctx.purpose === "research" && !onlyNeeds;
        // The name is part of the profile: with either switch off it stays here.
        const userName =
          access.researcherProfile && config.profile.includeInContext
            ? config.userName || config.profile.displayName
            : "";
        const researchContext = access.researcherProfile
          ? buildResearchContext(config.profile)
          : null;
        const system =
          reading ??
          (forResearch
            ? buildResearchSystemPrompt({
                userName,
                access,
                researchContext,
                tools: availableAgentToolSchemas(toolCapabilities)
                  .map(({ name }) => name)
                  .filter((name) => !onlyResearch || researchToolNames.has(name)),
              })
            : null) ??
          buildSystemPrompt({
            perTurnContext: true,
            userName,
            projectName: ctx.projectName(),
            hasProject,
            activeFilePath: activePath,
            hasSelection: sel.hasSelection,
            providerSupportsNativeTools: nativeTools,
            availableTools,
            access,
            researchContext,
            projectFiles: access.projectFiles ? projectFiles : null,
            activeDocument,
            workspaceTab: access.currentEditor ? ctx.workspaceTab?.() : null,
            customWords: getCustomDictionaryWords(),
          });

        // `\command` expands to its full instruction; `@file` mentions get the
        // referenced files' contents attached to the model-facing message. The
        // UI keeps showing exactly what the user typed.
        const mentions = extractFileMentions(text, projectFiles);
        const modelText = reading
          ? text
          : await attachMentionedFiles(
              expandSlashCommand(text),
              mentions,
              ctx.readFile,
            );

        if (!isCurrent()) return;
        if (!access.chatHistory) {
          historyRef.current = [];
        }

        // The system prompt stays the same for the whole conversation so the
        // provider's cache and Claude's reasoning stay valid; what changes per
        // turn travels in the user's message.
        if (historyRef.current[0]?.role !== "system") {
          historyRef.current.unshift({ role: "system", content: system });
        } else if (historyRef.current[0].content !== system) {
          historyRef.current[0] = { role: "system", content: system };
        }
        const turnContext =
          reading || forResearch
            ? ""
            : buildTurnContext(
                {
                  hasProject,
                  activeFilePath: activePath,
                  hasSelection: sel.hasSelection,
                  projectFiles: access.projectFiles ? projectFiles : null,
                  activeDocument,
                },
                lastSentFilesRef.current,
              );
        const librarySummary =
          runtimeIsLocal && !onlyNeeds && ctx.library && access.bibliography
            ? await librarySummaryFor(text, hasProject, ctx.library).catch(() => null)
            : null;
        if (!isCurrent()) return;
        // Only the newest list is true, and older ones would fill the memory.
        if (librarySummary)
          historyRef.current = historyRef.current.map((message) =>
            message.role === "user"
              ? {
                  ...message,
                  content: message.content.replace(
                    /<reference_library>[\s\S]*?<\/reference_library>\n\n/,
                    "",
                  ),
                }
              : message,
          );
        if (!onlyNeeds)
          lastSentFilesRef.current = access.projectFiles ? projectFiles : null;
        historyRef.current.push({
          role: "user",
          content: [turnContext, librarySummary, modelText]
            .filter(Boolean)
            .join("\n\n"),
        });

        const userMsg: UiMessage = {
          id: newId(),
          role: "user",
          text: displayText,
          activity: [],
        };
        const assistantMsg: UiMessage = {
          id: newId(),
          role: "assistant",
          text: "",
          activity: [],
          pending: true,
        };
        setMessages((prev) => [...prev, userMsg, assistantMsg]);

        setIsRunning(true);
        setStatus("Thinking…");

        const patchAssistant = (patch: (m: UiMessage) => UiMessage) =>
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantMsg.id ? patch(m) : m)),
          );

        const generate = async (
          msgs: ChatMessage[],
          tools: ToolSchema[],
          onToken: (t: string) => void,
          onThinking?: (text: string) => void,
        ): Promise<GenerationStep> => {
          const requestId = newId();
          activeRequestId.current = requestId;
          const req = buildRequest(config, requestId, msgs, tools);
          // A few settings to fill in: nothing to think long about.
          if (onlyNeeds) req.options.quick = true;
          else req.options.showThinking = true;
          return generateStep(req, onToken, (_activity, thought) =>
            onThinking?.(thought),
          );
        };

        let completedText = "";
        let noted = "";
        let completed = false;
        let failed = false;
        const changeSteps = (
          change: (steps: AgentStep[], now: number) => AgentStep[],
        ) =>
          patchAssistant((m) => ({ ...m, steps: change(m.steps ?? [], Date.now()) }));
        const onEvent = (event: AgentEvent) => {
          if (!isCurrent()) return;
          switch (event.type) {
            case "assistant-token":
              setStatus("");
              patchAssistant((m) => ({
                ...m,
                text: m.text + event.text,
                steps: endSteps(m.steps ?? [], Date.now(), "think"),
              }));
              break;
            case "step":
              // Not every model tells its thoughts; that it thinks is shown anyway.
              changeSteps(beginThinking);
              break;
            case "thinking":
              setStatus("Thinking…");
              changeSteps((steps, now) => thinkMore(steps, event.text, now));
              break;
            case "assistant-message":
              // Small models do what they were asked and then say nothing.
              completedText =
                event.text === noAnswer && noted ? `Done: ${noted}.` : event.text;
              patchAssistant((m) => ({
                ...m,
                text: completedText,
                pending: false,
                steps: endSteps(m.steps ?? [], Date.now()),
              }));
              break;
            case "tool-start":
              setStatus(
                event.call.name === "search_research"
                  ? "Searching research databases…"
                  : `Running ${event.call.name}…`,
              );
              patchAssistant((m) => {
                const now = Date.now();
                // What it said on the way to this is a thought, not the answer.
                const said = m.text.trim();
                const before = endSteps(m.steps ?? [], now, "think");
                return {
                  ...m,
                  text: "",
                  steps: [
                    ...(said && !parseJsonToolCall(said)
                      ? endSteps(thinkMore(before, said, now), now, "think")
                      : before),
                    stepOf(event.call, now),
                  ],
                };
              });
              break;
            case "tool-progress":
              changeSteps((steps) =>
                steps.map((step) =>
                  step.id === event.callId ? { ...step, ...event.progress } : step,
                ),
              );
              break;
            case "tool-result":
              patchAssistant((m) => ({
                ...m,
                activity: [
                  ...m.activity,
                  {
                    name: event.name,
                    ok: event.ok,
                    summary: event.content.slice(0, 200),
                  },
                ],
                steps: m.steps?.map((step) =>
                  step.id === event.callId && step.ms === undefined
                    ? {
                        ...step,
                        ok: event.ok,
                        ms: Date.now() - step.startedAt,
                        // A search tells by itself what it found.
                        ...(event.ok && step.kind !== "tool"
                          ? {}
                          : { text: event.content.slice(0, 300) }),
                      }
                    : step,
                ),
              }));
              break;
            case "error":
              failed = true;
              patchAssistant((m) => ({
                ...m,
                text: (m.text ? m.text + "\n\n" : "") + `\u26A0\uFE0E ${event.message}`,
                pending: false,
                steps: endSteps(m.steps ?? [], Date.now()),
              }));
              break;
            case "done":
              completed = event.reason === "completed";
              patchAssistant((m) => ({
                ...m,
                text:
                  event.reason === "max-steps"
                    ? `${m.text ? `${m.text}\n\n` : ""}_I paused after ${maxSteps} steps. Say "continue" to let me keep going._`
                    : m.text,
                pending: false,
                steps: endSteps(m.steps ?? [], Date.now()),
              }));
              break;
          }
        };

        // Approvals go through the sidebar UI unless the user turned them off
        // in AI settings; then autoApprove skips requestApproval.
        const effectiveCtx: AgentContext = {
          ...ctx,
          conversation: () => conversationOf(messagesRef.current),
          needs: ctx.needs && {
            ...ctx.needs,
            change: (args, conversation) => {
              const result = ctx.needs!.change(args, conversation);
              noted = [noted, result.done].filter(Boolean).join(", ");
              return result;
            },
          },
          searchResearch: (request, asked) =>
            access.onlineResearch
              ? (ctx.searchResearch ?? searchResearch)(request, {
                  ...asked,
                  skip: placesOff(),
                  signal: controller.signal,
                })
              : accessDenied("Online research"),
          readPaper: (request, asked) =>
            access.onlineResearch
              ? (ctx.readPaper?.(request, asked) ??
                readPaper(
                  request,
                  { ...asked, skip: placesOff(), signal: controller.signal },
                  // A model on this computer remembers less.
                  runtimeIsLocal
                    ? options?.deep
                      ? 5_000
                      : 9_000
                    : options?.deep
                      ? 24_000
                      : 40_000,
                ))
              : accessDenied("Online research"),
          followCitations: (request, asked) =>
            access.onlineResearch
              ? (ctx.followCitations ?? followCitations)(request, {
                  ...asked,
                  skip: placesOff(),
                  signal: controller.signal,
                })
              : accessDenied("Online research"),
          hasProject: () => hasProject,
          activeFilePath: () => (access.currentEditor ? ctx.activeFilePath() : null),
          listFiles: () =>
            hasProject && access.projectFiles
              ? ctx.listFiles()
              : hasProject
                ? accessDenied("Project files")
                : noProjectOpen(),
          readFile: (path) =>
            hasProject && access.projectFiles
              ? ctx.readFile(path)
              : hasProject
                ? accessDenied("Project files")
                : noProjectOpen(),
          writeFile: (path, content) =>
            controller.signal.aborted
              ? stopped()
              : hasProject && access.projectFiles
                ? ctx.writeFile(path, content)
                : hasProject
                  ? accessDenied("Project files")
                  : noProjectOpen(),
          documentText: () => (access.currentEditor ? ctx.documentText() : ""),
          selection: () =>
            access.currentEditor ? ctx.selection() : { text: "", hasSelection: false },
          applyEdit: (proposal) =>
            controller.signal.aborted
              ? stopped()
              : access.currentEditor
                ? ctx.applyEdit(proposal)
                : accessDenied("Current editor"),
          insertCitation: (query) =>
            access.bibliography
              ? ctx.insertCitation(query)
              : accessDenied("Bibliography"),
          recommendCitations: (passage) =>
            access.bibliography
              ? ctx.recommendCitations(passage)
              : accessDenied("Bibliography"),
          requestApproval: (proposal) =>
            controller.signal.aborted
              ? Promise.resolve(false)
              : requestApprovalInteractive(proposal),
        };

        const updatedHistory = await runAgent({
          messages: historyRef.current,
          ctx: effectiveCtx,
          tools: availableTools,
          toolCapabilities,
          generate,
          autoApprove: config.autoApproveEdits,
          maxSteps,
          // On-device models need the reminder; cloud models apply changes.
          nudgeUnappliedChanges: runtimeIsLocal && !reading,
          asked: options?.question,
          noBackground: placesOff().has("Wikipedia"),
          mustSearch:
            runtimeIsLocal && options?.question !== undefined
              ? options.deep
                ? "more"
                : "once"
              : undefined,
          signal: controller.signal,
          onEvent,
        });
        // A new chat, or a newer turn, has its own history by now.
        if (!isCurrent()) return;
        historyRef.current = access.chatHistory ? updatedHistory : [];
        if (
          completed &&
          !failed &&
          !controller.signal.aborted &&
          completedText.trim()
        ) {
          options?.onComplete?.(completedText);
        }
        savePersistedState(storageKey, messagesRef.current, historyRef.current);
      };
      try {
        await runTurn();
      } finally {
        // A stopped turn may end after the next one has begun.
        if (abortRef.current === controller) abortRef.current = null;
        if (isCurrent()) {
          setIsRunning(false);
          setStatus("");
        }
      }
    },
    [config, ctx, isRunning, requestApprovalInteractive, setMessages, storageKey],
  );

  const reset = useCallback(() => {
    turnRef.current += 1;
    abortRef.current?.abort();
    if (activeRequestId.current) void abortGeneration(activeRequestId.current);
    abortRef.current = null;
    activeRequestId.current = "";
    clearPendingApproval(false);
    historyRef.current = [];
    lastSentFilesRef.current = null;
    setMessages([]);
    clearPersistedState(storageKey);
    setIsRunning(false);
    setStatus("");
  }, [clearPendingApproval, setMessages, storageKey]);

  return {
    messages,
    isRunning,
    status,
    send,
    abort,
    reset,
    pendingApproval,
    resolveApproval,
    /** Expose approval for external selection-AI workflows (reformulate). */
    proposeEdit: requestApprovalInteractive,
  };
}
