import { expect, it, vi } from "vitest";
import { askAiAboutLibrary } from "./askAiAboutLibrary";

it("opens the chat on the library once the terms are accepted", async () => {
  const startAbout = vi.fn();
  const openAiSidebarApi = vi.fn(async () => ({ startAbout }) as never);
  await askAiAboutLibrary({ requireLegalAcceptance: () => true, openAiSidebarApi });
  expect(openAiSidebarApi).not.toHaveBeenCalled();
  await askAiAboutLibrary({ requireLegalAcceptance: () => false, openAiSidebarApi });
  expect(startAbout).toHaveBeenCalledWith("library");
});
