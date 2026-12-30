import { Check, Download, LoaderCircle } from "lucide-react";
import type { TierAvailability } from "../features/ai/aiTypes";
import type { AiConfig } from "../features/ai/aiConfig";
import {
  latexDoAiTiers,
  type LatexDoAiTierDefinition,
} from "../features/ai/product/latexDoAiTiers";
import {
  latexDoAiTierSelectValue,
  type AiPrimarySelectionValue,
} from "../app/appShared";
import "./AiModelList.css";

const gigabytes = (bytes: number) =>
  `${Number((bytes / 1024 ** 3).toFixed(1)).toString()} GB`;

/** Why a model cannot be used here, in a few words. */
export function whyNot(availability: TierAvailability): string {
  switch (availability.state) {
    case "available":
      return "";
    case "memory-pressure":
      return `Needs ${gigabytes(availability.requiredAvailableBytes)} of free memory, ${gigabytes(availability.availableBytes)} is free now`;
    case "storage-pressure":
      return `Needs ${gigabytes(availability.requiredAvailableStorageBytes)} of free space, ${gigabytes(availability.availableStorageBytes)} is free now`;
    default:
      return availability.requiredSystemRamBytes
        ? `Needs a computer with ${gigabytes(availability.requiredSystemRamBytes)} of memory`
        : availability.reason;
  }
}

/** The AIs to choose from: what each is for, and whether it is here already. */
export function AiModelList({
  value,
  config,
  downloaded,
  download,
  availabilityOf,
  onChoose,
  onDownload,
}: {
  value: AiPrimarySelectionValue;
  config: Pick<AiConfig, "modelId" | "modelDownloaded">;
  /** The model files on this computer. */
  downloaded: ReadonlySet<string>;
  /** The download that is under way. */
  download: {
    modelId: string;
    receivedBytes: number;
    totalBytes: number | null;
  } | null;
  availabilityOf: (
    tier: LatexDoAiTierDefinition,
    downloaded: boolean,
  ) => TierAvailability;
  onChoose: (value: AiPrimarySelectionValue) => void;
  onDownload: (tier: LatexDoAiTierDefinition) => void;
}) {
  const row = (
    choice: AiPrimarySelectionValue,
    name: string,
    about: string,
    disabled = false,
  ) => (
    <label className="ai-model-choice">
      <input
        type="radio"
        name="ai-model"
        aria-label={name}
        checked={value === choice}
        disabled={disabled}
        onChange={() => onChoose(choice)}
      />
      <Check className="ai-model-tick" size={16} strokeWidth={2.4} aria-hidden />
      <span>
        <strong>{name}</strong>
        <small>{about}</small>
      </span>
    </label>
  );

  return (
    <ul className="ai-model-list" role="radiogroup" aria-label="AI selection">
      {latexDoAiTiers.map((tier) => {
        const { fileName, modelId, downloadBytes } = tier.runtime;
        const here =
          downloaded.has(fileName) ||
          (config.modelId === modelId && config.modelDownloaded);
        const availability = availabilityOf(tier, here);
        const problem = whyNot(availability);
        const coming = download?.modelId === modelId ? download : null;
        const total = coming?.totalBytes || downloadBytes;
        return (
          <li
            key={tier.id}
            role="presentation"
            data-unavailable={problem ? "" : undefined}
          >
            {row(
              latexDoAiTierSelectValue(tier.id),
              tier.name,
              problem || tier.description,
              Boolean(problem),
            )}
            {coming ? (
              <span className="ai-model-coming">
                <LoaderCircle size={14} className="spin" aria-hidden />
                {gigabytes(coming.receivedBytes)} of {gigabytes(total)}
                <progress
                  aria-label={`Downloading ${tier.name}`}
                  max={total}
                  value={Math.min(coming.receivedBytes, total)}
                />
              </span>
            ) : here ? (
              <span className="ai-model-here">Ready</span>
            ) : problem ? null : (
              <button
                type="button"
                className="ai-model-get"
                aria-label={`Download ${tier.name}, ${gigabytes(downloadBytes)}`}
                disabled={Boolean(download)}
                onClick={() => onDownload(tier)}
              >
                <Download size={13} aria-hidden />
                {gigabytes(downloadBytes)}
              </button>
            )}
          </li>
        );
      })}
      <li role="presentation">
        {row("customize", "Another AI", "Claude, OpenAI, Ollama or your own model")}
      </li>
    </ul>
  );
}
