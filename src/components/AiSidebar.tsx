import { AiIcon } from "./AiIcon";
import React from "react";
import { AiMessageMarkdown } from "./AiMessageMarkdown";
import {
  ArrowUp,
  Square,
  Plus,
  Telescope,
  Maximize2,
  Minimize2,
  Settings2,
  Wrench,
  Check,
  X,
  ShieldCheck,
  AlertTriangle,
  CircleSlash,
  Shapes,
  ChevronDown,
  CircleX,
  TriangleAlert,
  TextSelect,
  PenLine,
  BookMarked,
  ScanSearch,
  History,
  Columns3,
  Lightbulb,
  Scale,
  Search,
} from "lucide-react";
import type { CompileResult } from "../types";
import "../features/ai/aiEnvironment.css";
import type { AiConfig } from "../features/ai/aiConfig";
import type { AgentContext, EditProposal } from "../features/ai/aiTools";
import { changedLines } from "../features/ai/changedLines";
import { findLocalModel } from "../features/ai/aiModels";
import { findCloudProvider } from "../features/ai/cloudProviders";
import { findLatexDoAiTier } from "../features/ai/product/latexDoAiTiers";
import { useAiAgent } from "../features/ai/useAiAgent";
import { containsTikz } from "../features/tikz/tikzSnippet";
import { emitProductEvent } from "../features/onboarding/core/ProductEvents";
import {
  detectTrigger,
  filterCommandSuggestions,
  filterFileSuggestions,
  deepResearchPrompt,
  researchPrompt,
  type MentionTrigger,
} from "../features/ai/aiMentions";
import {
  buildSelectionMessageText,
  type AiComposerSelectionContext,
} from "../features/ai/selectionAi";
import {
  createTranscriptionProvider,
  openAiVoiceCredentialId,
  openAiSpeechCredentialId,
} from "../features/voice/transcription";
import { createTranscriptCleanup } from "../features/voice/transcriptCleanup";
import type { VoiceDictationStatus } from "../features/voice/types";
import { useVoiceDictation } from "../features/voice/useVoiceDictation";
import {
  voiceSttCredentialId,
  defaultLocalTranscriptionBaseUrl,
  defaultMaxVoiceDurationMs,
} from "../features/voice/voiceSettings";
import { useVoiceSettings } from "../features/voice/useVoiceSettings";
import { chatPrivacyText, type ChatModelOption } from "../features/ai/chatModelOptions";
import { ResearchPlacesButton } from "./ResearchPlaces";
import { AiSources, AiThinking } from "./AiThinking";
import { isSmallTalk } from "../features/ai/aiAgent";
import { doneSoFar } from "../features/ai/agentSteps";
import { resolveAiRuntime } from "../features/ai/product/aiRuntimeResolver";
import { getEnvironment, setEnvironment } from "../features/environments/environment";
import { startWaiting, type Waiting } from "../features/waiting/waiting";
import { ModelPicker } from "./ModelPicker";
import { VoiceDictationButton } from "./VoiceDictationButton";
import { VoiceRecordingBar, isVoiceBarStatus } from "./VoiceRecordingBar";
import { LocalSpeechInstallCard } from "./LocalSpeechInstallCard";
import { useLocalSpeechInstall } from "../features/voice/useLocalSpeechInstall";
import {
  buildAiSuggestions,
  classifyTypedRequest,
  loadAiSuggestionUsage,
  recordAiSuggestionUsage,
  type AiSuggestion,
  type AiSuggestionKind,
} from "../features/ai/aiSuggestions";

interface Suggestion {
  /** Text inserted after the trigger character. */
  value: string;
  /** Secondary line (command hint or file directory). */
  hint?: string;
  /** Not a file: how the question is looked into. */
  research?: "quick" | "deep";
}

interface SuggestState {
  trigger: MentionTrigger;
  items: Suggestion[];
}

/** Imperative handle exposed via apiRef so App can propose edits and attach selections. */
export interface AiSidebarApi {
  proposeEdit(proposal: EditProposal): Promise<boolean>;
  appendSelectionContext(selection: AiComposerSelectionContext): void;
  /** Type `@` in the composer and open the project-file picker. */
  startFileMention(): void;
  /**
   * Sends a prepared request: the model gets `prompt`, the chat shows
   * `displayText`. False when no provider is set up or a reply is running.
   */
  sendPrompt(
    prompt: string,
    displayText: string,
    onComplete?: (text: string) => void,
  ): boolean;
  /** Points the chat at the reference library and puts the cursor in it. */
  startAbout(topic: ChatTopic): void;
}

/** What a chat can be about besides the paper. */
export type ChatTopic = "library" | "needs";
const topics: Record<
  ChatTopic,
  { name: string; stop: string; before: string; example: string }
> = {
  library: {
    name: "your reference library",
    stop: "Stop talking about the library",
    before: "About my reference library",
    example: "Find five papers on code completion",
  },
  needs: {
    name: "what you need",
    stop: "Stop talking about what you need",
    before: "About what LatexDo should show me on its own",
    example: "Only the best paper, once a week",
  },
};

interface AiSidebarProps {
  workspaceTarget?: {
    value: string;
    tabs: { id: string; label: string }[];
    activeLabel: string;
    onChange: (id: string) => void;
  };
  /** For research, not for a tab: questions are looked up online by default. */
  research?: boolean;
  config: AiConfig;
  ctx: AgentContext;
  isDesktop: boolean;
  expanded: boolean;
  onToggleExpanded: () => void;
  onOpenSettings: () => void;
  onOpenExternal?: (url: string) => void;
  storageKey?: string;
  /** Pass only for the active chat pane so App can drive selection-AI workflows. */
  apiRef?: React.MutableRefObject<AiSidebarApi | null>;
  /** Every model the chat can switch to (the header's model menu). */
  modelOptions?: readonly ChatModelOption[];
  onSelectModel?: (id: string) => void;
  /** Puts a TikZ figure from an answer into the document and previews it. */
  onInsertFigure?: (code: string) => void;
  /** Brings this chat in front. */
  onShow?: () => void;
  /** Last build, so the empty chat can offer to fix what just broke. */
  compileResult?: CompileResult | null;
  compiling?: boolean;
}

/** Chosen with `@`, like a file. They then stand in the box as a tag. */
const researchKinds = [
  {
    value: "deep",
    label: "Deep research",
    hint: "A report from many papers, in minutes",
    icon: Telescope,
  },
  {
    value: "quick",
    label: "Research",
    hint: "Looks it up before it answers",
    icon: Search,
  },
] as const;

/** Ways to begin where the chat is for research; each waits for the topic. */
const researchStarts = [
  { icon: Search, label: "Find papers", start: "Find the best papers on " },
  {
    icon: Scale,
    label: "Weigh the evidence",
    start: "What does the evidence say about ",
  },
  { icon: Lightbulb, label: "Is it new?", start: "Has anyone already studied " },
  { icon: Columns3, label: "Compare", start: "Compare the methods used for " },
];

const suggestionIcons: Record<AiSuggestionKind, React.ReactNode> = {
  error: <CircleX size={15} />,
  warning: <TriangleAlert size={15} />,
  selection: <TextSelect size={15} />,
  write: <PenLine size={15} />,
  review: <ScanSearch size={15} />,
  figure: <Shapes size={15} />,
  sources: <BookMarked size={15} />,
};

/** The TikZ code blocks of an answer, in order. */
export function tikzBlocksIn(text: string): string[] {
  return [...text.matchAll(/```[a-zA-Z]*\n([\s\S]*?)```/g)]
    .map((match) => match[1].trim())
    .filter(containsTikz);
}

/** What the approval box shows: all of the change, and nothing else. */
function proposedChange({ kind, oldText, newText }: EditProposal) {
  if (kind === "replace-file" && oldText) return changedLines(oldText, newText);
  return {
    before: kind === "insert-at-cursor" ? "" : (oldText ?? ""),
    after: newText,
    line: 0,
  };
}

const editKindLabel: Record<string, string> = {
  "replace-selection": "Replace selection",
  "insert-at-cursor": "Insert at cursor",
  "replace-file": "Change file",
  library: "Reference library",
};

/** Empty-chat greeting, by first name when the profile has one. */
function greeting(userName: string): string {
  const firstName = userName.trim().split(/\s+/)[0];
  return firstName ? `Nice to see you, ${firstName}.` : "What are we writing today?";
}

function providerLabel(config: AiConfig): string {
  if (config.provider === "local" && config.selection.mode === "latexdo") {
    return findLatexDoAiTier(config.selection.tier)?.name ?? "LatexDo AI";
  }
  switch (config.provider) {
    case "local":
      return findLocalModel(config.modelId)?.name ?? "Local model";
    case "ollama":
      return `Ollama · ${config.ollamaModel}`;
    case "cloud":
      return `Cloud · ${config.cloud.model}`;
    default:
      return "AI off";
  }
}

export function isAiConfigured(config: AiConfig, isDesktop: boolean): boolean {
  if (config.provider === "off") return false;
  if (config.provider === "cloud") return config.cloud.credentialConfigured;
  if (!isDesktop) return false; // local/ollama need desktop
  if (config.provider === "local") return config.modelDownloaded;
  return true; // ollama
}

export const AiSidebar: React.FC<AiSidebarProps> = ({
  config,
  research = false,
  workspaceTarget,
  ctx,
  isDesktop,
  expanded,
  onToggleExpanded,
  onOpenSettings,
  onOpenExternal,
  onShow,
  storageKey,
  apiRef,
  onInsertFigure,
  modelOptions = [],
  onSelectModel,
  compileResult = null,
  compiling = false,
}) => {
  const {
    messages,
    isRunning,
    status,
    send,
    abort,
    pendingApproval,
    resolveApproval,
    proposeEdit,
  } = useAiAgent(config, ctx, storageKey);
  const proposed = pendingApproval && proposedChange(pendingApproval);
  const privacy = `${chatPrivacyText(config)}${
    research && config.access.onlineResearch
      ? " Research sends only search words and paper numbers to the paper databases."
      : ""
  }`;
  const [input, setInput] = React.useState("");
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const followsRef = React.useRef(true);
  const inputRef = React.useRef<HTMLTextAreaElement>(null);
  const configured = isAiConfigured(config, isDesktop);
  const cloudProvider =
    config.provider === "cloud" ? findCloudProvider(config.cloud.providerId) : null;

  // Selection context for Ask AI about Selection workflow.
  const [composerSelection, setComposerSelection] =
    React.useState<AiComposerSelectionContext | null>(null);

  // What the requests are about when it is not the document: the library.
  const [topic, setTopic] = React.useState<ChatTopic | null>(null);
  const startAbout = React.useCallback((next: ChatTopic) => {
    setTopic(next);
    requestAnimationFrame(() => inputRef.current?.focus());
  }, []);

  // Voice dictation: when a dictation finishes, place the transcript straight
  // into the AI composer so the user can review and send it as a chat prompt.
  const [voiceSettings, saveVoiceSettingsState] = useVoiceSettings();

  const sttEndpoint = voiceSettings.sttBaseUrl.trim();
  const transcriptionProvider = React.useMemo(() => {
    if (voiceSettings.sttMode === "openai") {
      return createTranscriptionProvider(config, {
        mode: "openai",
        model: voiceSettings.cloudTranscriptionModel,
        credentialId: openAiSpeechCredentialId(config),
      });
    }
    return createTranscriptionProvider(config, {
      mode: "local",
      model: voiceSettings.transcriptionModel,
      baseUrl: sttEndpoint || undefined,
      credentialId: sttEndpoint ? voiceSttCredentialId : undefined,
    });
  }, [config, voiceSettings, sttEndpoint]);
  const cleanupProvider = React.useMemo(
    () => createTranscriptCleanup(config),
    [config],
  );
  const voiceStatusRef = React.useRef<VoiceDictationStatus>("idle");
  // Which bar button ended the recording: ↑ sends the transcript, ■ only
  // puts it in the composer for editing.
  const [voicePending, setVoicePending] = React.useState<"stop" | "send" | null>(null);
  const voicePendingRef = React.useRef<"stop" | "send" | null>(null);
  const setVoiceIntent = (intent: "stop" | "send" | null) => {
    voicePendingRef.current = intent;
    setVoicePending(intent);
  };
  // Set when the person tries to send before an AI is set up; the message
  // stays in the composer and a gentle note explains what is missing.
  const [sendBlocked, setSendBlocked] = React.useState(false);
  /** They stopped it themselves. */
  const stoppedRef = React.useRef(false);
  /** The next question is researched online first. */
  const [researchChoice, setResearchChoice] = React.useState<
    "off" | "quick" | "deep" | null
  >(null);
  const depth = researchChoice ?? (research ? "quick" : "off");
  const researching = depth !== "off";
  const canResearch = config.access.onlineResearch && !topic;
  const kind = canResearch ? researchKinds.find(({ value }) => value === depth) : null;
  const [suggest, setSuggest] = React.useState<SuggestState | null>(null);
  const [highlight, setHighlight] = React.useState(0);

  const insertVoiceTranscriptIntoComposer = React.useCallback((text: string) => {
    const transcript = text.trim();
    if (!transcript) return;
    let nextCaret = 0;
    setInput((prev) => {
      const ta = inputRef.current;
      const rawStart = ta?.selectionStart ?? prev.length;
      const rawEnd = ta?.selectionEnd ?? rawStart;
      const start = Math.max(0, Math.min(prev.length, rawStart));
      const end = Math.max(start, Math.min(prev.length, rawEnd));
      const before = prev.slice(0, start);
      const after = prev.slice(end);
      const leading = before && !/\s$/.test(before) ? " " : "";
      const trailing = after && !/^\s/.test(after) ? " " : "";
      const insertion = `${leading}${transcript}${trailing}`;
      nextCaret = before.length + insertion.length;
      return `${before}${insertion}${after}`;
    });
    setSuggest(null);
    emitProductEvent({ type: "voice:inserted" });
    requestAnimationFrame(() => {
      const ta = inputRef.current;
      if (!ta) return;
      ta.focus();
      ta.setSelectionRange(nextCaret, nextCaret);
    });
  }, []);

  const voice = useVoiceDictation({
    transcriptMode: voiceSettings.transcriptMode,
    maxDurationMs: defaultMaxVoiceDurationMs,
    transcriptionProvider,
    cleanup:
      configured && voiceSettings.transcriptMode === "clean" ? cleanupProvider : null,
    onTranscript: (text) => {
      const sendNow = voicePendingRef.current === "send" && !isRunning && configured;
      if (voicePendingRef.current === "send" && !configured) setSendBlocked(true);
      setVoiceIntent(null);
      if (sendNow) {
        const typed = (inputRef.current?.value ?? input).trim();
        submitText(typed ? `${typed} ${text.trim()}` : text.trim());
        return;
      }
      insertVoiceTranscriptIntoComposer(text);
    },
    onError: (voiceError) => {
      setVoiceIntent(null);
      emitProductEvent({ type: "voice:failed", code: voiceError.code });
    },
    onStatusChange: (next) => {
      const prev = voiceStatusRef.current;
      if (next === "recording" && prev !== "recording") {
        emitProductEvent({ type: "voice:started" });
      }
      if (next === "success") {
        emitProductEvent({ type: "voice:completed" });
      }
      if (
        (prev === "recording" ||
          prev === "processing" ||
          prev === "transcribing" ||
          prev === "cleaning") &&
        next === "idle"
      ) {
        emitProductEvent({ type: "voice:cancelled" });
      }
      voiceStatusRef.current = next;
    },
  });
  // Local speech is installed on demand: the mic offers the download instead
  // of failing after a recording that then cannot be transcribed.
  const localSpeech = useLocalSpeechInstall();
  const [speechPromptOpen, setSpeechPromptOpen] = React.useState(false);
  // The bundled server answers on the default endpoint; a custom local server
  // the person runs themselves needs no install.
  const usesBundledSpeech =
    voiceSettings.sttMode !== "openai" &&
    (!sttEndpoint ||
      sttEndpoint.replace(/\/$/, "") === defaultLocalTranscriptionBaseUrl);
  const voiceBarVisible = isVoiceBarStatus(voice.status);
  const voiceNeedsInstall =
    voice.error?.cause === "missing-runtime" || voice.error?.cause === "missing-model";
  const handleVoiceStart = () => {
    void (async () => {
      if (usesBundledSpeech && isDesktop) {
        const status = await localSpeech.refresh();
        if (status.phase === "missing") {
          setSpeechPromptOpen(true);
          return;
        }
      }
      setSpeechPromptOpen(false);
      void voice.start();
    })();
  };
  const installLocalSpeech = () => {
    setSpeechPromptOpen(true);
    void localSpeech.install().then((ok) => {
      if (!ok) return;
      setSpeechPromptOpen(false);
      void voice.start();
    });
  };
  React.useEffect(() => {
    if (voiceNeedsInstall) {
      setSpeechPromptOpen(true);
      void localSpeech.refresh();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voiceNeedsInstall]);

  // Imperative handle: App calls these via apiRef.
  const appendSelectionContext = React.useCallback(
    (sel: AiComposerSelectionContext) => {
      setComposerSelection(sel);
      requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
    },
    [],
  );

  // `@` file mentions and `\` quick commands: an autocomplete popup driven by
  // the caret position. Project files are (re)fetched when a file popup opens.
  const filesRef = React.useRef<string[]>([]);
  const filesLoading = React.useRef(false);

  const refreshFiles = React.useCallback(
    (onLoaded?: () => void) => {
      if (filesLoading.current) return;
      filesLoading.current = true;
      ctx
        .listFiles()
        .then((files) => {
          filesRef.current = files;
          onLoaded?.();
        })
        .catch(() => {
          filesRef.current = [];
        })
        .finally(() => {
          filesLoading.current = false;
        });
    },
    [ctx],
  );

  const updateSuggestions = React.useCallback(
    (value: string, caret: number) => {
      const trigger = detectTrigger(value, caret);
      if (!trigger) {
        setSuggest(null);
        return;
      }
      let items: Suggestion[];
      const offered = (query: string): Suggestion[] => {
        const files = filterFileSuggestions(filesRef.current, query).map((path) => ({
          value: path,
        }));
        const kinds = researchKinds
          .filter(
            ({ value, label }) =>
              canResearch &&
              value !== depth &&
              label.toLowerCase().includes(query.toLowerCase()),
          )
          .map(({ value, label, hint }) => ({ value: label, hint, research: value }));
        // Who types a name most likely means a file.
        return query ? [...files, ...kinds] : [...kinds, ...files];
      };
      if (trigger.kind === "file") {
        if (filesRef.current.length === 0) {
          // The first `@` lands before the file list does: reopen the popup
          // for the current caret once the files arrive.
          refreshFiles(() => {
            const ta = inputRef.current;
            if (!ta || document.activeElement !== ta) return;
            const current = detectTrigger(ta.value, ta.selectionStart ?? 0);
            if (current?.kind !== "file") return;
            const loaded = offered(current.query);
            setSuggest(loaded.length ? { trigger: current, items: loaded } : null);
            setHighlight(0);
          });
        }
        items = offered(trigger.query);
      } else {
        items = filterCommandSuggestions(trigger.query).map((c) => ({
          value: c.name,
          hint: c.hint,
        }));
      }
      setSuggest(items.length ? { trigger, items } : null);
      setHighlight(0);
    },
    [canResearch, depth, refreshFiles],
  );

  // "+" starts an @ mention so the file picker opens at the caret.
  const attachFile = () => {
    const ta = inputRef.current;
    const start = ta?.selectionStart ?? input.length;
    const end = ta?.selectionEnd ?? start;
    const before = input.slice(0, start);
    const insertion = before && !/\s$/.test(before) ? " @" : "@";
    const next = `${before}${insertion}${input.slice(end)}`;
    const caret = before.length + insertion.length;
    setInput(next);
    requestAnimationFrame(() => {
      ta?.focus();
      ta?.setSelectionRange(caret, caret);
      // After focusing: files that arrive while it is elsewhere are not offered.
      updateSuggestions(next, caret);
    });
  };

  const acceptSuggestion = React.useCallback(
    (item: Suggestion, trigger: MentionTrigger) => {
      const mark = trigger.kind === "file" ? "@" : "\\";
      // Research becomes a tag in the box; what was typed for it goes.
      const prefix = `${input.slice(0, trigger.start)}${
        item.research ? "" : `${mark}${item.value} `
      }`;
      setInput(prefix + input.slice(trigger.end));
      setSuggest(null);
      if (item.research) setResearchChoice(item.research);
      else
        emitProductEvent(
          trigger.kind === "file"
            ? { type: "ai:file-context-attached", path: item.value }
            : { type: "ai:command-selected", command: item.value },
        );
      requestAnimationFrame(() => {
        const ta = inputRef.current;
        if (!ta) return;
        ta.focus();
        ta.selectionStart = ta.selectionEnd = prefix.length;
      });
    },
    [input],
  );

  const startFileMention = React.useCallback(() => {
    const prev = inputRef.current?.value ?? "";
    const next = /(^|[\s([{])@$/.test(prev)
      ? prev
      : `${prev}${prev && !/\s$/.test(prev) ? " " : ""}@`;
    setInput(next);
    requestAnimationFrame(() => {
      const ta = inputRef.current;
      if (!ta) return;
      ta.focus();
      ta.setSelectionRange(next.length, next.length);
      updateSuggestions(next, next.length);
    });
  }, [updateSuggestions]);

  const sendPrompt = React.useCallback(
    (prompt: string, displayText: string, onComplete?: (text: string) => void) => {
      if (!configured || isRunning) return false;
      void send(prompt, { displayText, onComplete });
      return true;
    },
    [configured, isRunning, send],
  );

  // Expose the imperative handle to App via apiRef.
  React.useEffect(() => {
    if (!apiRef) return;
    apiRef.current = {
      proposeEdit,
      appendSelectionContext,
      startFileMention,
      sendPrompt,
      startAbout,
    };
    return () => {
      apiRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [proposeEdit, appendSelectionContext, startFileMention, sendPrompt, startAbout]);

  React.useEffect(() => {
    const place = scrollRef.current;
    // Someone who scrolled up reads the details; the newest can wait.
    if (place && followsRef.current) place.scrollTo({ top: place.scrollHeight });
  }, [messages]);

  // Smart starters for the empty chat. The editor's selection and text are
  // read through ctx, which doesn't re-render us, so refresh on a light
  // timer and whenever the pointer or focus comes into the chat.
  const showStarters = configured && messages.length === 0;

  const stop = () => {
    stoppedRef.current = true;
    abort();
  };
  // Deep research takes minutes: the time left is shown beside the bell.
  const waitingRef = React.useRef<Waiting | null>(null);
  const deepBegun = React.useRef(false);
  const last = messages.at(-1);
  React.useEffect(() => {
    const waiting = waitingRef.current;
    if (!waiting) return;
    if (isRunning) {
      deepBegun.current = true;
      if (last?.steps) waiting.note(doneSoFar(last.steps));
      return;
    }
    if (!deepBegun.current) return;
    waitingRef.current = null;
    waiting.end(
      stoppedRef.current
        ? "stopped"
        : !last?.text || last.text.includes("\u26A0\uFE0E")
          ? "failed"
          : "ready",
    );
  }, [isRunning, last]);
  React.useEffect(() => () => waitingRef.current?.end("stopped"), []);
  const [suggestionUsage, setSuggestionUsage] = React.useState(loadAiSuggestionUsage);
  const [starterTick, setStarterTick] = React.useState(0);
  const refreshStarters = React.useCallback(() => setStarterTick((t) => t + 1), []);
  React.useEffect(() => {
    if (!showStarters) return;
    const timer = window.setInterval(refreshStarters, 2500);
    window.addEventListener("focus", refreshStarters);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshStarters);
    };
  }, [showStarters, refreshStarters]);
  const starterSignature = React.useRef("");
  const starterCache = React.useRef<AiSuggestion[]>([]);
  const starters = React.useMemo(() => {
    if (!showStarters) return [];
    const tab = ctx.workspaceTab?.() ?? null;
    const selection = ctx.selection();
    const next = buildAiSuggestions({
      hasProject: ctx.hasProject?.() ?? true,
      workspaceKind: topic ?? tab?.kind ?? (ctx.activeFilePath() ? "document" : null),
      activeFile: ctx.activeFilePath(),
      compiling,
      compile: compileResult,
      selectionText: selection.hasSelection ? selection.text : "",
      documentText: ctx.documentText(),
      usage: suggestionUsage,
      now: Date.now(),
    });
    // Keep the same array while nothing changed so the cards don't flicker.
    const signature = next.map((s) => `${s.id}|${s.label}|${s.reason}`).join("\n");
    if (signature === starterSignature.current) return starterCache.current;
    starterSignature.current = signature;
    starterCache.current = next;
    return next;
    // starterTick re-reads the editor state behind ctx.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    showStarters,
    ctx,
    compiling,
    compileResult,
    suggestionUsage,
    starterTick,
    topic,
  ]);

  const runStarter = (starter: AiSuggestion) => {
    if (!sendPrompt(starter.prompt, starter.label)) return;
    setSuggestionUsage(recordAiSuggestionUsage(starter.id));
    emitProductEvent({ type: "ai:starter-used", id: starter.id });
  };

  const submit = () => submitText(input.trim());

  function submitText(text: string) {
    if (isRunning) return;
    if (!configured) {
      // Keep what they wrote (or dictated); only explain what is missing.
      if (text && text !== input.trim()) setInput(text);
      setSendBlocked(true);
      return;
    }
    // Compose message: selection context (if attached) + user's own text.
    const block = composerSelection ? buildSelectionMessageText(composerSelection) : "";
    const fullMessage = block ? (text ? `${block}\n\n${text}` : block) : text;
    if (!fullMessage) return;
    followsRef.current = true;
    setInput("");
    setSuggest(null);
    const typed = classifyTypedRequest(text);
    if (typed) setSuggestionUsage(recordAiSuggestionUsage(typed));
    if (topic)
      void send(`${topics[topic].before}: ${fullMessage}`, {
        displayText: fullMessage,
        ...(topic === "needs" ? { only: topic } : {}),
      });
    else if (depth === "deep" && canResearch && text && !isSmallTalk(text)) {
      const { provider } = resolveAiRuntime(config);
      const onThisComputer = provider !== "cloud";
      const place = getEnvironment();
      stoppedRef.current = false;
      deepBegun.current = false;
      waitingRef.current = startWaiting({
        kind: "research",
        model: modelOptions.find(({ active }) => active)?.id ?? provider,
        onThisComputer,
        about: text,
        show: () => {
          setEnvironment(place);
          onShow?.();
        },
      });
      void send(
        `${deepResearchPrompt(onThisComputer)}\n\nMy question: ${fullMessage}`,
        {
          displayText: fullMessage,
          question: text,
          deep: true,
        },
      );
      // For this question only, as a file would be: the next one is a short one.
      setResearchChoice(null);
    } else if (researching && canResearch && text && !isSmallTalk(text))
      void send(`${researchPrompt}\n\nMy question: ${fullMessage}`, {
        displayText: fullMessage,
        question: text,
      });
    else void send(fullMessage);
  }

  const onInputKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (suggest) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const delta = e.key === "ArrowDown" ? 1 : -1;
        setHighlight((h) => (h + delta + suggest.items.length) % suggest.items.length);
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        acceptSuggestion(suggest.items[highlight], suggest.trigger);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setSuggest(null);
        return;
      }
    }
    // Backspace at the very start takes the tag away, as with any other.
    const { selectionStart, selectionEnd } = e.currentTarget;
    if (e.key === "Backspace" && kind && !selectionStart && !selectionEnd) {
      e.preventDefault();
      setResearchChoice("off");
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  };

  // What is missing, and the one step that solves it.
  const setup =
    config.provider === "off"
      ? {
          title: "Set up your assistant",
          text: isDesktop
            ? "Free and private on this computer, or online with your own key."
            : "Online, with your own key.",
          action: "Choose an assistant",
        }
      : config.provider === "cloud"
        ? {
            title: "Add your API key",
            text: `${cloudProvider?.label ?? "Your provider"} needs a key from your account before it can answer.`,
            action: "Add the key",
          }
        : !isDesktop
          ? {
              title: "This model needs the desktop app",
              text: "Models on your own computer do not run in the browser. Open LatexDo on your computer, or choose an online provider here.",
              action: "Choose another assistant",
            }
          : {
              title: "One download left",
              text: `${providerLabel(config)} is not on this computer yet. Once downloaded, it works offline and stays private.`,
              action: "Download it in settings",
            };
  const getApiKeyButton =
    config.provider === "cloud" && cloudProvider?.apiKeyUrl ? (
      <button
        type="button"
        className="cloud-form-link"
        onClick={() => onOpenExternal?.(cloudProvider.apiKeyUrl)}
      >
        Get API key
      </button>
    ) : null;

  return (
    <div
      className={`ai-sidebar ${configured && messages.length === 0 ? "is-empty" : ""}`}
      onPointerEnter={showStarters ? refreshStarters : undefined}
      onFocus={showStarters ? refreshStarters : undefined}
    >
      {/* One row: target tab, model and approval state beside the actions. */}
      <div className="ai-sidebar-header">
        <div className="ai-sidebar-context">
          {workspaceTarget && !research ? (
            <select
              className="ai-workspace-target"
              aria-label="AI target tab"
              title="Work with tab"
              value={workspaceTarget.value}
              disabled={isRunning}
              onChange={(event) => {
                setComposerSelection(null);
                workspaceTarget.onChange(event.target.value);
              }}
            >
              <option value="active">Active tab · {workspaceTarget.activeLabel}</option>
              {workspaceTarget.tabs.map((tab) => (
                <option key={tab.id} value={tab.id}>
                  {tab.label}
                </option>
              ))}
              {workspaceTarget.value !== "active" &&
              !workspaceTarget.tabs.some((tab) => tab.id === workspaceTarget.value) ? (
                <option value={workspaceTarget.value}>
                  Closed tab — choose a target
                </option>
              ) : null}
            </select>
          ) : null}
          {onSelectModel ? (
            <ModelPicker
              className="ai-sidebar-model-picker"
              label={providerLabel(config)}
              options={modelOptions}
              onSelect={onSelectModel}
              onManage={onOpenSettings}
              disabled={isRunning}
            />
          ) : (
            <span className="ai-sidebar-model" title={providerLabel(config)}>
              {providerLabel(config)}
            </span>
          )}
        </div>
        <div className="ai-sidebar-actions">
          <button
            className="small-icon ai-chat-move"
            title={
              expanded ? "Move the chat back to the side" : "Open the chat in a tab"
            }
            aria-label={
              expanded ? "Move the chat back to the side" : "Open the chat in a tab"
            }
            aria-pressed={expanded}
            onClick={onToggleExpanded}
          >
            {expanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </button>
          <button
            className="small-icon"
            title={`AI settings\n\n${privacy}`}
            aria-label="AI settings"
            aria-description={privacy}
            onClick={onOpenSettings}
          >
            <Settings2 size={15} />
          </button>
        </div>
      </div>

      <>
        <div
          className="ai-sidebar-messages"
          data-detail-tour={
            !isRunning &&
            messages.some(({ role, text }) => role === "assistant" && text)
              ? "ai-chat"
              : undefined
          }
          ref={scrollRef}
          onScroll={({ currentTarget: place }) => {
            followsRef.current =
              place.scrollHeight - place.scrollTop - place.clientHeight < 60;
          }}
        >
          {!configured && messages.length === 0 ? (
            <div className="ai-sidebar-empty">
              <AiIcon size={44} />
              <h2>{setup.title}</h2>
              <p className="sub-text">{setup.text}</p>
              <button className="ai-wizard-primary" onClick={onOpenSettings}>
                {setup.action}
              </button>
              {getApiKeyButton}
            </div>
          ) : null}
          {configured && messages.length === 0 && (
            <div className="ai-empty-greeting">
              <h2>
                {research ? "What do you want to find out?" : greeting(config.userName)}
              </h2>
              {research ? (
                <div
                  className="ai-research-starts"
                  role="group"
                  aria-label="Start with"
                >
                  {researchStarts.map(({ icon: Icon, label, start }) => (
                    <button
                      key={label}
                      type="button"
                      onClick={() => {
                        setInput(start);
                        requestAnimationFrame(() => {
                          inputRef.current?.focus();
                          inputRef.current?.setSelectionRange(
                            start.length,
                            start.length,
                          );
                        });
                      }}
                    >
                      <Icon size={15} strokeWidth={1.7} aria-hidden="true" />
                      {label}
                    </button>
                  ))}
                </div>
              ) : null}
              <p className="ai-sidebar-hints-tip" hidden={research}>
                Type <code>@</code> for files{canResearch ? " and deep research" : ""},{" "}
                <code>\</code> for commands.
              </p>
              {!research && starters.length > 0 && (
                <div
                  className="ai-starters"
                  role="list"
                  aria-label="Suggested requests"
                  data-tour-id="ai-starters"
                >
                  {starters.map((starter) => (
                    <button
                      key={starter.id}
                      type="button"
                      role="listitem"
                      className={`ai-starter ai-starter-${starter.kind}`}
                      onClick={() => runStarter(starter)}
                      disabled={isRunning}
                      title={starter.reason}
                    >
                      <span className="ai-starter-icon" aria-hidden="true">
                        {suggestionIcons[starter.kind]}
                      </span>
                      <span className="ai-starter-text">
                        <span className="ai-starter-label">{starter.label}</span>
                        <span className="ai-starter-reason">{starter.reason}</span>
                      </span>
                      {starter.fromHistory && (
                        <span
                          className="ai-starter-history"
                          aria-label="You often ask for this"
                          title="You often ask for this"
                        >
                          <History size={12} />
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          {messages.map((m, at) => (
            <div key={m.id} className={`ai-msg ai-msg-${m.role}`}>
              {m.role === "assistant" ? (
                <AiThinking message={m} onOpenExternal={onOpenExternal} />
              ) : null}
              {/* Chats from before the steps were kept. */}
              {m.role === "assistant" && !m.steps?.length && m.activity.length > 0 && (
                <div className="ai-msg-activity">
                  {m.activity.map((a, i) => (
                    <div
                      key={i}
                      className={`ai-tool-chip ${a.ok ? "" : "error"}`}
                      title={a.summary}
                    >
                      {a.ok ? <Wrench size={11} /> : <AlertTriangle size={11} />}
                      <span>{a.name}</span>
                      {a.ok && <Check size={11} />}
                    </div>
                  ))}
                </div>
              )}
              {m.role === "user" ? (
                <div className="ai-msg-text">{m.text}</div>
              ) : m.text ? (
                <div className="ai-msg-text">
                  <AiMessageMarkdown text={m.text} onOpenExternal={onOpenExternal} />
                </div>
              ) : null}
              {m.role === "assistant" && !m.pending ? (
                <AiSources
                  message={m}
                  question={messages[at - 1]?.text}
                  model={modelOptions?.find(({ active }) => active)?.label}
                  onOpenExternal={onOpenExternal}
                />
              ) : null}
              {m.role === "assistant" && !m.pending && onInsertFigure
                ? tikzBlocksIn(m.text).map((code, index, blocks) => (
                    <button
                      key={index}
                      type="button"
                      className="ai-insert-figure"
                      onClick={() => onInsertFigure(code)}
                      title="Insert this figure at the cursor and show it in the PDF preview"
                    >
                      <Shapes size={12} />
                      {blocks.length > 1
                        ? `Insert figure ${index + 1}`
                        : "Insert figure"}
                    </button>
                  ))
                : null}
            </div>
          ))}
          {isRunning && status && (pendingApproval || !messages.at(-1)?.pending) ? (
            <div className="ai-sidebar-status">{status}</div>
          ) : null}
        </div>

        {pendingApproval && (
          <div className="ai-approval">
            <div className="ai-approval-head">
              <ShieldCheck size={14} />
              <span>
                {pendingApproval.source === "reformulate"
                  ? "Reformulate selection"
                  : (editKindLabel[pendingApproval.kind] ?? "Apply change")}{" "}
                · {pendingApproval.path}
                {proposed?.line ? `, line ${proposed.line}` : ""}
              </span>
            </div>
            {proposed?.before ? (
              <pre className="ai-approval-diff old">{proposed.before}</pre>
            ) : null}
            {proposed?.after ? (
              <pre className="ai-approval-diff new">{proposed.after}</pre>
            ) : (
              <p className="ai-approval-removed">
                {proposed?.before ? "These lines are removed." : "No text changes."}
              </p>
            )}
            {pendingApproval.preambleLines?.length ? (
              <div className="ai-approval-preamble">
                <span>Also adds to the preamble</span>
                <pre>{pendingApproval.preambleLines.join("\n")}</pre>
              </div>
            ) : null}
            <div className="ai-approval-actions">
              <button
                className="ai-approval-decline"
                onClick={() => resolveApproval(false)}
              >
                <X size={13} /> Decline
              </button>
              <button
                className="ai-approval-approve"
                onClick={() => resolveApproval(true)}
              >
                <Check size={13} /> Approve
              </button>
            </div>
          </div>
        )}

        <div className="ai-sidebar-input" data-tour-id="ai-composer">
          {topic ? (
            <div className="ai-selection-context ai-topic-context">
              <div className="ai-selection-chip">
                <span className="ai-selection-chip-label">
                  About: {topics[topic].name}
                </span>
                <button
                  type="button"
                  className="ai-selection-chip-remove"
                  onClick={() => setTopic(null)}
                  title="Talk about the document again"
                  aria-label={topics[topic].stop}
                >
                  ×
                </button>
              </div>
              {configured &&
              !(topic === "library"
                ? config.access.bibliography
                : config.access.researcherProfile) ? (
                <p className="ai-topic-problem" role="status">
                  {topic === "library"
                    ? "The assistant is not allowed to see your library."
                    : "The assistant is not allowed to know what you work on."}{" "}
                  <button type="button" onClick={onOpenSettings}>
                    Allow it in AI settings
                  </button>
                </p>
              ) : null}
            </div>
          ) : null}
          {composerSelection && (
            <div className="ai-selection-context">
              <div className="ai-selection-chip">
                <span className="ai-selection-chip-label">
                  Selection: {composerSelection.filePath} · lines{" "}
                  {composerSelection.startLine}–{composerSelection.endLine}
                </span>
                <button
                  type="button"
                  className="ai-selection-chip-remove"
                  onClick={() => setComposerSelection(null)}
                  title="Remove selection context"
                  aria-label="Remove selection context"
                >
                  ×
                </button>
              </div>
              <pre className="ai-selection-chip-preview">
                {composerSelection.text.slice(0, 200)}
                {composerSelection.text.length > 200 ? "…" : ""}
              </pre>
            </div>
          )}
          {suggest && (
            <div
              className="ai-mention-popup"
              role="listbox"
              data-tour-id="ai-context-suggestions"
            >
              <div className="ai-mention-popup-title">
                {suggest.trigger.kind === "file"
                  ? "Add to your question"
                  : "Quick commands"}
              </div>
              {suggest.items.map((item, i) => (
                <button
                  key={item.value}
                  role="option"
                  aria-selected={i === highlight}
                  className={`ai-mention-item ${i === highlight ? "active" : ""}`}
                  onMouseEnter={() => setHighlight(i)}
                  // onMouseDown so the textarea keeps focus.
                  onMouseDown={(e) => {
                    e.preventDefault();
                    acceptSuggestion(item, suggest.trigger);
                  }}
                >
                  {item.research ? (
                    <span className="ai-mention-research">
                      {item.research === "deep" ? (
                        <Telescope size={15} aria-hidden="true" />
                      ) : (
                        <Search size={15} aria-hidden="true" />
                      )}
                      {item.value}
                    </span>
                  ) : (
                    <span className="ai-mention-value">
                      {suggest.trigger.kind === "file" ? "@" : "\\"}
                      {item.value}
                    </span>
                  )}
                  {item.hint && <span className="ai-mention-hint">{item.hint}</span>}
                </button>
              ))}
            </div>
          )}
          {speechPromptOpen ? (
            <LocalSpeechInstallCard
              state={localSpeech.state}
              onInstall={installLocalSpeech}
              onUseOpenAi={() => {
                saveVoiceSettingsState({ ...voiceSettings, sttMode: "openai" });
                setSpeechPromptOpen(false);
              }}
              onDismiss={() => setSpeechPromptOpen(false)}
            />
          ) : null}
          {sendBlocked && !configured ? (
            <div className="ai-send-blocked" role="status">
              <span>Your message is saved here. {setup.text}</span>
              <span className="ai-send-blocked-actions">
                <button type="button" onClick={onOpenSettings}>
                  {setup.action}
                </button>
                <button
                  type="button"
                  aria-label="Dismiss"
                  onClick={() => setSendBlocked(false)}
                >
                  Dismiss
                </button>
              </span>
            </div>
          ) : null}
          <div className={`ai-composer-box${voiceBarVisible ? " is-voice" : ""}`}>
            {kind && !voiceBarVisible ? (
              <div className="ai-composer-tags" data-tour-id="ai-research">
                <span className="ai-composer-tag">
                  <button type="button" onClick={attachFile} title={kind.hint}>
                    <kind.icon size={14} strokeWidth={2} aria-hidden="true" />
                    {kind.label}
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove ${kind.label}`}
                    title="Remove"
                    onClick={() => {
                      setResearchChoice("off");
                      inputRef.current?.focus();
                    }}
                  >
                    <X size={13} strokeWidth={2.2} aria-hidden="true" />
                  </button>
                </span>
                <ResearchPlacesButton />
              </div>
            ) : null}
            <textarea
              ref={inputRef}
              value={input}
              placeholder={
                composerSelection
                  ? "Ask about the selection…"
                  : topic
                    ? topics[topic].example
                    : researching && canResearch
                      ? depth === "deep"
                        ? "What should the report answer?"
                        : "Ask a research question…"
                      : "Ask the AI anything"
              }
              rows={1}
              onChange={(e) => {
                setInput(e.target.value);
                updateSuggestions(e.target.value, e.target.selectionStart ?? 0);
              }}
              onSelect={(e) => {
                const ta = e.currentTarget;
                updateSuggestions(ta.value, ta.selectionStart ?? 0);
              }}
              onBlur={() => setSuggest(null)}
              onKeyDown={onInputKeyDown}
            />
            {voiceBarVisible ? (
              <VoiceRecordingBar
                status={voice.status}
                levels={voice.levels}
                durationMs={voice.durationMs}
                canSend={!isRunning}
                pending={voicePending}
                onCancel={() => {
                  setVoiceIntent(null);
                  voice.cancel();
                }}
                onStop={() => {
                  setVoiceIntent("stop");
                  void voice.stop();
                }}
                onSend={() => {
                  setVoiceIntent("send");
                  void voice.stop();
                }}
              />
            ) : (
              <div className="ai-composer-toolbar">
                <button
                  type="button"
                  className="ai-composer-plus"
                  data-tour-id="ai-attach"
                  onClick={attachFile}
                  title={canResearch ? "Add a file or research (@)" : "Add a file (@)"}
                  aria-label={canResearch ? "Add a file or research" : "Add a file"}
                >
                  <Plus size={17} />
                </button>
                {onSelectModel ? (
                  <ModelPicker
                    className="ai-composer-model-picker"
                    placement="up"
                    label={providerLabel(config)}
                    options={modelOptions}
                    onSelect={onSelectModel}
                    onManage={onOpenSettings}
                    disabled={isRunning}
                  />
                ) : (
                  <button
                    type="button"
                    className="ai-composer-model"
                    onClick={onOpenSettings}
                    title={`${providerLabel(config)} — change model`}
                    aria-label={`Model: ${providerLabel(config)}. Change model`}
                  >
                    <span>{providerLabel(config)}</span>
                    <ChevronDown size={13} aria-hidden="true" />
                  </button>
                )}
                <div className="ai-composer-voice-controls" data-tour-id="ai-voice">
                  <VoiceDictationButton
                    status={voice.status}
                    error={speechPromptOpen ? null : voice.error}
                    durationMs={voice.durationMs}
                    onStart={handleVoiceStart}
                    onStop={() => void voice.stop()}
                    onCancel={voice.cancel}
                    onOpenSettings={onOpenSettings}
                  />
                </div>
                {isRunning ? (
                  <button className="ai-send-button stop" onClick={stop} title="Stop">
                    <Square size={15} />
                  </button>
                ) : (
                  <button
                    className="ai-send-button"
                    onClick={submit}
                    disabled={!input.trim() && !composerSelection}
                    title="Send"
                  >
                    <ArrowUp size={16} />
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </>
    </div>
  );
};
