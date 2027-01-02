import { beforeEach, expect, it, vi } from "vitest";
import { generateStep } from "../ai/aiClient";
import { defaultAiConfig } from "../ai/aiConfig";
import { askAssistant, newExperimentRequestId } from "./askAssistant";

vi.mock("../ai/aiClient", () => ({ generateStep: vi.fn() }));

const messages = [{ role: "user" as const, content: "Hello" }];
beforeEach(() => {
  vi.mocked(generateStep).mockReset();
});

it("asks the model the person set up, without tools", async () => {
  vi.mocked(generateStep).mockResolvedValue({ type: "text", content: "Hi" });
  const config = {
    ...defaultAiConfig,
    ollamaBaseUrl: "http://127.0.0.1:11434",
    ollamaModel: "small",
    cloud: { ...defaultAiConfig.cloud, model: "large", credentialId: "key" },
  };
  const asked = async (provider: "local" | "ollama" | "cloud") => {
    expect(await askAssistant({ ...config, provider }, messages, "id")).toBe("Hi");
    return vi.mocked(generateStep).mock.lastCall![0];
  };
  expect(await asked("cloud")).toMatchObject({
    requestId: "id",
    provider: "cloud",
    messages,
    tools: [],
    options: { cloudModel: "large", cloudCredentialId: "key" },
  });
  expect(await asked("ollama")).toMatchObject({
    provider: "ollama",
    options: { ollamaBaseUrl: "http://127.0.0.1:11434", ollamaModel: "small" },
  });
  const local = await asked("local");
  expect(local.provider).toBe("local");
  expect(local.options?.modelId).toBeTruthy();
});

it("fails with the provider's own words", async () => {
  vi.mocked(generateStep).mockResolvedValue({ type: "error", content: "No credit" });
  await expect(askAssistant(defaultAiConfig, messages, "id")).rejects.toThrow(
    "No credit",
  );
});

it("gives each question an id of its own", () => {
  expect(newExperimentRequestId()).not.toBe(newExperimentRequestId());
});
