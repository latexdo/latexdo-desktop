import type { AiSidebarApi } from "../components/AiSidebar";

/**
 * Opens the AI chat on the reference library. The chat itself explains what is
 * missing when no assistant is set up, and keeps what the person writes.
 */
export async function askAiAboutLibrary(ctx: {
  requireLegalAcceptance: () => boolean;
  openAiSidebarApi: () => Promise<AiSidebarApi | null>;
}): Promise<void> {
  if (ctx.requireLegalAcceptance()) return;
  (await ctx.openAiSidebarApi())?.startAbout("library");
}
