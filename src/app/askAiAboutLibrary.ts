import { isAiConfigured, type AiSidebarApi } from "../components/AiSidebar";
import type { AiConfig } from "../features/ai/aiConfig";

/** Sends a request from the reference library to the AI chat, or says why not. */
export async function askAiAboutLibrary(
  ctx: {
    aiConfig: AiConfig;
    aiIsDesktop: boolean;
    requireLegalAcceptance: () => boolean;
    openAiSettings: () => void;
    openAiSidebarApi: () => Promise<AiSidebarApi | null>;
  },
  request: string,
): Promise<void> {
  if (ctx.requireLegalAcceptance())
    throw new Error("Accept the terms first, then ask again.");
  if (!isAiConfigured(ctx.aiConfig, ctx.aiIsDesktop)) {
    ctx.openAiSettings();
    throw new Error("Choose an AI provider in Settings first.");
  }
  if (!ctx.aiConfig.access.bibliography) {
    ctx.openAiSettings();
    throw new Error(
      'Turn on "Bibliography and citations" in AI settings so the assistant can use your library.',
    );
  }
  const api = await ctx.openAiSidebarApi();
  if (!api?.sendPrompt(`About my reference library: ${request}`, request))
    throw new Error("The assistant is still busy. Try again when it has answered.");
}
