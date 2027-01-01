import { SetupSky } from "../features/wallpaper/SetupSky";
import { CapabilityIcon } from "./CapabilityIcon";
import React from "react";
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  CircleSlash,
  Clock,
  Cpu,
  Download,
  FileUp,
  GitCompareArrows,
  GraduationCap,
  HardDrive,
  KeyRound,
  Laptop,
  Loader2,
  MemoryStick,
  Package,
  PenLine,
  Quote,
  RefreshCw,
  Rocket,
  Sparkles,
  Star,
  Wrench,
  X,
  Zap,
  type LucideIcon,
} from "lucide-react";
import {
  defaultSettings,
  legalPrivacyUrl,
  legalTermsUrl,
  type ColorTheme,
} from "../features/settings/settings";
import { ThemePicker, type ThemeAppearance } from "./ThemePicker";
import type { ColorSettings } from "./ColorChoice";
import { SetupAccessibilityStep } from "../features/accessibility/SetupAccessibilityStep";
import type {
  AccessibilityKey,
  AccessibilitySettings,
} from "../features/accessibility/accessibility";
import { type AiConfig, type AiProvider } from "../features/ai/aiConfig";
import type { ResearcherProfile } from "../features/ai/researcherProfile";
import {
  fastTierAvailability,
  fastTierRuntimeAvailability,
  latexDoAiTiers,
  tierCapabilityCatalog,
  tierUnlockGuidance,
  type LatexDoAiTierDefinition,
} from "../features/ai/product/latexDoAiTiers";
import {
  cancelModelDownload,
  cancelSpeechInstall,
  cancelTexInstall,
  detectOllama,
  downloadModel,
  importModel,
  getSpeechRuntimeStatus,
  getTexRuntimeStatus,
  installSpeechRuntime,
  installTexRuntime,
  subscribeDownload,
  subscribeSpeechInstall,
  subscribeTexInstall,
} from "../features/ai/aiClient";
import type {
  AiSystemCapabilities,
  ImportedModelManifest,
  SpeechInstallProgress,
  TexInstallProgress,
  TierAvailability,
} from "../features/ai/aiTypes";
import { CloudProviderForm } from "./CloudProviderForm";
import { HelloScreen } from "./hello/HelloScreen";
import { AppIcon } from "../app/appShared";
import { SetupTopics } from "../features/wellbeing/SetupTopics";
import {
  forgetPerson,
  keepTopics,
  nobodyYet,
  type AboutYou,
} from "../features/wellbeing/aboutYou";
import { ProfilePicturePicker } from "./ProfilePicturePicker";
import "./ProfileDialog.css";
import "./SetupWizard.css";

function openExternalUrl(url: string): void {
  const api = (
    window as {
      latexdo?: {
        openExternalUrl?: (u: string) => unknown;
        openExternal?: (u: string) => unknown;
      };
    }
  ).latexdo;
  const openInBrowser = () => window.open(url, "_blank", "noopener,noreferrer");
  void (async () => {
    if (api?.openExternalUrl) {
      try {
        await api.openExternalUrl(url);
        return;
      } catch {
        // Fall back below so provider links never fail silently.
      }
    }
    if (api?.openExternal) {
      try {
        await api.openExternal(url);
        return;
      } catch {
        // Fall back to the browser runtime.
      }
    }
    openInBrowser();
  })();
}

interface SetupWizardProps {
  initialConfig: AiConfig;
  isDesktop: boolean;
  onApplyTheme: (theme: ColorTheme, appearance: ThemeAppearance) => void;
  /** The theme and look the app shows now, marked as chosen. */
  colorTheme?: ColorTheme;
  appearance?: ThemeAppearance;
  colors?: ColorSettings;
  onColors?: (part: Partial<ColorSettings>) => void;
  accessibility?: AccessibilitySettings;
  onAccessibilityChange?: (key: AccessibilityKey, on: boolean) => void;
  onComplete: (config: AiConfig) => void;
  systemCapabilities?: AiSystemCapabilities | null;
  systemCapabilitiesState?: "idle" | "loading" | "ready" | "unavailable";
  onRefreshSystemCapabilities?: () => Promise<AiSystemCapabilities | null>;
  onImportedModel?: (model: ImportedModelManifest) => void;
  legalAccepted?: boolean;
  onAcceptLegal?: () => void;
  onOpenExternal?: (url: string) => void;
  productName?: string;
  productSetupName?: string;
}

type Step =
  | "welcome"
  | "accessibility"
  | "name"
  | "theme"
  | "sky"
  | "model"
  | "install"
  | "ready";
type InstallPart = "ai" | "speech" | "tex";
/** "none": there is nothing to download for it here. */
type PartState = "queued" | "running" | "ready" | "none" | "skipped" | "failed";
type InstallBytes = Record<InstallPart, { received: number; total: number }>;
/** How the PDF builder (TeX) ended up on this computer during setup. */
type TexSetupState = "pending" | "present" | "installed" | "unsupported" | "browser";

const installParts: InstallPart[] = ["ai", "speech", "tex"];

const emptyInstallBytes: InstallBytes = {
  ai: { received: 0, total: 0 },
  speech: { received: 0, total: 0 },
  tex: { received: 0, total: 0 },
};
const etaWindowMs = 15_000;
const capabilityRecheckMs = 3_000;

function formatTimeLeft(seconds: number): string {
  if (seconds < 60) return "Less than a minute left";
  return `About ${Math.ceil(seconds / 60)} min left`;
}
const steps: Step[] = [
  "welcome",
  "accessibility",
  "name",
  "theme",
  "sky",
  "model",
  "install",
  "ready",
];
// What the user sees: installing and the ready summary are one "Finish" stage.
const stageLabels = [
  "Welcome",
  "Accessibility",
  "Your name",
  "Theme",
  "Sky",
  "Assistant",
  "Finish",
];
const modelStepIndex = steps.indexOf("model");
const installStepIndex = steps.indexOf("install");
const readyStepIndex = steps.indexOf("ready");
const defaultProductName = "LatexDo";

type ProfileNameParts = {
  firstName: string;
  lastName: string;
};

function splitDisplayName(displayName: string): ProfileNameParts {
  const parts = displayName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: "", lastName: "" };
  return {
    firstName: parts[0],
    lastName: parts.slice(1).join(" "),
  };
}

function displayNameFromParts(parts: ProfileNameParts): string {
  return [parts.firstName, parts.lastName]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(" ");
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(1)} ${units[unit]}`;
}

function speechInstallMessage(progress: SpeechInstallProgress): string {
  if (progress.error) return progress.error;
  if (progress.message) return progress.message;
  switch (progress.stage) {
    case "checking":
      return "Checking local speech support";
    case "downloading-runtime":
      return "Downloading local speech runtime";
    case "downloading-model":
      return "Downloading speech model";
    case "verifying":
      return "Verifying speech support";
    case "installing":
      return "Installing local speech support";
    case "ready":
      return "Local speech support is ready";
    default:
      return "Preparing local speech support";
  }
}

function initialSpeechInstallProgress(): SpeechInstallProgress {
  return {
    stage: "checking",
    receivedBytes: 0,
    totalBytes: null,
    done: false,
    message: "Checking local speech support",
  };
}

function messageFromError(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : String(error || fallback);
}

function formatRam(bytes: number): string {
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}

function importedModelId(fileName: string): string {
  return `imported-gguf:${fileName}`;
}

function labelForGgufFile(fileName: string): string {
  return (
    fileName
      .replace(/\.gguf$/i, "")
      .replace(/[-_]+/g, " ")
      .trim() || fileName
  );
}

function availabilityLabel(availability: TierAvailability): string {
  if (availability.state === "available") return "Available on this machine";
  if (availability.state === "memory-pressure") {
    return `Not enough free memory (RAM) right now: needs ${formatRam(
      availability.requiredAvailableBytes,
    )} free, ${formatRam(availability.availableBytes)} free now. Close some apps and this updates on its own.`;
  }
  if (availability.state === "storage-pressure") {
    return `Not enough disk space: needs ${formatRam(
      availability.requiredAvailableStorageBytes,
    )} free on disk, ${formatRam(availability.availableStorageBytes)} free now.`;
  }
  if (
    typeof availability.requiredSystemRamBytes === "number" &&
    typeof availability.detectedSystemRamBytes === "number"
  ) {
    return `Not supported: needs ${formatRam(
      availability.requiredSystemRamBytes,
    )} of memory (RAM) in total; this computer has ${formatRam(availability.detectedSystemRamBytes)}.`;
  }
  return availability.reason;
}

/** What tells the models apart at a glance. */
const tierIcons: Record<string, LucideIcon> = {
  "latexdo-ai": Zap,
  "latexdo-ai-plus": Star,
  "latexdo-pro": GraduationCap,
  "latexdo-pro-max": Rocket,
};

const partStateLabels: Record<PartState, string> = {
  queued: "Queued",
  running: "Downloading",
  ready: "Ready",
  none: "Skipped",
  skipped: "Skipped",
  failed: "Failed",
};

/** One download of the setup, which can be skipped, cancelled or started again. */
function InstallRow({
  title,
  status,
  state,
  noneLabel = partStateLabels.none,
  error,
  percent,
  amount,
  onSkip,
  onDownload,
}: {
  title: string;
  status: string;
  state: PartState;
  noneLabel?: string;
  error?: string;
  percent: number | null;
  amount: string;
  onSkip: () => void;
  onDownload: () => void;
}) {
  const running = state === "running";
  const again = state === "failed" ? "Retry" : "Download";
  const stop = running ? `Cancel the download of ${title}` : `Skip ${title}`;
  return (
    <div className="ai-wizard-install-row">
      <div className="ai-wizard-install-marker">
        {running ? (
          <Loader2 size={15} className="spin" />
        ) : state === "ready" || (state === "none" && noneLabel === "Ready") ? (
          <Check size={15} />
        ) : state === "skipped" ? (
          <CircleSlash size={15} />
        ) : (
          <Download size={15} />
        )}
      </div>
      <div className="ai-wizard-install-copy">
        <strong>{title}</strong>
        {state === "failed" && error ? (
          <span className="ai-wizard-install-problem" role="alert">
            {error}
          </span>
        ) : (
          <span>{status}</span>
        )}
      </div>
      <div className="ai-wizard-install-actions">
        <span className="ai-wizard-install-state">
          {state === "none" ? noneLabel : partStateLabels[state]}
        </span>
        {state === "skipped" || state === "failed" ? (
          <button
            type="button"
            className="ai-wizard-install-again"
            aria-label={`${again} ${title}`}
            onClick={onDownload}
          >
            {again}
          </button>
        ) : null}
        {state === "queued" || running || state === "failed" ? (
          <button
            type="button"
            className="ai-wizard-install-skip"
            aria-label={stop}
            title={running ? "Cancel this download" : "Skip this download"}
            onClick={onSkip}
          >
            <X size={11} strokeWidth={3} aria-hidden="true" />
          </button>
        ) : null}
      </div>
      {running ? (
        <div className="ai-wizard-install-progress">
          <div className="ai-wizard-progress-bar">
            <div
              className="ai-wizard-progress-fill"
              style={{ width: `${percent ?? 40}%` }}
            />
          </div>
          <span>{amount}</span>
        </div>
      ) : null}
    </div>
  );
}

export const SetupWizard: React.FC<SetupWizardProps> = ({
  initialConfig,
  isDesktop,
  onApplyTheme,
  colorTheme = defaultSettings.colorTheme,
  appearance = "light",
  colors = defaultSettings,
  onColors = () => {},
  accessibility = defaultSettings,
  onAccessibilityChange = () => {},
  onComplete,
  systemCapabilities = null,
  systemCapabilitiesState = isDesktop ? "loading" : "unavailable",
  onRefreshSystemCapabilities,
  onImportedModel,
  legalAccepted = true,
  onAcceptLegal,
  onOpenExternal = openExternalUrl,
  productName = defaultProductName,
  productSetupName = `${productName} Setup`,
}) => {
  const [stepIndex, setStepIndex] = React.useState(0);
  const [config, setConfig] = React.useState<AiConfig>(initialConfig);
  const [legalConsent, setLegalConsent] = React.useState(legalAccepted);
  const [progress, setProgress] = React.useState<{
    received: number;
    total: number | null;
  }>({
    received: 0,
    total: null,
  });
  const [downloadError, setDownloadError] = React.useState("");
  const [downloaded, setDownloaded] = React.useState(false);
  const [installing, setInstalling] = React.useState(false);
  const [detailsWanted, setDetailsWanted] = React.useState(false);
  // Each download on its own: any of them can be skipped, cancelled or retried
  // while the others go on. The ref is what the running queue reads.
  const partsRef = React.useRef<Record<InstallPart, PartState>>({
    ai: "queued",
    speech: "queued",
    tex: "queued",
  });
  const [parts, setParts] = React.useState(partsRef.current);
  const [partErrors, setPartErrors] = React.useState<
    Partial<Record<InstallPart, string>>
  >({});
  const partBytesRef = React.useRef<Record<InstallPart, number>>({
    ai: 0,
    speech: 0,
    tex: 0,
  });
  /** Running downloads the person cancelled; they may take a moment to stop. */
  const cancelledRef = React.useRef(new Set<InstallPart>());
  const queueRunningRef = React.useRef(false);
  const installConfigRef = React.useRef<AiConfig | null>(null);
  const [speechInstallProgress, setSpeechInstallProgress] =
    React.useState<SpeechInstallProgress>(() => initialSpeechInstallProgress());
  const [texInstallProgress, setTexInstallProgress] =
    React.useState<TexInstallProgress | null>(null);
  const [texSetupState, setTexSetupState] = React.useState<TexSetupState>("pending");
  const [installBytes, setInstallBytes] =
    React.useState<InstallBytes>(emptyInstallBytes);
  const [installSecondsLeft, setInstallSecondsLeft] = React.useState<number | null>(
    null,
  );
  const installSamplesRef = React.useRef<{ at: number; bytes: number }[]>([]);
  const [pendingCompleteConfig, setPendingCompleteConfig] =
    React.useState<AiConfig | null>(null);
  const [readyConfig, setReadyConfig] = React.useState<AiConfig | null>(null);
  const [ollamaModels, setOllamaModels] = React.useState<string[]>([]);
  const [ollamaMessage, setOllamaMessage] = React.useState("");
  const [ollamaLoading, setOllamaLoading] = React.useState(false);
  const [importing, setImporting] = React.useState(false);
  const [importedManifest, setImportedManifest] =
    React.useState<ImportedModelManifest | null>(null);
  const [profileNameParts, setProfileNameParts] = React.useState<ProfileNameParts>(() =>
    splitDisplayName(initialConfig.profile.displayName || initialConfig.userName),
  );

  const step = steps[stepIndex];
  const setupBusy = installing;
  const installFailed = installParts.some((part) => parts[part] === "failed");
  // The list of downloads is for those who ask, or when one needs a decision.
  const detailsShown = detailsWanted || installFailed;
  const setPart = (part: InstallPart, state: PartState, error = "") => {
    partsRef.current = { ...partsRef.current, [part]: state };
    setParts(partsRef.current);
    setPartErrors((current) => ({ ...current, [part]: error }));
  };
  const setInstallPart = (part: InstallPart, received: number, total: number) =>
    setInstallBytes((current) => ({
      ...current,
      [part]: { received: Math.min(received, total), total },
    }));
  const installReceivedBytes =
    installBytes.ai.received + installBytes.speech.received + installBytes.tex.received;
  const installTotalBytes =
    installBytes.ai.total + installBytes.speech.total + installBytes.tex.total;

  // Time left comes from the measured download speed over the last few seconds.
  React.useEffect(() => {
    if (!installing || installTotalBytes <= 0) {
      installSamplesRef.current = [];
      setInstallSecondsLeft(null);
      return;
    }
    const now = Date.now();
    const samples = installSamplesRef.current.filter(
      (sample) => now - sample.at <= etaWindowMs,
    );
    samples.push({ at: now, bytes: installReceivedBytes });
    installSamplesRef.current = samples;
    const first = samples[0];
    const elapsedSeconds = (now - first.at) / 1000;
    const transferred = installReceivedBytes - first.bytes;
    if (elapsedSeconds < 1 || transferred <= 0) return;
    setInstallSecondsLeft(
      (installTotalBytes - installReceivedBytes) / (transferred / elapsedSeconds),
    );
  }, [installing, installReceivedBytes, installTotalBytes]);
  const patch = (p: Partial<AiConfig>) => {
    setPendingCompleteConfig(null);
    setReadyConfig(null);
    setConfig((c) => ({ ...c, ...p }));
  };

  const goNext = () => setStepIndex((i) => Math.min(i + 1, steps.length - 1));
  // Installing and the ready summary are one stage, so Back leaves both.
  const goBack = () =>
    setStepIndex((i) => (i > modelStepIndex ? modelStepIndex : Math.max(i - 1, 0)));
  const legalReady = legalConsent;

  React.useEffect(() => {
    if (legalAccepted) {
      setLegalConsent(true);
    }
  }, [legalAccepted]);

  const openPolicy = (event: React.MouseEvent<HTMLAnchorElement>, url: string) => {
    event.preventDefault();
    onOpenExternal(url);
  };

  const updateKnownProfile = (part: Partial<ResearcherProfile>) => {
    const displayName = (part.displayName ?? config.profile.displayName).trim();
    const nextProfile: ResearcherProfile = {
      ...config.profile,
      ...part,
      mode: displayName ? "orcid" : "anonymous",
      displayName,
      includeInContext: Boolean(displayName),
    };
    patch({
      profile: nextProfile,
      userName: nextProfile.displayName,
      access: {
        ...config.access,
        researcherProfile: Boolean(displayName),
      },
    });
  };

  const [about, setAbout] = React.useState<AboutYou>(nobodyYet);
  /** For answers that come later: the rest may have changed meanwhile. */
  const patchProfile = (part: Partial<ResearcherProfile>) => {
    setPendingCompleteConfig(null);
    setReadyConfig(null);
    setConfig((c) => ({ ...c, profile: { ...c.profile, ...part } }));
  };
  /** What the profile said before someone was chosen here. */
  const profileBefore = () => {
    if (!about.person) return {};
    const { orcidId, papers, papersFetchedAt } = initialConfig.profile;
    return { orcidId, papers, papersFetchedAt };
  };

  const updateProfileName = (part: Partial<ProfileNameParts>) => {
    const before = profileBefore();
    setAbout(forgetPerson);
    setProfileNameParts((current) => {
      const next = { ...current, ...part };
      updateKnownProfile({ ...before, displayName: displayNameFromParts(next) });
      return next;
    });
  };

  const [pictureProblem, setPictureProblem] = React.useState("");
  // Who accepted the terms before has met LatexDo already.
  const [firstTime] = React.useState(!legalAccepted);
  const [greeting, setGreeting] = React.useState(firstTime);

  /** No name and no picture: others see a guest. */
  const stayAnonymous = () => {
    setProfileNameParts({ firstName: "", lastName: "" });
    updateKnownProfile({ ...profileBefore(), displayName: "", picture: undefined });
    setAbout(forgetPerson);
    setPictureProblem("");
    goNext();
  };

  const continueFromIntro = () => {
    if (!legalReady) return;
    if (!legalAccepted) {
      onAcceptLegal?.();
    }
    goNext();
  };

  const selectProvider = (provider: AiProvider) => {
    if (provider === "cloud") {
      patch({
        provider,
        selection: {
          mode: "custom",
          custom: {
            kind: "cloud",
            providerId: config.cloud.providerId,
            model: config.cloud.model,
            baseUrl: config.cloud.baseUrl,
            credentialId: `credential-${config.cloud.providerId}-primary`,
          },
        },
      });
    } else if (provider === "ollama") {
      patch({
        provider,
        selection: {
          mode: "custom",
          custom: {
            kind: "ollama",
            baseUrl: config.ollamaBaseUrl,
            model: config.ollamaModel,
          },
        },
      });
    } else if (provider === "off") {
      patch({ provider, selection: { mode: "off" } });
    } else {
      patch({ provider });
    }
    setDownloaded(false);
    setDownloadError("");
  };

  const tierAvailability = (tier: LatexDoAiTierDefinition): TierAvailability => {
    if (!isDesktop) {
      return {
        state: "unsupported",
        reason: "Local AI requires the LatexDo desktop app.",
      };
    }
    if (systemCapabilities) return fastTierAvailability(tier, systemCapabilities);
    if (systemCapabilitiesState === "loading") {
      return {
        state: "unsupported",
        reason: "Checking this machine's memory and storage.",
      };
    }
    return {
      state: "unsupported",
      reason: "LatexDo could not check this machine's memory and storage.",
    };
  };

  const tierRunAvailability = (tier: LatexDoAiTierDefinition): TierAvailability => {
    if (!isDesktop) {
      return {
        state: "unsupported",
        reason: "Local AI requires the LatexDo desktop app.",
      };
    }
    if (systemCapabilities) {
      return fastTierRuntimeAvailability(tier, systemCapabilities);
    }
    if (systemCapabilitiesState === "loading") {
      return {
        state: "unsupported",
        reason: "Checking this machine's memory.",
      };
    }
    return {
      state: "unsupported",
      reason: "LatexDo could not check this machine's memory.",
    };
  };

  const selectTier = (tier: LatexDoAiTierDefinition) => {
    const tierInstalled =
      config.provider === "local" &&
      config.modelId === tier.runtime.modelId &&
      (downloaded || config.modelDownloaded);
    const availability = tierInstalled
      ? tierRunAvailability(tier)
      : tierAvailability(tier);
    if (availability.state !== "available") {
      setDownloadError(availabilityLabel(availability));
      return;
    }
    patch({
      provider: "local",
      selection: { mode: "latexdo", tier: tier.id },
      modelId: tier.runtime.modelId,
      modelDownloaded: tierInstalled,
    });
    setDownloaded(tierInstalled);
    setDownloadError("");
  };

  const selectGguf = () => {
    const modelId = importedManifest ? importedModelId(importedManifest.fileName) : "";
    patch({
      provider: "local",
      selection: { mode: "custom", custom: { kind: "gguf", modelId } },
      modelId,
      modelDownloaded:
        Boolean(importedManifest) &&
        importedManifest?.compatibility.state !== "memory-pressure" &&
        importedManifest?.compatibility.state !== "unsupported",
    });
    setDownloaded(false);
  };

  const refreshOllamaModels = async () => {
    if (!isDesktop) {
      setOllamaModels([]);
      setOllamaMessage("Ollama requires the LatexDo desktop app.");
      return;
    }
    setOllamaLoading(true);
    setOllamaMessage("");
    const result = await detectOllama(config.ollamaBaseUrl);
    setOllamaLoading(false);
    if (!result.available) {
      setOllamaModels([]);
      setOllamaMessage("Ollama is not reachable at this base URL.");
      return;
    }
    setOllamaModels(result.models);
    setOllamaMessage(
      result.models.length
        ? `Found ${result.models.length} model(s).`
        : "No models found.",
    );
  };

  const importGguf = async () => {
    if (!isDesktop) {
      setDownloadError("GGUF model import requires the LatexDo desktop app.");
      return;
    }
    setImporting(true);
    setDownloadError("");
    try {
      const manifest = await importModel();
      if (!manifest) return;
      setImportedManifest(manifest);
      onImportedModel?.(manifest);
      patch({
        provider: "local",
        selection: {
          mode: "custom",
          custom: { kind: "gguf", modelId: importedModelId(manifest.fileName) },
        },
        modelId: importedModelId(manifest.fileName),
        modelDownloaded:
          manifest.compatibility.state === "compatible" ||
          manifest.compatibility.state === "unknown",
      });
      setDownloaded(
        manifest.compatibility.state === "compatible" ||
          manifest.compatibility.state === "unknown",
      );
    } catch (error) {
      setDownloadError(error instanceof Error ? error.message : String(error));
    } finally {
      setImporting(false);
    }
  };

  const finalConfigForInstall = (source: AiConfig): AiConfig => ({
    ...source,
    setupComplete: true,
    modelDownloaded:
      source.provider === "local" ? downloaded || source.modelDownloaded : false,
  });

  const tierForConfig = (source: AiConfig): LatexDoAiTierDefinition | null => {
    const selection = source.selection;
    if (source.provider !== "local" || selection.mode !== "latexdo") {
      return null;
    }
    return (
      latexDoAiTiers.find((tier) => tier.id === selection.tier) ?? latexDoAiTiers[1]
    );
  };

  const downloadAiModel = async (tier: LatexDoAiTierDefinition) => {
    setProgress({ received: 0, total: null });
    const capabilities =
      systemCapabilities ?? (await onRefreshSystemCapabilities?.()) ?? null;
    if (capabilities) {
      const availability = fastTierAvailability(tier, capabilities);
      if (availability.state !== "available") {
        throw new Error(availabilityLabel(availability));
      }
    }
    if (cancelledRef.current.has("ai")) throw new Error("Cancelled.");
    const unsub = subscribeDownload((p) => {
      if (p.modelId !== tier.runtime.modelId || cancelledRef.current.has("ai")) return;
      // Checking the file and finishing carry no byte counts.
      if (p.error || p.done || p.stage === "verifying") return;
      setProgress({ received: p.receivedBytes, total: p.totalBytes });
      setInstallPart("ai", p.receivedBytes, p.totalBytes ?? partBytesRef.current.ai);
    });
    try {
      const result = await downloadModel(tier.id);
      if (!result.ok) throw new Error(result.error ?? "Model download failed.");
    } finally {
      unsub();
    }
    setDownloaded(true);
  };

  const installSpeech = async () => {
    setSpeechInstallProgress(initialSpeechInstallProgress());
    const unsub = subscribeSpeechInstall((speechProgress) => {
      if (speechProgress.error || cancelledRef.current.has("speech")) return;
      setSpeechInstallProgress(speechProgress);
      if (partBytesRef.current.speech > 0) {
        setInstallPart(
          "speech",
          speechProgress.receivedBytes,
          partBytesRef.current.speech,
        );
      }
    });
    try {
      const result = await installSpeechRuntime();
      if (!result.ok) throw new Error(result.error ?? "Speech support install failed.");
    } finally {
      unsub();
    }
  };

  const installTex = async () => {
    setTexInstallProgress(null);
    const unsub = subscribeTexInstall((texProgress) => {
      if (cancelledRef.current.has("tex")) return;
      setTexInstallProgress(texProgress);
      setInstallPart("tex", texProgress.receivedBytes, partBytesRef.current.tex);
    });
    try {
      const result = await installTexRuntime();
      if (!result.ok) throw new Error(result.error ?? "PDF builder install failed.");
    } finally {
      unsub();
    }
    setTexSetupState("installed");
  };

  /** Shows the summary once nothing is left to download, retry or skip. */
  const completeInstall = () => {
    const source = installConfigRef.current;
    const states = partsRef.current;
    const settled = installParts.every((part) =>
      ["ready", "none", "skipped"].includes(states[part]),
    );
    if (!source || !settled) return;
    const tier = tierForConfig(source);
    let completed = source;
    if (tier && states.ai === "ready") {
      completed = {
        ...source,
        provider: "local",
        selection: { mode: "latexdo", tier: tier.id },
        modelId: tier.runtime.modelId,
        modelDownloaded: true,
      };
      setConfig(completed);
    } else if (tier) {
      // Without its model the assistant could not answer: it stays off until
      // the model is downloaded.
      completed = {
        ...source,
        provider: "off",
        selection: { mode: "off" },
        modelDownloaded: false,
      };
    } else if (source.provider !== "local") {
      completed = { ...source, modelDownloaded: false };
    }
    setReadyConfig(completed);
    setStepIndex(readyStepIndex);
  };

  /** Checks what this computer has, so the bar covers only real downloads. */
  const checkInstalledParts = async () => {
    const [speechStatus, texStatus] = isDesktop
      ? await Promise.all([
          getSpeechRuntimeStatus().catch(() => null),
          getTexRuntimeStatus().catch(() => null),
        ])
      : [null, null];
    if (speechStatus && !speechStatus.installed) {
      partBytesRef.current.speech = speechStatus.downloadBytes ?? 0;
    } else if (speechStatus && partsRef.current.speech === "skipped") {
      setPart("speech", "ready");
    }
    if (texStatus && !texStatus.installed && texStatus.supported !== false) {
      partBytesRef.current.tex = texStatus.downloadBytes ?? 0;
    } else if (texStatus?.installed) {
      setTexSetupState((current) => (current === "installed" ? current : "present"));
      setPart("tex", "ready");
    } else {
      setTexSetupState(texStatus ? "unsupported" : "browser");
      setPart("tex", "none");
    }
    for (const part of installParts) {
      setInstallPart(
        part,
        0,
        partsRef.current[part] === "queued" ? partBytesRef.current[part] : 0,
      );
    }
  };

  /** Downloads whatever is queued, one after the other. */
  const runInstallQueue = async (check = false) => {
    if (queueRunningRef.current) return;
    queueRunningRef.current = true;
    setInstalling(true);
    try {
      if (check) await checkInstalledParts();
      for (;;) {
        const part = installParts.find((item) => partsRef.current[item] === "queued");
        if (!part) break;
        cancelledRef.current.delete(part);
        setPart(part, "running");
        try {
          const tier =
            installConfigRef.current && tierForConfig(installConfigRef.current);
          if (part === "ai" && tier) await downloadAiModel(tier);
          else if (part === "speech") await installSpeech();
          else if (part === "tex") await installTex();
          // Even when cancelled: it had already finished.
          setPart(part, "ready");
          setInstallPart(part, partBytesRef.current[part], partBytesRef.current[part]);
        } catch (error) {
          // Cancelled: it is already shown as skipped, or waiting to start again.
          if (cancelledRef.current.has(part)) continue;
          const message = messageFromError(error, "Setup install failed.");
          setPart(part, "failed", message);
          if (part === "ai") setDownloadError(message);
        }
      }
    } finally {
      queueRunningRef.current = false;
      setInstalling(false);
    }
    completeInstall();
  };

  /** "Skip setup" was the last choice, so going back may still install parts. */
  const setupSkippedRef = React.useRef(false);

  const startInstall = (nextConfig: AiConfig, download = true) => {
    const tier = tierForConfig(nextConfig);
    const modelReady =
      tier &&
      nextConfig.modelId === tier.runtime.modelId &&
      (downloaded || nextConfig.modelDownloaded);
    installConfigRef.current = nextConfig;
    setPendingCompleteConfig(nextConfig);
    setReadyConfig(null);
    setDownloadError("");
    setProgress({ received: 0, total: null });
    setInstallBytes(emptyInstallBytes);
    partBytesRef.current = {
      ai: tier && !modelReady ? tier.runtime.downloadBytes : 0,
      speech: 0,
      tex: 0,
    };
    setPart("ai", !tier ? "none" : modelReady ? "ready" : "queued");
    // Back and Continue again: what was skipped or installed stays that way.
    for (const part of ["speech", "tex"] as const) {
      if (!isDesktop) setPart(part, "none");
      else if (partsRef.current[part] === "failed" || setupSkippedRef.current) {
        setPart(part, "queued");
      }
    }
    setupSkippedRef.current = !download;
    if (!download) {
      for (const part of installParts) {
        if (partsRef.current[part] === "queued") setPart(part, "skipped");
      }
    }
    setStepIndex(installStepIndex);
    void runInstallQueue(true);
  };

  const skipPart = (part: InstallPart) => {
    const state = partsRef.current[part];
    if (!["queued", "running", "failed"].includes(state)) return;
    setPart(part, "skipped");
    setInstallPart(part, 0, 0);
    installSamplesRef.current = [];
    if (state === "running") {
      cancelledRef.current.add(part);
      const cancel = {
        ai: () => {
          const tier =
            installConfigRef.current && tierForConfig(installConfigRef.current);
          return tier ? cancelModelDownload(tier.id) : Promise.resolve();
        },
        speech: cancelSpeechInstall,
        tex: cancelTexInstall,
      }[part];
      void cancel().catch(() => undefined);
    } else if (!queueRunningRef.current) {
      completeInstall();
    }
  };

  const retryParts = (wanted: InstallPart[]) => {
    for (const part of wanted) {
      if (!["skipped", "failed"].includes(partsRef.current[part])) continue;
      setPart(part, "queued");
      setInstallPart(part, 0, partBytesRef.current[part]);
      installSamplesRef.current = [];
    }
    setDownloadError("");
    setReadyConfig(null);
    setStepIndex(installStepIndex);
    void runInstallQueue();
  };

  const finish = () => {
    const nextConfig = finalConfigForInstall(config);
    startInstall(nextConfig);
  };

  // Downloads nothing. Each part can still be downloaded from the last screen,
  // or later where it is needed.
  const skipSetup = () => {
    // Local models need the desktop app, so elsewhere there is none to offer.
    const source: AiConfig =
      !isDesktop && config.provider === "local"
        ? { ...config, provider: "off", selection: { mode: "off" } }
        : config;
    startInstall(finalConfigForInstall(source), false);
  };

  const failedParts = installParts.filter((part) => parts[part] === "failed");

  const completeReady = () => {
    keepTopics(about);
    onComplete(readyConfig ?? pendingCompleteConfig ?? finalConfigForInstall(config));
  };

  const selectedTierId =
    config.provider === "local" && config.selection.mode === "latexdo"
      ? config.selection.tier
      : null;
  const latexDoTierSelected = selectedTierId !== null;
  const selectedTier = selectedTierId
    ? (latexDoAiTiers.find((tier) => tier.id === selectedTierId) ?? latexDoAiTiers[1])
    : latexDoAiTiers[1];
  const selectedTierInstalled =
    config.provider === "local" &&
    config.modelId === selectedTier.runtime.modelId &&
    (downloaded || config.modelDownloaded);
  const selectedTierAvailability = selectedTierInstalled
    ? tierRunAvailability(selectedTier)
    : tierAvailability(selectedTier);
  const [modelDetailsOpen, setModelDetailsOpen] = React.useState(false);
  // The settings of a provider choice open under the list; bring them into view.
  const revealChoicePanel = React.useCallback((panel: HTMLDivElement | null) => {
    panel?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }, []);
  const customProvider =
    config.provider === "ollama"
      ? "ollama"
      : config.provider === "local" && config.selection.mode === "custom"
        ? "gguf"
        : config.provider === "off"
          ? "off"
          : "cloud";
  // "Yes, on this computer" installs the model that suits this computer, so a
  // newcomer never has to compare tiers: the one already installed, else the
  // recommended one, else the light one when the recommended does not fit.
  const tierInstalledHere = (tier: LatexDoAiTierDefinition) =>
    config.provider === "local" &&
    config.modelId === tier.runtime.modelId &&
    (downloaded || config.modelDownloaded);
  const tierFitsHere = (tier: LatexDoAiTierDefinition) =>
    (tierInstalledHere(tier) ? tierRunAvailability(tier) : tierAvailability(tier))
      .state === "available";
  const recommendedTier =
    latexDoAiTiers.find((tier) => tier.id === "latexdo-ai-plus") ?? latexDoAiTiers[0];
  const bestTier =
    latexDoAiTiers.find((tier) => tierInstalledHere(tier) && tierFitsHere(tier)) ??
    [recommendedTier, latexDoAiTiers.find((tier) => tier.id === "latexdo-ai")].find(
      (tier): tier is LatexDoAiTierDefinition => Boolean(tier && tierFitsHere(tier)),
    ) ??
    null;
  const localTier =
    config.selection.mode === "latexdo" && tierFitsHere(selectedTier)
      ? selectedTier
      : bestTier;
  // A recommended model that does not fit is swapped for the one that does,
  // so "Yes, on this computer" always means something that will install.
  const swapToTier =
    step === "model" &&
    config.selection.mode === "latexdo" &&
    !tierFitsHere(selectedTier) &&
    bestTier &&
    bestTier.id !== selectedTier.id
      ? bestTier
      : null;
  React.useEffect(() => {
    if (swapToTier) selectTier(swapToTier);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [swapToTier?.id]);
  // Free memory changes as other apps open and close. While the person picks a
  // model, check again every few seconds and whenever they come back to this
  // window, so a model unlocks as soon as it fits.
  const refreshCapabilitiesRef = React.useRef(onRefreshSystemCapabilities);
  refreshCapabilitiesRef.current = onRefreshSystemCapabilities;
  React.useEffect(() => {
    if (step !== "model" || !isDesktop) return;
    const refresh = () => void refreshCapabilitiesRef.current?.();
    const timer = window.setInterval(refresh, capabilityRecheckMs);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [step, isDesktop]);
  const localChoiceNote = !isDesktop ? (
    "Needs the LatexDo desktop app."
  ) : !systemCapabilities && systemCapabilitiesState === "loading" ? (
    "Checking this computer…"
  ) : !localTier ? (
    availabilityLabel(tierAvailability(recommendedTier))
  ) : tierInstalledHere(localTier) ? (
    <>
      <Check aria-hidden="true" /> Installed
    </>
  ) : (
    <>
      <Download aria-hidden="true" /> {formatBytes(localTier.runtime.downloadBytes)}
    </>
  );
  const [moreOptionsOpen, setMoreOptionsOpen] = React.useState(
    () =>
      config.provider === "ollama" ||
      (config.provider === "local" && config.selection.mode === "custom"),
  );
  // They are models for this computer. Where none of ours fits, its card cannot be
  // chosen, and Ollama or a model file must still be within reach.
  const onThisComputer = config.provider === "local" || config.provider === "ollama";
  const computerChosen =
    onThisComputer && (config.selection.mode !== "latexdo" || Boolean(localTier));
  const showMoreOptions = onThisComputer || (isDesktop && !localTier);
  const importedCompatibility = importedManifest?.compatibility ?? null;
  const canContinueFromModel = latexDoTierSelected
    ? selectedTierAvailability.state === "available"
    : config.provider === "cloud"
      ? config.cloud.credentialConfigured
      : config.provider === "ollama"
        ? isDesktop && config.ollamaModel.trim().length > 0
        : config.provider === "local"
          ? isDesktop &&
            (downloaded || config.modelDownloaded) &&
            (!importedCompatibility ||
              importedCompatibility.state === "compatible" ||
              importedCompatibility.state === "unknown")
          : true;
  const installConfig = pendingCompleteConfig ?? readyConfig;
  const installTier = installConfig ? tierForConfig(installConfig) : null;
  const installAiPercent = progress.total
    ? Math.min(100, Math.round((progress.received / progress.total) * 100))
    : null;
  const speechInstallPercent = speechInstallProgress.totalBytes
    ? Math.min(
        100,
        Math.round(
          (speechInstallProgress.receivedBytes / speechInstallProgress.totalBytes) *
            100,
        ),
      )
    : null;
  const texInstallPercent = texInstallProgress?.totalBytes
    ? Math.min(
        100,
        Math.round(
          (texInstallProgress.receivedBytes / texInstallProgress.totalBytes) * 100,
        ),
      )
    : null;
  const installAiTitle = installTier
    ? installTier.name
    : installConfig?.provider === "cloud"
      ? "Cloud AI provider"
      : installConfig?.provider === "ollama"
        ? "Ollama model"
        : installConfig?.provider === "local"
          ? "Imported local model"
          : "AI assistant";
  const installAiStatus = installTier
    ? parts.ai === "ready"
      ? "Local AI model is ready."
      : parts.ai === "running"
        ? "Downloading the selected local AI model."
        : parts.ai === "skipped"
          ? "Skipped, so the assistant is off. You can download it later in AI settings."
          : "Selected local AI model will download here."
    : installConfig?.provider === "cloud"
      ? "No local AI download needed. Your configured provider will be used."
      : installConfig?.provider === "ollama"
        ? "No LatexDo model download needed. LatexDo will use your Ollama model."
        : installConfig?.provider === "local"
          ? "No LatexDo model download needed. Your imported GGUF model is selected."
          : "AI is turned off.";
  const speechInstallStatus = !isDesktop
    ? "No local speech download is needed in the browser build."
    : parts.speech === "ready"
      ? "Local speech support is ready"
      : parts.speech === "skipped"
        ? "Skipped. You can install it later in Voice settings."
        : parts.speech === "running"
          ? speechInstallMessage(speechInstallProgress)
          : "Turns what you say into text, on this computer.";
  const texInstallStatus =
    parts.tex === "skipped"
      ? "Skipped. LatexDo offers it again when you build a PDF."
      : texSetupState === "present"
        ? "Already installed on this computer."
        : texSetupState === "installed"
          ? "PDF builder is ready."
          : texSetupState === "unsupported"
            ? "Automatic install is not available on this system. Install TeX Live with latexmk."
            : texSetupState === "browser"
              ? "PDF building runs in the desktop app."
              : (texInstallProgress?.message ??
                `${productName} checks this computer and installs it if missing.`);
  const installPercent =
    installTotalBytes > 0
      ? Math.min(100, Math.round((installReceivedBytes / installTotalBytes) * 100))
      : installing
        ? null
        : 100;
  const installTimeLabel = !installing
    ? installFailed
      ? "Some downloads did not finish"
      : "Ready"
    : installTotalBytes > 0 && installReceivedBytes < installTotalBytes
      ? installSecondsLeft === null
        ? "Estimating time left…"
        : formatTimeLeft(installSecondsLeft)
      : "Finishing installation…";

  return (
    <div className={`ai-wizard-overlay ${firstTime ? "first-time" : ""}`}>
      {greeting ? (
        <HelloScreen productName={productName} onStart={() => setGreeting(false)} />
      ) : (
        <div
          className="ai-wizard"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ai-wizard-title"
        >
          <div className="ai-wizard-top">
            <div className="ai-wizard-brand sr-only">
              <span>{productSetupName}</span>
            </div>
            <ol className="ai-wizard-steps" aria-label="Setup progress">
              {stageLabels.map((label, i) => {
                const stageIndex = Math.min(stepIndex, stageLabels.length - 1);
                return (
                  <li
                    key={label}
                    className={
                      i === stageIndex ? "active" : i < stageIndex ? "done" : ""
                    }
                    aria-current={i === stageIndex ? "step" : undefined}
                  >
                    <span className="ai-wizard-step-dot">
                      {i < stageIndex ? <Check size={12} /> : i + 1}
                    </span>
                    <span className="ai-wizard-step-label">{label}</span>
                  </li>
                );
              })}
            </ol>
            {step === "accessibility" ||
            step === "name" ||
            step === "theme" ||
            step === "sky" ? (
              <button
                type="button"
                className="setup-link setup-skip"
                onClick={skipSetup}
                disabled={setupBusy}
                aria-label="Skip setup"
                title="Nothing is downloaded. You can add the assistant, dictation and PDF builder later."
              >
                Skip
              </button>
            ) : null}
          </div>

          <div className="ai-wizard-main">
            <div className={`ai-wizard-body step-${step}`}>
              {step === "welcome" && (
                <div className="ai-wizard-section setup-intro-section">
                  <AppIcon className="setup-hello-icon" />
                  <h2 id="ai-wizard-title">Welcome to {productName}</h2>
                  <label className="setup-legal-check">
                    <input
                      type="checkbox"
                      checked={legalConsent}
                      onChange={(event) => setLegalConsent(event.target.checked)}
                      aria-label="Accept Terms of Use and Privacy Policy"
                    />
                    <span>
                      I accept the{" "}
                      <a
                        href={legalTermsUrl}
                        target="_blank"
                        rel="noreferrer"
                        onClick={(event) => openPolicy(event, legalTermsUrl)}
                      >
                        Terms of Use
                      </a>{" "}
                      and{" "}
                      <a
                        href={legalPrivacyUrl}
                        target="_blank"
                        rel="noreferrer"
                        onClick={(event) => openPolicy(event, legalPrivacyUrl)}
                      >
                        Privacy Policy
                      </a>
                      .
                    </span>
                  </label>
                </div>
              )}

              {step === "accessibility" && (
                <SetupAccessibilityStep
                  settings={accessibility}
                  onChange={onAccessibilityChange}
                />
              )}

              {step === "name" && (
                <div className="ai-wizard-section setup-personalize setup-name">
                  <ProfilePicturePicker
                    profile={{
                      ...config.profile,
                      displayName: displayNameFromParts(profileNameParts),
                    }}
                    onPick={(picture) => updateKnownProfile({ picture })}
                    onProblem={setPictureProblem}
                  />
                  <h2 id="ai-wizard-title">What is your name?</h2>
                  {pictureProblem ? (
                    <p className="ai-wizard-lead" role="alert">
                      {pictureProblem}
                    </p>
                  ) : (
                    <p className="ai-wizard-lead">
                      People you share a paper with will see it.
                    </p>
                  )}
                  <div className="setup-name-fields">
                    <label>
                      <span>First name</span>
                      <input
                        autoFocus
                        autoComplete="given-name"
                        placeholder="Ada"
                        value={profileNameParts.firstName}
                        maxLength={60}
                        onChange={(event) =>
                          updateProfileName({ firstName: event.target.value })
                        }
                        onKeyDown={(event) => event.key === "Enter" && goNext()}
                      />
                    </label>
                    <label>
                      <span>Last name</span>
                      <input
                        autoComplete="family-name"
                        placeholder="Lovelace"
                        value={profileNameParts.lastName}
                        maxLength={80}
                        onChange={(event) =>
                          updateProfileName({ lastName: event.target.value })
                        }
                        onKeyDown={(event) => event.key === "Enter" && goNext()}
                      />
                    </label>
                  </div>
                  <SetupTopics
                    key={displayNameFromParts(profileNameParts)}
                    name={displayNameFromParts(profileNameParts)}
                    about={about}
                    onChange={setAbout}
                    onPerson={({ orcid }) =>
                      patchProfile({ orcidId: orcid, papers: [], papersFetchedAt: 0 })
                    }
                    onPapers={(papers) =>
                      patchProfile({
                        papers: papers.slice(0, 200).map(({ title, year, doi }) => ({
                          title,
                          ...(year ? { year: String(year) } : {}),
                          ...(doi ? { doi } : {}),
                        })),
                        papersFetchedAt: Date.now(),
                      })
                    }
                  />
                  <button type="button" className="setup-link" onClick={stayAnonymous}>
                    Stay anonymous
                  </button>
                </div>
              )}

              {step === "theme" && (
                <div className="ai-wizard-section setup-personalize">
                  <h2 id="ai-wizard-title">Choose your theme</h2>
                  <p className="ai-wizard-lead">You can change it later in Settings.</p>
                  <ThemePicker
                    colorTheme={colorTheme}
                    appearance={appearance}
                    onChoose={onApplyTheme}
                    colors={colors}
                    onColors={onColors}
                  />
                </div>
              )}

              {step === "sky" && <SetupSky dark={appearance === "dark"} />}

              {step === "model" && (
                <div className="ai-wizard-section ai-wizard-model-step">
                  <span className="setup-icon" aria-hidden="true">
                    <Sparkles size="1em" strokeWidth={1.4} />
                  </span>
                  <h2 id="ai-wizard-title">Want an AI assistant?</h2>
                  <ul className="setup-gains">
                    <li>
                      <Wrench aria-hidden="true" /> Fix errors
                    </li>
                    <li>
                      <PenLine aria-hidden="true" /> Write better
                    </li>
                    <li>
                      <Quote aria-hidden="true" /> Find citations
                    </li>
                  </ul>

                  {isDesktop &&
                  systemCapabilitiesState === "loading" &&
                  !systemCapabilities ? (
                    <div
                      className="ai-wizard-resource-scan"
                      role="status"
                      aria-label="Detecting machine resources"
                    >
                      <div className="ai-wizard-resource-scan-head">
                        <Cpu size={15} />
                        <strong>Detecting this machine</strong>
                        <span>RAM, storage, and local AI runtime</span>
                      </div>
                      <div className="ai-wizard-resource-grid" aria-hidden="true">
                        {["RAM", "Storage", "Runtime"].map((label, index) => (
                          <div
                            key={label}
                            className="ai-wizard-resource-tile"
                            style={
                              {
                                "--scan-delay": `${index * 140}ms`,
                              } as React.CSSProperties
                            }
                          >
                            <span>{label}</span>
                            <div className="ai-wizard-resource-track" />
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  <div
                    className="ai-choice-list simple"
                    role="radiogroup"
                    aria-label="Assistant"
                  >
                    <button
                      type="button"
                      role="radio"
                      aria-checked={computerChosen}
                      aria-label="Choose an assistant on this computer"
                      className={`ai-choice ${computerChosen ? "selected" : ""}`}
                      disabled={!localTier}
                      onClick={() => {
                        if (localTier) selectTier(localTier);
                      }}
                    >
                      <span className="ai-choice-radio" aria-hidden="true" />
                      <span className="ai-choice-body">
                        <span className="ai-choice-picture" aria-hidden="true">
                          <Laptop size="1em" strokeWidth={1.4} />
                        </span>
                        <span className="ai-choice-title">On this computer</span>
                        <span className="ai-choice-desc">Free and private</span>
                        <span
                          className={bestTier ? "ai-choice-meta" : "ai-choice-warning"}
                        >
                          {localChoiceNote}
                        </span>
                        <span className="ai-choice-badge">Recommended</span>
                      </span>
                    </button>

                    <button
                      type="button"
                      role="radio"
                      aria-checked={config.provider === "cloud"}
                      aria-label="Choose an AI provider"
                      className={`ai-choice ${config.provider === "cloud" ? "selected" : ""}`}
                      onClick={() => {
                        if (config.provider !== "cloud") selectProvider("cloud");
                      }}
                    >
                      <span className="ai-choice-radio" aria-hidden="true" />
                      <span className="ai-choice-body">
                        <span className="ai-choice-picture" aria-hidden="true">
                          <KeyRound size="1em" strokeWidth={1.4} />
                        </span>
                        <span className="ai-choice-title">My API key</span>
                        <span className="ai-choice-desc">
                          Text goes to your provider
                        </span>
                      </span>
                    </button>

                    <button
                      type="button"
                      role="radio"
                      aria-checked={config.provider === "off"}
                      aria-label="Choose no assistant"
                      className={`ai-choice ${config.provider === "off" ? "selected" : ""}`}
                      onClick={() => selectProvider("off")}
                    >
                      <span className="ai-choice-radio" aria-hidden="true" />
                      <span className="ai-choice-body">
                        <span className="ai-choice-picture" aria-hidden="true">
                          <Clock size="1em" strokeWidth={1.4} />
                        </span>
                        <span className="ai-choice-title">Not now</span>
                        <span className="ai-choice-desc">Add it later</span>
                      </span>
                    </button>
                  </div>

                  {config.provider === "cloud" ? (
                    <div className="ai-choice-panel plain" ref={revealChoicePanel}>
                      <CloudProviderForm
                        cloud={config.cloud}
                        onChange={(cloud) =>
                          patch({
                            cloud,
                            provider: "cloud",
                            selection: {
                              mode: "custom",
                              custom: {
                                kind: "cloud",
                                providerId: cloud.providerId,
                                model: cloud.model,
                                baseUrl: cloud.baseUrl,
                                credentialId: `credential-${cloud.providerId}-primary`,
                              },
                            },
                          })
                        }
                        onOpenExternal={onOpenExternal}
                      />
                    </div>
                  ) : null}

                  {showMoreOptions ? (
                    <div className="ai-wizard-more">
                      <button
                        type="button"
                        className="setup-link setup-details-button"
                        aria-expanded={moreOptionsOpen}
                        onClick={() => setMoreOptionsOpen((open) => !open)}
                      >
                        More options
                        <ChevronDown size={15} aria-hidden="true" />
                      </button>
                      {moreOptionsOpen ? (
                        <div className="ai-wizard-more-body">
                          <div
                            className="ai-choice-list"
                            role="radiogroup"
                            aria-label="Specific model"
                          >
                            {latexDoAiTiers.map((tier) => {
                              const TierIcon = tierIcons[tier.id] ?? Sparkles;
                              const tierInstalled =
                                config.provider === "local" &&
                                config.modelId === tier.runtime.modelId &&
                                (downloaded || config.modelDownloaded);
                              const availability = tierInstalled
                                ? tierRunAvailability(tier)
                                : tierAvailability(tier);
                              const available = availability.state === "available";
                              const selected =
                                config.selection.mode === "latexdo" &&
                                config.selection.tier === tier.id;
                              const guidance = tierUnlockGuidance(availability);
                              return (
                                <button
                                  key={tier.id}
                                  type="button"
                                  role="radio"
                                  aria-checked={selected}
                                  aria-label={`Choose ${tier.name}`}
                                  className={`ai-choice ${selected ? "selected" : ""}`}
                                  disabled={!available}
                                  onClick={() => selectTier(tier)}
                                >
                                  <span
                                    className="ai-choice-radio"
                                    aria-hidden="true"
                                  />
                                  <span className="ai-choice-body">
                                    <span className="ai-choice-title">
                                      <TierIcon aria-hidden="true" />
                                      {tier.name}
                                      {tier.id === "latexdo-ai-plus" ? (
                                        <span className="ai-choice-badge">
                                          Recommended
                                        </span>
                                      ) : null}
                                      {tierInstalled ? (
                                        <span className="ai-choice-badge installed">
                                          <Check size={11} /> Installed
                                        </span>
                                      ) : null}
                                    </span>
                                    <span className="ai-choice-meta">
                                      {tierInstalled ? null : (
                                        <>
                                          <Download aria-hidden="true" />{" "}
                                          {formatBytes(tier.runtime.downloadBytes)}{" "}
                                          ·{" "}
                                        </>
                                      )}
                                      <MemoryStick aria-hidden="true" />{" "}
                                      {formatRam(tier.requirements.minSystemRamBytes)}{" "}
                                      RAM
                                    </span>
                                    {!available && isDesktop ? (
                                      <span className="ai-choice-warning">
                                        {availabilityLabel(availability)}
                                      </span>
                                    ) : null}
                                    {guidance && isDesktop ? (
                                      <span className="ai-choice-guidance">
                                        <strong>{guidance.heading}</strong>{" "}
                                        {guidance.steps.join(" ")}
                                      </span>
                                    ) : null}
                                    {selected && downloadError ? (
                                      <span className="ai-choice-warning">
                                        {downloadError}
                                      </span>
                                    ) : null}
                                  </span>
                                </button>
                              );
                            })}

                            <button
                              type="button"
                              role="radio"
                              aria-checked={
                                customProvider === "ollama" || customProvider === "gguf"
                              }
                              aria-label="Choose Ollama or a model file"
                              className={`ai-choice ${
                                customProvider === "ollama" || customProvider === "gguf"
                                  ? "selected"
                                  : ""
                              }`}
                              disabled={!isDesktop}
                              onClick={() => {
                                if (
                                  customProvider !== "ollama" &&
                                  customProvider !== "gguf"
                                ) {
                                  selectProvider("ollama");
                                }
                              }}
                            >
                              <span className="ai-choice-radio" aria-hidden="true" />
                              <span className="ai-choice-body">
                                <span className="ai-choice-title">
                                  <HardDrive aria-hidden="true" />
                                  Ollama or a model file
                                </span>
                                {!isDesktop ? (
                                  <span className="ai-choice-warning">
                                    Needs the LatexDo desktop app.
                                  </span>
                                ) : null}
                              </span>
                            </button>
                          </div>
                          {customProvider === "ollama" || customProvider === "gguf" ? (
                            <div className="ai-choice-panel" ref={revealChoicePanel}>
                              <div
                                className="ai-choice-segmented"
                                role="group"
                                aria-label="Source"
                              >
                                <button
                                  type="button"
                                  className={
                                    customProvider === "ollama" ? "active" : ""
                                  }
                                  aria-pressed={customProvider === "ollama"}
                                  onClick={() => selectProvider("ollama")}
                                >
                                  Ollama
                                </button>
                                <button
                                  type="button"
                                  className={customProvider === "gguf" ? "active" : ""}
                                  aria-pressed={customProvider === "gguf"}
                                  onClick={selectGguf}
                                >
                                  Model file (.gguf)
                                </button>
                              </div>

                              {customProvider === "ollama" ? (
                                <div className="ai-wizard-custom-group">
                                  <div className="cloud-form-rows">
                                    <label className="cloud-form-field">
                                      <span>Server</span>
                                      <input
                                        type="url"
                                        value={config.ollamaBaseUrl}
                                        onChange={(event) =>
                                          patch({
                                            ollamaBaseUrl: event.target.value,
                                            selection: {
                                              mode: "custom",
                                              custom: {
                                                kind: "ollama",
                                                baseUrl: event.target.value,
                                                model: config.ollamaModel,
                                              },
                                            },
                                          })
                                        }
                                      />
                                    </label>
                                    <label className="cloud-form-field">
                                      <span>Model</span>
                                      <select
                                        value={config.ollamaModel}
                                        onChange={(event) =>
                                          patch({
                                            ollamaModel: event.target.value,
                                            selection: {
                                              mode: "custom",
                                              custom: {
                                                kind: "ollama",
                                                baseUrl: config.ollamaBaseUrl,
                                                model: event.target.value,
                                              },
                                            },
                                          })
                                        }
                                      >
                                        <option value="">Select model</option>
                                        {config.ollamaModel &&
                                        !ollamaModels.includes(config.ollamaModel) ? (
                                          <option value={config.ollamaModel}>
                                            {config.ollamaModel}
                                          </option>
                                        ) : null}
                                        {ollamaModels.map((model) => (
                                          <option key={model} value={model}>
                                            {model}
                                          </option>
                                        ))}
                                      </select>
                                    </label>
                                  </div>
                                  <button
                                    type="button"
                                    className="setup-link"
                                    onClick={() => void refreshOllamaModels()}
                                    disabled={ollamaLoading}
                                  >
                                    {ollamaLoading ? (
                                      <>
                                        <Loader2 size={13} className="spin" />{" "}
                                        Refreshing
                                      </>
                                    ) : (
                                      <>
                                        <RefreshCw size={13} /> Refresh models
                                      </>
                                    )}
                                  </button>
                                  {ollamaMessage && (
                                    <span className="cloud-form-ok">
                                      {ollamaMessage}
                                    </span>
                                  )}
                                </div>
                              ) : (
                                <div className="ai-wizard-custom-group">
                                  <button
                                    type="button"
                                    className="ai-wizard-ghost"
                                    onClick={() => void importGguf()}
                                    disabled={importing}
                                  >
                                    {importing ? (
                                      <>
                                        <Loader2 size={13} className="spin" /> Importing
                                      </>
                                    ) : (
                                      <>
                                        <FileUp size={13} /> Import .gguf
                                      </>
                                    )}
                                  </button>
                                  {importedManifest ? (
                                    <div className="ai-wizard-imported-model">
                                      <strong>
                                        {labelForGgufFile(importedManifest.fileName)}
                                      </strong>
                                      <span>
                                        {formatBytes(importedManifest.fileSizeBytes)}
                                      </span>
                                      <span>
                                        {importedManifest.compatibility.state ===
                                        "compatible"
                                          ? "Compatible with this machine"
                                          : importedManifest.compatibility.state ===
                                              "memory-pressure"
                                            ? "Temporarily unavailable because of memory pressure"
                                            : importedManifest.compatibility.state ===
                                                "unsupported"
                                              ? "Not supported on this machine"
                                              : "Compatibility unknown"}
                                      </span>
                                    </div>
                                  ) : null}
                                </div>
                              )}
                              {downloadError ? (
                                <div className="ai-wizard-error">{downloadError}</div>
                              ) : null}
                            </div>
                          ) : null}

                          <details
                            className="ai-wizard-model-details"
                            open={modelDetailsOpen}
                          >
                            <summary
                              onClick={(event) => {
                                event.preventDefault();
                                setModelDetailsOpen((open) => !open);
                              }}
                            >
                              <GitCompareArrows size={14} />
                              <span>Compare what each LatexDo model can do</span>
                            </summary>
                            {modelDetailsOpen ? (
                              <div className="ai-wizard-compare">
                                <table className="ai-wizard-compare-table">
                                  <caption className="sr-only">
                                    What each LatexDo model can do
                                  </caption>
                                  <thead>
                                    <tr>
                                      <th scope="col">
                                        <span className="sr-only">Capability</span>
                                      </th>
                                      {latexDoAiTiers.map((tier) => (
                                        <th
                                          key={tier.id}
                                          scope="col"
                                          className={
                                            config.selection.mode === "latexdo" &&
                                            config.selection.tier === tier.id
                                              ? "ai-wizard-compare-selected"
                                              : ""
                                          }
                                        >
                                          <span className="ai-wizard-compare-tier">
                                            {tier.name.replace(/^LatexDo /, "")}
                                          </span>
                                        </th>
                                      ))}
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {tierCapabilityCatalog.map((capability) => (
                                      <tr key={capability.id}>
                                        <th scope="row" title={capability.detail}>
                                          <span>
                                            <CapabilityIcon id={capability.id} />
                                            {capability.label}
                                          </span>
                                        </th>
                                        {latexDoAiTiers.map((tier) => (
                                          <td
                                            key={tier.id}
                                            className={
                                              config.selection.mode === "latexdo" &&
                                              config.selection.tier === tier.id
                                                ? "ai-wizard-compare-selected"
                                                : ""
                                            }
                                          >
                                            {tier.capabilities.includes(
                                              capability.id,
                                            ) ? (
                                              <Check
                                                size={16}
                                                strokeWidth={2.4}
                                                className="ai-wizard-compare-yes"
                                                aria-label={`${tier.name}: included`}
                                              />
                                            ) : (
                                              <span
                                                className="ai-wizard-compare-no"
                                                role="img"
                                                aria-label={`${tier.name}: not included`}
                                              />
                                            )}
                                          </td>
                                        ))}
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            ) : null}
                          </details>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              )}

              {(step === "install" || step === "ready") && (
                <div className="ai-wizard-section ai-wizard-install-step">
                  <span className="setup-icon" aria-hidden="true">
                    {step === "ready" ? (
                      <CircleCheck size="1em" strokeWidth={1.4} />
                    ) : (
                      <Package size="1em" strokeWidth={1.4} />
                    )}
                  </span>
                  <h2 id="ai-wizard-title">
                    {step === "ready"
                      ? `${productName} is ready`
                      : "Getting things ready…"}
                  </h2>
                  {step === "ready" && (
                    <p className="ai-wizard-lead" role="status">
                      Happy writing!
                    </p>
                  )}
                  {step === "install" && !installFailed && (
                    <p className="ai-wizard-lead" role="status">
                      {parts.tex === "running"
                        ? "There is no TeX on this computer, so LatexDo is downloading it for you. TeX turns your papers into PDFs."
                        : parts.speech === "running"
                          ? "Downloading speech-to-text, so you can speak instead of type."
                          : parts.ai === "running"
                            ? "Downloading your assistant. It works on this computer."
                            : "Checking what this computer already has."}
                    </p>
                  )}
                  {step === "install" && (
                    <div
                      className="ai-wizard-install-overall"
                      role="status"
                      aria-live="polite"
                    >
                      <div
                        className={`ai-wizard-progress-bar ${
                          installPercent === null ? "indeterminate" : ""
                        }`}
                        role="progressbar"
                        aria-label="Setup progress"
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={installPercent ?? undefined}
                      >
                        <div
                          className="ai-wizard-progress-fill"
                          style={{ width: `${installPercent ?? 40}%` }}
                        />
                      </div>
                      <div className="ai-wizard-install-overall-meta">
                        <span>{installTimeLabel}</span>
                        {installPercent !== null ? (
                          <span>{installPercent}%</span>
                        ) : null}
                      </div>
                    </div>
                  )}
                  {!installFailed && (
                    <button
                      type="button"
                      className="setup-link setup-details-button"
                      aria-expanded={detailsShown}
                      onClick={() => setDetailsWanted((shown) => !shown)}
                    >
                      {detailsShown ? "Hide details" : "Show details"}
                      <ChevronDown size={15} aria-hidden="true" />
                    </button>
                  )}
                  {detailsShown && (
                    <div
                      className={`ai-wizard-install-panel ${installFailed ? "has-error" : ""}`}
                    >
                      <InstallRow
                        title={installAiTitle}
                        status={installAiStatus}
                        state={parts.ai}
                        noneLabel="Ready"
                        error={partErrors.ai}
                        percent={installAiPercent}
                        amount={
                          progress.total
                            ? `${formatBytes(progress.received)} / ${formatBytes(progress.total)}`
                            : `${formatBytes(progress.received)} received`
                        }
                        onSkip={() => skipPart("ai")}
                        onDownload={() => retryParts(["ai"])}
                      />
                      <InstallRow
                        title="Local speech-to-text"
                        status={speechInstallStatus}
                        state={parts.speech}
                        error={partErrors.speech}
                        percent={speechInstallPercent}
                        amount={
                          speechInstallProgress.totalBytes
                            ? `${formatBytes(speechInstallProgress.receivedBytes)} / ${formatBytes(speechInstallProgress.totalBytes)}`
                            : "Preparing download"
                        }
                        onSkip={() => skipPart("speech")}
                        onDownload={() => retryParts(["speech"])}
                      />
                      <InstallRow
                        title="PDF builder (TeX)"
                        status={texInstallStatus}
                        state={parts.tex}
                        error={partErrors.tex}
                        percent={texInstallPercent}
                        amount={
                          texInstallProgress?.totalBytes
                            ? `${formatBytes(texInstallProgress.receivedBytes)} / ${formatBytes(texInstallProgress.totalBytes)}`
                            : "Preparing download"
                        }
                        onSkip={() => skipPart("tex")}
                        onDownload={() => retryParts(["tex"])}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className={`ai-wizard-footer ${step === "ready" ? "is-last" : ""}`}>
              <div>
                {stepIndex > 0 &&
                  (step !== "install" || (installFailed && !installing)) && (
                    <button
                      className="setup-arrow"
                      onClick={goBack}
                      disabled={setupBusy}
                      aria-label="Back"
                    >
                      <ChevronLeft size={22} aria-hidden="true" />
                    </button>
                  )}
              </div>
              <div className="ai-wizard-footer-right">
                {step === "model" ? (
                  <>
                    <button
                      className="setup-arrow setup-next"
                      aria-label="Continue"
                      onClick={finish}
                      disabled={!canContinueFromModel || setupBusy}
                      title={
                        canContinueFromModel
                          ? ""
                          : "Choose an option first, or set up your API key."
                      }
                    >
                      <ChevronRight size={22} aria-hidden="true" />
                    </button>
                  </>
                ) : step === "install" ? (
                  installFailed && !installing ? (
                    <>
                      <button
                        className="ai-wizard-ghost"
                        onClick={() => failedParts.forEach(skipPart)}
                      >
                        Continue without
                      </button>
                      <button
                        className="ai-wizard-primary"
                        onClick={() => retryParts(failedParts)}
                      >
                        <RefreshCw size={13} /> Retry install
                      </button>
                    </>
                  ) : null
                ) : step === "ready" ? (
                  <button className="ai-wizard-primary" onClick={completeReady}>
                    Start Writing
                  </button>
                ) : (
                  <button
                    className="setup-arrow setup-next"
                    aria-label="Continue"
                    onClick={step === "welcome" ? continueFromIntro : goNext}
                    disabled={(step === "welcome" && !legalReady) || setupBusy}
                    title={
                      step === "welcome" && !legalReady
                        ? "Accept the Terms of Use and Privacy Policy to continue."
                        : ""
                    }
                  >
                    <ChevronRight size={22} aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
