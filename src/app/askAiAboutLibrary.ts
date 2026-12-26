import type { AiSidebarApi, ChatTopic } from "../components/AiSidebar";

interface Chats {
  requireLegalAcceptance: () => boolean;
  openAiSidebarApi: () => Promise<AiSidebarApi | null>;
}

/**
 * Opens the AI chat on something other than the paper. The chat itself explains
 * what is missing when no assistant is set up, and keeps what the person writes.
 */
export async function askAiAbout(ctx: Chats, topic: ChatTopic): Promise<void> {
  if (ctx.requireLegalAcceptance()) return;
  (await ctx.openAiSidebarApi())?.startAbout(topic);
}

export const askAiAboutLibrary = (ctx: Chats) => askAiAbout(ctx, "library");
