import type { AiConfig } from "../ai/aiConfig";
import { generateStep } from "../ai/aiClient";
import { resolveAiRuntime } from "../ai/product/aiRuntimeResolver";
import type { ChatTurn } from "./experimentAgent";

export function newExperimentRequestId(): string {
  return `experiment_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

/** One answer from the assistant the person set up, without tools. */
export async function askAssistant(
  config: AiConfig,
  messages: ChatTurn[],
  requestId: string,
  /** For simple work: the model answers without thinking about it first. */
  { quick = false }: { quick?: boolean } = {},
): Promise<string> {
  const runtime = resolveAiRuntime(config);
  const step = await generateStep(
    {
      requestId,
      provider: runtime.provider,
      messages,
      tools: [],
      options: {
        modelId: runtime.provider === "local" ? runtime.modelId : config.modelId,
        fileName: runtime.provider === "local" ? runtime.fileName : undefined,
        effort: quick ? "low" : "medium",
        ...(quick ? { quick } : {}),
        // Room for a whole Dockerfile plus any reasoning.
        maxTokens: 16_000,
        ollamaBaseUrl:
          runtime.provider === "ollama" ? runtime.baseUrl : config.ollamaBaseUrl,
        ollamaModel: runtime.provider === "ollama" ? runtime.model : config.ollamaModel,
        cloudVendor: config.cloud.vendor,
        cloudBaseUrl:
          runtime.provider === "cloud" ? runtime.baseUrl : config.cloud.baseUrl,
        cloudModel: runtime.provider === "cloud" ? runtime.model : config.cloud.model,
        cloudCredentialId:
          runtime.provider === "cloud"
            ? runtime.credentialId
            : config.cloud.credentialId,
      },
    },
    () => {},
  );
  if (step.type === "error") throw new Error(step.content);
  return step.content;
}
