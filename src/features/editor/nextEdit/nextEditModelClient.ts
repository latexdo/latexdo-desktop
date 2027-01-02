import { generateStep, abortGeneration } from "../../ai/aiClient";
import type { AiConfig } from "../../ai/aiConfig";
import { findLocalModel } from "../../ai/aiModels";
import { resolveAiRuntime } from "../../ai/product/aiRuntimeResolver";
import type { ChatMessage, GenerateRequest, GenerationStep } from "../../ai/aiTypes";
import type { NextEditConfig } from "./nextEditTypes";

export interface NextEditModelCompletionRequest {
  requestId: string;
  messages: ChatMessage[];
  /** The text around the cursor, for models that can simply write on. */
  infill?: { prefix: string; suffix: string };
  maxTokens?: number;
  /** Called with each piece of the answer as it arrives. */
  onText?: (text: string) => void;
}

export interface NextEditModelClient {
  /** Pause in typing worth waiting for: a model far away is slow and paid for. */
  readonly pauseMs?: number;
  complete(
    request: NextEditModelCompletionRequest,
    signal: AbortSignal,
  ): Promise<string | null>;
}

export type GenerateStepFn = (
  request: GenerateRequest,
  onToken: (text: string) => void,
) => Promise<GenerationStep>;

export type AbortGenerationFn = (requestId: string) => Promise<void>;

export class GenerateStepNextEditModelClient implements NextEditModelClient {
  get pauseMs(): number {
    return this.aiConfig.provider === "cloud" ? 120 : 0;
  }

  constructor(
    private readonly aiConfig: AiConfig,
    private readonly nextEditConfig: NextEditConfig,
    private readonly isDesktop: boolean,
    private readonly generate: GenerateStepFn = generateStep,
    private readonly abort: AbortGenerationFn = abortGeneration,
  ) {}

  async complete(
    request: NextEditModelCompletionRequest,
    signal: AbortSignal,
  ): Promise<string | null> {
    if (!nextEditModelAvailable(this.aiConfig, this.isDesktop)) return null;
    if (signal.aborted) return null;

    const generateRequest = requestFor(this.aiConfig, this.nextEditConfig, request);
    const onAbort = () => {
      void this.abort(request.requestId);
    };
    signal.addEventListener("abort", onAbort, { once: true });
    try {
      const step = await this.generate(generateRequest, (text) => {
        if (!signal.aborted) request.onText?.(text);
      });
      if (signal.aborted || step.type === "error") return null;
      return step.content;
    } catch {
      return null;
    } finally {
      signal.removeEventListener("abort", onAbort);
    }
  }
}

export function nextEditModelAvailable(config: AiConfig, isDesktop: boolean): boolean {
  if (config.provider === "off") return false;
  if (!config.access.currentEditor) return false;
  if (config.provider === "cloud") return config.cloud.credentialConfigured;
  if (!isDesktop) return false;
  if (config.provider === "local") return config.modelDownloaded;
  return config.ollamaModel.trim().length > 0;
}

function requestFor(
  config: AiConfig,
  nextEditConfig: NextEditConfig,
  { requestId, messages, infill, maxTokens }: NextEditModelCompletionRequest,
): GenerateRequest {
  // The model chosen in the AI settings, found the way the chat finds it.
  const runtime = resolveAiRuntime(config);
  const inlineModel = nextEditConfig.useInlineModel
    ? findLocalModel(config.inlineModelId)
    : undefined;
  const local =
    inlineModel || runtime.provider !== "local"
      ? {
          modelId: inlineModel?.id ?? config.modelId,
          fileName: inlineModel?.fileName ?? findLocalModel(config.modelId)?.fileName,
        }
      : { modelId: runtime.modelId, fileName: runtime.fileName };
  return {
    requestId,
    provider: providerFor(config),
    messages,
    tools: [],
    options: {
      ...local,
      temperature: 0,
      effort: "low",
      // Some cloud models think first and need the room.
      maxTokens: config.provider === "cloud" ? 260 : (maxTokens ?? 260),
      infill,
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

function providerFor(config: AiConfig): "local" | "ollama" | "cloud" {
  if (config.provider === "local" || config.provider === "ollama") {
    return config.provider;
  }
  return "cloud";
}
