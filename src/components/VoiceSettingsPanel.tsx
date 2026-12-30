// Voice dictation settings, shown in the AI tab of Settings.
//
// One plain choice first (on this computer, or OpenAI), then the few options
// people change. Running your own speech server is tucked under Advanced.
// Changes save as soon as a field is committed.

import React from "react";
import type { AiConfig } from "../features/ai/aiConfig";
import { createTranscriptCleanup } from "../features/voice/transcriptCleanup";
import { useVoiceSettings } from "../features/voice/useVoiceSettings";
import {
  formatDownloadSize,
  useLocalSpeechInstall,
} from "../features/voice/useLocalSpeechInstall";
import { Check, ChevronRight } from "lucide-react";
import {
  detectLocalTranscriptionServers,
  type LocalTranscriptionServer,
} from "../features/voice/localTranscriptionDetection";
import {
  defaultLocalTranscriptionBaseUrl,
  normalizeVoiceSettings,
  type VoiceSettings,
} from "../features/voice/voiceSettings";
import "./VoiceSettingsPanel.css";

interface VoiceSettingsPanelProps {
  settings: VoiceSettings;
  onSave(next: VoiceSettings): void;
  aiEnhancementAvailable?: boolean;
}

const cloudModels: Array<[string, string]> = [
  ["gpt-4o-transcribe", "gpt-4o-transcribe — most accurate"],
  ["gpt-4o-mini-transcribe", "gpt-4o-mini-transcribe — faster and cheaper"],
  ["gpt-transcribe", "gpt-transcribe"],
  ["whisper-1", "whisper-1"],
];

export const VoiceSettingsPanel: React.FC<VoiceSettingsPanelProps> = ({
  settings,
  onSave,
  aiEnhancementAvailable = true,
}) => {
  const [endpoint, setEndpoint] = React.useState(settings.sttBaseUrl);
  const [model, setModel] = React.useState(settings.transcriptionModel);
  const [detecting, setDetecting] = React.useState(false);
  const [detected, setDetected] = React.useState<LocalTranscriptionServer[] | null>(
    null,
  );

  React.useEffect(() => {
    setEndpoint(settings.sttBaseUrl);
    setModel(settings.transcriptionModel);
  }, [settings.sttBaseUrl, settings.transcriptionModel]);

  const localSpeech = useLocalSpeechInstall();
  const refreshLocalSpeech = localSpeech.refresh;
  React.useEffect(() => {
    void refreshLocalSpeech();
  }, [refreshLocalSpeech]);

  const save = (patch: Partial<VoiceSettings>) => {
    const next = normalizeVoiceSettings({ ...settings, ...patch });
    onSave(next);
    // Show the normalized value (e.g. a remote URL falls back to local).
    setEndpoint(next.sttBaseUrl);
    setModel(next.transcriptionModel);
  };

  const runDetection = async () => {
    setDetecting(true);
    setDetected(null);
    try {
      setDetected(await detectLocalTranscriptionServers());
    } finally {
      setDetecting(false);
    }
  };

  const local = settings.sttMode === "local";
  const customServer =
    settings.sttBaseUrl.replace(/\/$/, "") !== defaultLocalTranscriptionBaseUrl;
  const speech = localSpeech.state;
  const downloadSize =
    speech.phase === "missing" || speech.phase === "failed"
      ? formatDownloadSize(speech.downloadBytes)
      : "";

  return (
    <div className="voice-settings-panel">
      <div className="settings-section-heading">
        <strong>Voice dictation</strong>
      </div>

      <div className="voice-settings-group">
        <ul className="voice-engines" aria-label="Speech recognition">
          <li>
            <button
              type="button"
              className="voice-engine"
              aria-pressed={local}
              onClick={() => !local && save({ sttMode: "local" })}
            >
              <Check
                size={16}
                strokeWidth={2.4}
                className="voice-engine-tick"
                aria-hidden
              />
              <span>
                <strong>On This Computer</strong>
                <small>Private, and works without internet.</small>
              </span>
            </button>
            {customServer ? null : speech.phase === "installing" ? (
              <span
                className="voice-engine-progress"
                role="status"
                title={speech.message}
              >
                {speech.percent === null ? "Installing…" : `${speech.percent}%`}
                <i aria-hidden="true">
                  <b style={{ width: `${speech.percent ?? 8}%` }} />
                </i>
              </span>
            ) : speech.phase === "missing" || speech.phase === "failed" ? (
              <button
                type="button"
                className="voice-engine-install"
                title={downloadSize ? `Downloads ${downloadSize}` : undefined}
                onClick={() => {
                  if (!local) save({ sttMode: "local" });
                  void localSpeech.install();
                }}
              >
                {speech.phase === "failed" ? "Try Again" : "Install"}
                {downloadSize ? ` · ${downloadSize}` : ""}
              </button>
            ) : null}
          </li>
          <li>
            <button
              type="button"
              className="voice-engine"
              aria-pressed={!local}
              onClick={() => local && save({ sttMode: "openai" })}
            >
              <Check
                size={16}
                strokeWidth={2.4}
                className="voice-engine-tick"
                aria-hidden
              />
              <span>
                <strong>OpenAI</strong>
                <small>Fast. Sends your recording to OpenAI with your API key.</small>
              </span>
            </button>
          </li>
        </ul>
        {speech.phase === "failed" && !customServer ? (
          <p className="voice-engine-problem" role="alert">
            It could not be installed: {speech.error}
          </p>
        ) : null}

        {!local ? (
          <label className="settings-row">
            <span>
              <strong>Model</strong>
            </span>
            <select
              aria-label="OpenAI speech model"
              value={settings.cloudTranscriptionModel}
              onChange={(e) => save({ cloudTranscriptionModel: e.target.value })}
            >
              {cloudModels.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>

      <label className="settings-row settings-toggle">
        <span>
          <strong>Clean up what I say</strong>
          <small>
            {aiEnhancementAvailable
              ? "Fixes punctuation and removes filler words like “um” with your local AI."
              : "Choose a local LatexDo AI model in AI settings to turn this on."}
          </small>
        </span>
        <input
          type="checkbox"
          aria-label="Clean up what I say"
          checked={settings.transcriptMode === "clean" && aiEnhancementAvailable}
          disabled={!aiEnhancementAvailable}
          onChange={(e) =>
            save({ transcriptMode: e.target.checked ? "clean" : "verbatim" })
          }
        />
      </label>

      {local ? (
        <details className="voice-settings-advanced" open={customServer || undefined}>
          <summary>
            <strong>Use your own speech server</strong>
            <ChevronRight size={16} className="voice-server-arrow" aria-hidden="true" />
          </summary>
          <label className="settings-row">
            <span>
              <strong>Address</strong>
              <small>
                whisper.cpp, faster-whisper or another server with an OpenAI-compatible
                API, on this computer.
              </small>
            </span>
            <input
              type="text"
              aria-label="Speech server"
              value={endpoint}
              onChange={(e) => setEndpoint(e.target.value)}
              onBlur={() =>
                endpoint !== settings.sttBaseUrl && save({ sttBaseUrl: endpoint })
              }
              placeholder={defaultLocalTranscriptionBaseUrl}
              spellCheck={false}
            />
          </label>
          <label className="settings-row">
            <span>
              <strong>Model name</strong>
            </span>
            <input
              type="text"
              aria-label="Speech model"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              onBlur={() =>
                model !== settings.transcriptionModel &&
                save({ transcriptionModel: model })
              }
              placeholder="whisper-large-v3"
              spellCheck={false}
            />
          </label>
          {detected?.map((server) => (
            <div key={server.baseUrl} className="settings-row">
              <span>
                <strong>{server.label}</strong>
                <small className="settings-value">
                  {server.speechModel ?? server.models.join(", ")}
                </small>
              </span>
              <button
                type="button"
                className="dialog-cancel"
                aria-label={`Use ${server.label}`}
                onClick={() =>
                  save({
                    sttBaseUrl: server.baseUrl,
                    transcriptionModel: server.speechModel ?? model,
                  })
                }
              >
                Use
              </button>
            </div>
          ))}
          <div className="settings-row">
            <span>
              <strong>Find it for me</strong>
              {detected && detected.length === 0 && !detecting ? (
                <small className="settings-value" role="status">
                  None is running. LatexDo starts its own when you dictate.
                </small>
              ) : null}
            </span>
            <button
              type="button"
              className="dialog-cancel"
              aria-label="Find it for me"
              onClick={() => void runDetection()}
              disabled={detecting}
            >
              {detecting ? "Looking…" : "Look"}
            </button>
          </div>
          {customServer ? (
            <div className="settings-row">
              <span>
                <strong>LatexDo's own speech engine</strong>
              </span>
              <button
                type="button"
                className="dialog-cancel"
                aria-label="Use LatexDo's built-in speech engine"
                onClick={() => save({ sttBaseUrl: defaultLocalTranscriptionBaseUrl })}
              >
                Use again
              </button>
            </div>
          ) : null}
        </details>
      ) : null}
    </div>
  );
};

/** The Voice section of Settings, wired to the shared voice settings store. */
export const VoiceSettingsSection: React.FC<{ aiConfig: AiConfig }> = ({
  aiConfig,
}) => {
  const [settings, save] = useVoiceSettings();
  return (
    <VoiceSettingsPanel
      settings={settings}
      onSave={save}
      aiEnhancementAvailable={Boolean(createTranscriptCleanup(aiConfig))}
    />
  );
};
