import React from "react";
import { AlertTriangle, Check, Loader2 } from "lucide-react";
import type { CloudConfig } from "../features/ai/aiConfig";
import { cloudProviders, findCloudProvider } from "../features/ai/cloudProviders";
import { generateStepCloud, listCloudModels } from "../features/ai/aiCloud";
import {
  loadCloudCredential,
  removeCloudCredential,
  saveCloudCredential,
} from "../features/ai/cloudCredentials";

interface CloudProviderFormProps {
  cloud: CloudConfig;
  onChange: (cloud: CloudConfig) => void;
  onOpenExternal?: (url: string) => void;
}

export const CloudProviderForm: React.FC<CloudProviderFormProps> = ({
  cloud,
  onChange,
  onOpenExternal,
}) => {
  const preset = findCloudProvider(cloud.providerId);
  const [keyInput, setKeyInput] = React.useState("");
  /** The model is typed by hand: it is not in the list. */
  const [typingModel, setTypingModel] = React.useState(false);
  const [saveState, setSaveState] = React.useState<"idle" | "saving" | "error">("idle");
  const [saveMessage, setSaveMessage] = React.useState("");
  const [testState, setTestState] = React.useState<"idle" | "testing" | "ok" | "error">(
    "idle",
  );
  const [testMessage, setTestMessage] = React.useState("");
  // Models the provider offers this key, fetched live so the list never goes
  // stale; the catalog's suggestions fill in until it arrives.
  const [liveModels, setLiveModels] = React.useState<string[]>([]);

  const refreshModels = React.useCallback(
    async (apiKey?: string) => {
      const key = apiKey || (await loadCloudCredential(cloud.credentialId)) || "";
      if (!key) return;
      const models = await listCloudModels({
        vendor: cloud.vendor,
        baseUrl: cloud.baseUrl,
        apiKey: key,
      });
      setLiveModels(models);
    },
    [cloud.baseUrl, cloud.credentialId, cloud.vendor],
  );

  React.useEffect(() => {
    setLiveModels([]);
    if (cloud.credentialConfigured) void refreshModels();
  }, [cloud.credentialConfigured, refreshModels]);

  const modelSuggestions = React.useMemo(() => {
    const suggested = preset?.models ?? [];
    const known = [...new Set([...suggested, ...liveModels])];
    // A list to choose from must show the choice that was made.
    return known.length && cloud.model && !known.includes(cloud.model)
      ? [cloud.model, ...known]
      : known;
  }, [cloud.model, liveModels, preset?.models]);

  const selectProvider = (providerId: string) => {
    const next = findCloudProvider(providerId);
    if (!next) return;
    onChange({
      ...cloud,
      providerId,
      vendor: next.apiShape,
      baseUrl: next.baseUrl,
      model: next.defaultModel || cloud.model,
    });
    setTypingModel(false);
    setTestState("idle");
  };

  const patch = (part: Partial<CloudConfig>) => {
    onChange({ ...cloud, ...part });
    setTestState("idle");
  };

  const saveKey = async () => {
    if (!keyInput.trim()) return;
    setSaveState("saving");
    setSaveMessage("");
    const ok = await saveCloudCredential(cloud.credentialId, keyInput.trim());
    if (ok) {
      setSaveState("idle");
      void refreshModels(keyInput.trim());
      setKeyInput("");
      patch({ credentialConfigured: true });
    } else {
      setSaveState("error");
      setSaveMessage(
        "Secure credential storage is unavailable on this system; the key was not saved.",
      );
    }
  };

  const clearKey = async () => {
    await removeCloudCredential(cloud.credentialId);
    setKeyInput("");
    patch({ credentialConfigured: false });
    setSaveState("idle");
  };

  const testConnection = async () => {
    setTestState("testing");
    setTestMessage("");
    const apiKey =
      keyInput.trim() || (await loadCloudCredential(cloud.credentialId)) || "";
    if (!apiKey) {
      setTestState("error");
      setTestMessage("Enter an API key first.");
      return;
    }
    const step = await generateStepCloud(
      {
        requestId: "test",
        provider: "cloud",
        messages: [{ role: "user", content: "Reply with the single word: ok" }],
        tools: [],
        options: {
          cloudVendor: cloud.vendor,
          cloudBaseUrl: cloud.baseUrl,
          cloudModel: cloud.model,
          cloudApiKey: apiKey,
          maxTokens: 16,
          temperature: 0,
        },
      },
      () => {},
    );
    if (step.type === "error") {
      setTestState("error");
      setTestMessage(step.content);
    } else {
      setTestState("ok");
      setTestMessage("It works");
      void refreshModels(apiKey);
    }
  };

  // The known providers have one address; another one is what "custom" is for.
  const showBaseUrl =
    !preset || preset.custom || cloud.baseUrl.trim() !== preset.baseUrl;

  return (
    <div className="cloud-form">
      <div className="cloud-form-rows">
        <label className="cloud-form-field">
          <span>Provider</span>
          <select
            value={cloud.providerId}
            onChange={(e) => selectProvider(e.target.value)}
          >
            {cloudProviders.map((provider) => (
              <option key={provider.id} value={provider.id}>
                {provider.label}
              </option>
            ))}
          </select>
        </label>

        <div className="cloud-form-field">
          <span>API key</span>
          {cloud.credentialConfigured && !keyInput ? (
            <div className="cloud-form-saved">
              <Check size={14} aria-hidden="true" />
              <span>Saved</span>
              <button type="button" className="cloud-form-link" onClick={clearKey}>
                Remove
              </button>
            </div>
          ) : (
            <div className="cloud-form-key-row">
              <input
                type="password"
                placeholder="Paste your API key"
                aria-label="API key"
                value={keyInput}
                autoComplete="off"
                onChange={(e) => {
                  setKeyInput(e.target.value);
                  setSaveState("idle");
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void saveKey();
                }}
              />
              {keyInput && (
                <button
                  type="button"
                  className="cloud-form-save"
                  onClick={() => void saveKey()}
                  disabled={saveState === "saving"}
                >
                  {saveState === "saving" ? "Saving…" : "Save"}
                </button>
              )}
            </div>
          )}
        </div>

        <label className="cloud-form-field">
          <span>Model</span>
          {modelSuggestions.length && !typingModel ? (
            <select
              value={cloud.model}
              onChange={(e) => {
                if (e.target.value) patch({ model: e.target.value });
                else setTypingModel(true);
              }}
            >
              {modelSuggestions.map((model) => (
                <option key={model}>{model}</option>
              ))}
              <option value="">Other…</option>
            </select>
          ) : (
            <input
              type="text"
              placeholder="Model id"
              autoFocus={typingModel}
              value={cloud.model}
              onChange={(e) => patch({ model: e.target.value })}
            />
          )}
        </label>

        {showBaseUrl && (
          <label className="cloud-form-field">
            <span>Address</span>
            <input
              type="text"
              placeholder="https://api.example.com/v1"
              value={cloud.baseUrl}
              onChange={(e) => patch({ baseUrl: e.target.value })}
            />
          </label>
        )}
      </div>

      <div className="cloud-form-test">
        {preset?.apiKeyUrl && (
          <button
            type="button"
            className="cloud-form-link"
            aria-label={`Get a key from ${preset.label}`}
            onClick={() => onOpenExternal?.(preset.apiKeyUrl)}
          >
            Get a key
          </button>
        )}
        {cloud.credentialConfigured || keyInput.trim() ? (
          <button
            type="button"
            className="cloud-form-link"
            onClick={testConnection}
            disabled={testState === "testing"}
          >
            {testState === "testing" ? (
              <>
                <Loader2 size={13} className="spin" /> Testing…
              </>
            ) : (
              "Test connection"
            )}
          </button>
        ) : null}
        <span role="status">
          {testState === "ok" && (
            <span className="cloud-form-ok">
              <Check size={13} /> {testMessage}
            </span>
          )}
          {saveState === "error" || testState === "error" ? (
            <span className="cloud-form-error">
              <AlertTriangle size={13} />{" "}
              {saveState === "error" ? saveMessage : testMessage}
            </span>
          ) : null}
        </span>
      </div>
    </div>
  );
};
