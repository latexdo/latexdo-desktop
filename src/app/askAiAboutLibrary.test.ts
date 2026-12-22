import { describe, expect, it, vi } from "vitest";
import { defaultAiConfig } from "../features/ai/aiConfig";
import { askAiAboutLibrary } from "./askAiAboutLibrary";

const setup = () => {
  const sendPrompt = vi.fn(() => true);
  const ctx = {
    aiConfig: {
      ...defaultAiConfig,
      provider: "ollama" as const,
      ollamaModel: "llama",
      access: { ...defaultAiConfig.access, bibliography: true },
    },
    aiIsDesktop: true,
    requireLegalAcceptance: vi.fn(() => false),
    openAiSettings: vi.fn(),
    openAiSidebarApi: vi.fn(async () => ({ sendPrompt }) as never),
  };
  return { ctx, sendPrompt };
};

describe("askAiAboutLibrary", () => {
  it("sends the request to the chat, or says it is busy", async () => {
    const { ctx, sendPrompt } = setup();
    await askAiAboutLibrary(ctx, "Sort it");
    expect(sendPrompt).toHaveBeenCalledWith(
      "About my reference library: Sort it",
      "Sort it",
    );
    sendPrompt.mockReturnValue(false);
    await expect(askAiAboutLibrary(ctx, "Sort it")).rejects.toThrow("busy");
  });

  it("asks for what is missing first", async () => {
    const { ctx, sendPrompt } = setup();
    ctx.requireLegalAcceptance.mockReturnValueOnce(true);
    await expect(askAiAboutLibrary(ctx, "x")).rejects.toThrow("terms");
    ctx.aiConfig.access.bibliography = false;
    await expect(askAiAboutLibrary(ctx, "x")).rejects.toThrow("Bibliography");
    const off = { ...ctx, aiConfig: { ...ctx.aiConfig, provider: "off" as const } };
    await expect(askAiAboutLibrary(off, "x")).rejects.toThrow("provider");
    expect(ctx.openAiSettings).toHaveBeenCalledTimes(2);
    expect(sendPrompt).not.toHaveBeenCalled();
  });
});
