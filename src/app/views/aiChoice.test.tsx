/* eslint-disable @typescript-eslint/no-explicit-any */
// Choosing an AI in the settings: what each choice saves.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defaultAiConfig } from "../../features/ai/aiConfig";
import { latexDoAiTiers } from "../../features/ai/product/latexDoAiTiers";
import { latexDoAiTierSelectValue } from "../appShared";
import {
  renderAiCustomizePanel,
  renderAiSelectionCard,
  renderModalBackdrop,
} from "./mainAreaAndAiSettingsView";

const tier = latexDoAiTiers[0];
const cloud = { ...defaultAiConfig, provider: "cloud" as const };
function setup(renderView: (ctx: any) => React.ReactNode, values: any = {}) {
  let config: any = values.aiConfig ?? defaultAiConfig;
  const all: Record<string, any> = {
    activeAiSelectionValue: "customize",
    activeAiModelValue: "",
    activeCustomProviderValue: "off",
    aiConfig: config,
    aiIsDesktop: true,
    cloudModelOptions: [],
    downloadedLatexDoAiModelFiles: new Set(),
    importedLocalModels: [],
    importedLocalRecordsById: new Map(),
    localTierAvailability: () => ({ state: "available" }),
    localTierRuntimeAvailability: () => ({ state: "available" }),
    ollamaModels: [],
    selectedCloudProvider: null,
    selectedImportedLocalModel: null,
    selectedLatexDoAiTier: null,
    tierAvailabilityById: new Map(),
    setAiConfig: vi.fn((change: any) => {
      config = typeof change === "function" ? change(config) : change;
    }),
    ...values,
  };
  const ctx: any = new Proxy(all, {
    get: (target, name: string) =>
      name in target ? target[name] : (target[name] = vi.fn()),
  });
  render(<>{renderView(ctx)}</>);
  return { ctx, saved: () => config };
}
const choose = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
afterEach(cleanup);

describe("LatexDo AI", () => {
  const value = latexDoAiTierSelectValue(tier.id);

  it("uses the chosen model, and knows whether it is downloaded", () => {
    const { ctx, saved } = setup(renderAiSelectionCard, {
      downloadedLatexDoAiModelFiles: new Set([tier.runtime.fileName]),
    });
    choose("AI selection", value);
    expect(ctx.setLocalAiProviderMode).toHaveBeenCalledWith("latexdo-ai");
    expect(saved()).toMatchObject({
      provider: "local",
      modelId: tier.runtime.modelId,
      modelDownloaded: true,
    });
  });

  it("keeps the old choice when the computer cannot run the new one", () => {
    const { ctx, saved } = setup(renderAiSelectionCard, {
      tierAvailabilityById: new Map([
        [tier.id, { state: "unsupported", reason: "Not on this computer." }],
      ]),
    });
    choose("AI selection", value);
    expect(ctx.setLatexDoAiModelMessage).toHaveBeenLastCalledWith(
      expect.stringMatching(/\S/),
    );
    expect(saved()).toBe(defaultAiConfig);
  });
});

describe("another AI", () => {
  it("switches to Ollama with the address and model set before", () => {
    const { saved } = setup(renderAiCustomizePanel);
    choose("Custom provider", "ollama");
    expect(saved()).toMatchObject({
      provider: "ollama",
      selection: {
        mode: "custom",
        custom: { kind: "ollama", baseUrl: defaultAiConfig.ollamaBaseUrl },
      },
    });
  });

  it("turns AI off", () => {
    const { saved } = setup(renderAiCustomizePanel, {
      aiConfig: cloud,
      activeCustomProviderValue: "ollama",
    });
    choose("Custom provider", "off");
    expect(saved()).toMatchObject({ provider: "off", selection: { mode: "off" } });
  });

  it("saves the model of an online provider, picked or typed", () => {
    const picked = setup(renderAiCustomizePanel, {
      aiConfig: cloud,
      cloudModelOptions: ["model-a", "model-b"],
      activeAiModelValue: "model-a",
    });
    choose("Model", "model-b");
    expect(picked.ctx.patchCloudConfig).toHaveBeenCalledWith({ model: "model-b" });
    cleanup();
    const typed = setup(renderAiCustomizePanel, {
      aiConfig: cloud,
      selectedCloudProvider: { id: "custom", custom: true },
    });
    choose("Model", "my-model");
    expect(typed.ctx.patchCloudConfig).toHaveBeenCalledWith({ model: "my-model" });
  });

  it("uses another imported model file", () => {
    const models = ["one", "two"].map((id) => ({
      id,
      name: id,
      fileName: `${id}.gguf`,
    }));
    const { saved } = setup(renderAiCustomizePanel, {
      aiConfig: { ...defaultAiConfig, provider: "local" },
      localAiProviderMode: "local-model",
      importedLocalModels: models,
      activeAiModelValue: "one",
      downloadedLatexDoAiModelFiles: new Set(["two.gguf"]),
    });
    choose("Model", "two");
    expect(saved()).toMatchObject({
      modelId: "two",
      modelDownloaded: true,
      selection: { custom: { kind: "gguf", modelId: "two" } },
    });
  });

  it("looks for Ollama's models again", () => {
    const { ctx } = setup(renderAiCustomizePanel, {
      aiConfig: { ...defaultAiConfig, provider: "ollama" },
      activeAiModelAvailable: false,
      ollamaModelFetchState: "idle",
    });
    fireEvent.click(screen.getByRole("button", { name: /Fetch/ }));
    expect(ctx.refreshOllamaModels).toHaveBeenCalledTimes(1);
  });
});

describe("the dialog for a new file", () => {
  it("closes when I click beside it, not when I click in it", () => {
    const { ctx } = setup(renderModalBackdrop, {
      createDialog: "file",
      createPath: "a.tex",
      createError: "",
      creating: false,
      projectName: "Paper",
    });
    fireEvent.mouseDown(screen.getByLabelText("File path"));
    expect(ctx.setCreateDialog).not.toHaveBeenCalled();
    fireEvent.mouseDown(document.querySelector(".modal-backdrop")!);
    expect(ctx.setCreateDialog).toHaveBeenCalledWith(null);
  });
});
