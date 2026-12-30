import { keepChosenAppearance } from "../../features/wellbeing/dayTime";
import { NumberField } from "../../components/NumberField";
import { IgnoredNamesInput } from "./IgnoredNamesInput";
import { pdfReadingThemes } from "../../features/pdf/readingThemes";
import { Check, CircleAlert, ExternalLink, LoaderCircle, Plus, X } from "lucide-react";
import { LayoutOptions } from "../../components/LayoutOptions";
import type { Engine } from "../../types";
import {
  maxProjectTreeDepth,
  maxProjectTreeEntries,
  minProjectTreeDepth,
  minProjectTreeEntries,
} from "../../features/settings/settings";
import { PdfStampPicture } from "../../features/settings/PdfStampPicture";
import { supportsProofreading } from "../../features/proofreading/proofreading";
import { WallpaperChoice } from "../../features/wallpaper/WallpaperChoice";
import { ThemePicker } from "../../components/ThemePicker";
import { Fragment, type KeyboardEvent } from "react";
import { LiteSettingsRow } from "../../lite/LiteOffer";
import { AccessibilityOptions } from "../../features/accessibility/AccessibilityOptions";
import { accessibilityGroups } from "../../features/accessibility/accessibility";
import type { AppCtx } from "../appContext";

export function renderCloudForm(ctx: AppCtx) {
  const {
    aiConfig,
    clearSettingsCloudKey,
    cloudConnectionMessage,
    cloudConnectionState,
    openExternalLink,
    patchCloudConfig,
    saveSettingsCloudKey,
    setSettingsCloudKey,
    setSettingsCloudKeyError,
    settingsCloudKey,
    settingsCloudKeyError,
    settingsCloudKeySaving,
    showCloudBaseUrl,
    testCloudConnection,
  } = ctx;
  const selectedCloudProvider = ctx.selectedCloudProvider!;
  return (
    <>
      <div className="settings-row">
        <span>
          <strong>API key</strong>
          {settingsCloudKeyError ? (
            <small className="settings-value settings-problem" role="alert">
              {settingsCloudKeyError}
            </small>
          ) : aiConfig.cloud.credentialConfigured && !settingsCloudKey ? (
            <small className="settings-value">Kept safe by your computer</small>
          ) : selectedCloudProvider?.apiKeyUrl ? (
            <button
              type="button"
              className="settings-link"
              onClick={() => openExternalLink(selectedCloudProvider.apiKeyUrl)}
            >
              Get API key <ExternalLink size={11} aria-hidden="true" />
            </button>
          ) : null}
        </span>
        {aiConfig.cloud.credentialConfigured && !settingsCloudKey ? (
          <button
            type="button"
            className="dialog-cancel"
            onClick={() => void clearSettingsCloudKey()}
          >
            Remove
          </button>
        ) : (
          <div className="settings-add">
            <input
              type="password"
              placeholder="Paste your API key"
              aria-label="API key"
              value={settingsCloudKey}
              autoComplete="off"
              onChange={(event) => {
                setSettingsCloudKey(event.target.value);
                setSettingsCloudKeyError("");
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") void saveSettingsCloudKey();
              }}
            />
            {settingsCloudKey ? (
              <button
                type="button"
                aria-label="Save"
                title="Save"
                onClick={() => void saveSettingsCloudKey()}
                disabled={settingsCloudKeySaving}
              >
                {settingsCloudKeySaving ? (
                  <LoaderCircle size={14} className="spin" aria-hidden="true" />
                ) : (
                  <Check size={14} aria-hidden="true" />
                )}
              </button>
            ) : null}
          </div>
        )}
      </div>
      {showCloudBaseUrl ? (
        <label className="settings-row">
          <span>
            <strong>Address</strong>
          </span>
          <input
            type="text"
            aria-label="Base URL"
            value={aiConfig.cloud.baseUrl}
            onChange={(event) => patchCloudConfig({ baseUrl: event.target.value })}
          />
        </label>
      ) : null}
      <div className="settings-row">
        <span>
          <strong>Connection</strong>
          {cloudConnectionMessage ? (
            <small
              className={`settings-value ${
                cloudConnectionState === "error" ? "settings-problem" : ""
              }`}
              role="status"
            >
              {cloudConnectionMessage}
            </small>
          ) : null}
        </span>
        <button
          type="button"
          className="dialog-cancel"
          onClick={() => void testCloudConnection()}
          disabled={
            (!aiConfig.cloud.credentialConfigured && !settingsCloudKey.trim()) ||
            !aiConfig.cloud.model ||
            cloudConnectionState === "testing"
          }
        >
          {cloudConnectionState === "testing" ? "Testing…" : "Test"}
        </button>
      </div>
    </>
  );
}

export function renderCloudForm2(ctx: AppCtx) {
  const { aiConfig, ollamaModelFetchMessage, ollamaModelFetchState, setAiConfig } = ctx;
  return (
    <label className="settings-row">
      <span>
        <strong>Address</strong>
        {ollamaModelFetchMessage ? (
          <small
            className={`settings-value ${
              ollamaModelFetchState === "unavailable" ? "settings-problem" : ""
            }`}
            role="status"
          >
            {ollamaModelFetchMessage}
          </small>
        ) : null}
      </span>
      <input
        type="url"
        aria-label="Base URL"
        value={aiConfig.ollamaBaseUrl}
        onChange={(event) =>
          setAiConfig((c) => ({
            ...c,
            ollamaBaseUrl: event.target.value,
            selection: {
              mode: "custom",
              custom: {
                kind: "ollama",
                baseUrl: event.target.value,
                model: c.ollamaModel,
              },
            },
          }))
        }
      />
    </label>
  );
}

export function renderSettingsSectionHeading(ctx: AppCtx) {
  const { resolvedAppearance, setEngine, setSettings, settings } = ctx;
  return (
    <>
      <div className="settings-section-heading">
        <strong>Appearance</strong>
      </div>

      <div className="settings-row settings-row-stack">
        <span>
          <strong>Theme</strong>
          <small>Each theme is a complete look for the app and the editor.</small>
        </span>
        <ThemePicker
          colorTheme={settings.colorTheme}
          appearance={resolvedAppearance}
          onChoose={(colorTheme, appearanceMode) => {
            keepChosenAppearance();
            setSettings((current) => ({ ...current, colorTheme, appearanceMode }));
          }}
          colors={settings}
          onColors={(part) => setSettings((current) => ({ ...current, ...part }))}
        />
      </div>

      <div className="settings-row settings-row-stack">
        <span>
          <strong>Wallpaper</strong>
        </span>
        <WallpaperChoice />
      </div>

      <div className="settings-row settings-row-stack">
        <span>
          <strong>PDF reading theme</strong>
          <small>
            Choose the page appearance for reading. Exports keep the original PDF
            colors.
          </small>
        </span>
        <div
          className="pdf-theme-options"
          role="radiogroup"
          aria-label="PDF reading theme"
        >
          {pdfReadingThemes.map((theme) => (
            <button
              type="button"
              key={theme.id}
              role="radio"
              aria-checked={settings.pdfReadingTheme === theme.id}
              onClick={() =>
                setSettings((current) => ({ ...current, pdfReadingTheme: theme.id }))
              }
            >
              <span
                className="pdf-theme-swatch"
                aria-hidden="true"
                style={{ background: theme.paper, color: theme.ink }}
              >
                Aa
              </span>
              <span>{theme.label}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="settings-section-heading">
        <strong>Workspace</strong>
      </div>

      <div className="settings-row settings-row-stack">
        <span>
          <strong>Workspace layout</strong>
          <small>
            The same view and panel controls as the Layout menu. Changes apply
            immediately.
          </small>
        </span>
        <div
          className="workspace-layout-options"
          role="group"
          aria-label="Workspace layout"
        >
          <LayoutOptions
            mode={ctx.layoutMode}
            focusMode={ctx.focusMode}
            sidebarVisible={ctx.sidebarVisible}
            panelVisible={ctx.panelVisible}
            onSelectMode={(mode) => void ctx.setLayoutMode(mode)}
            onToggleFocusMode={ctx.toggleFocusMode}
            onToggleSidebar={ctx.toggleSidebar}
            onTogglePanel={ctx.terminalAllowed ? ctx.togglePanel : undefined}
            onResetSizes={ctx.resetPaneSizes}
          />
        </div>
      </div>

      <LiteSettingsRow computer={ctx.aiSystemCapabilities} save={ctx.saveEverything} />

      <div className="settings-section-heading">
        <strong>Editor and compiler</strong>
      </div>

      <label className="settings-row">
        <span>
          <strong>Default compiler</strong>
          <small>Used for the current and future projects.</small>
        </span>
        <select
          value={settings.defaultEngine}
          onChange={(event) => {
            const defaultEngine = event.target.value as Engine;
            setSettings((current) => ({
              ...current,
              defaultEngine,
            }));
            setEngine(defaultEngine);
          }}
        >
          <option value="pdflatex">pdfLaTeX</option>
          <option value="xelatex">XeLaTeX</option>
          <option value="lualatex">LuaLaTeX</option>
        </select>
      </label>

      <label className="settings-row settings-toggle">
        <span>
          <strong>Live preview</strong>
          <small>Compile automatically after source edits.</small>
        </span>
        <input
          type="checkbox"
          checked={settings.livePreview}
          onChange={(event) =>
            setSettings((current) => ({
              ...current,
              livePreview: event.target.checked,
            }))
          }
        />
      </label>

      <label className="settings-row settings-toggle settings-stamp">
        <span>
          <strong>Stamp my PDF</strong>
          <small>
            A small “Done in LatexDo” in the margin of page 1. Your template stays as it
            is.
          </small>
        </span>
        <PdfStampPicture />
        <input
          type="checkbox"
          checked={settings.pdfStamp}
          onChange={(event) =>
            setSettings((current) => ({
              ...current,
              pdfStamp: event.target.checked,
            }))
          }
        />
      </label>

      <label className="settings-row">
        <span>
          <strong>Editor font size</strong>
          <small className="settings-value">{settings.editorFontSize}px</small>
        </span>
        <input
          type="range"
          min="11"
          max="22"
          step="0.5"
          value={settings.editorFontSize}
          onChange={(event) =>
            setSettings((current) => ({
              ...current,
              editorFontSize: Number(event.target.value),
            }))
          }
        />
      </label>

      <label className="settings-row settings-toggle">
        <span>
          <strong>Word wrap</strong>
          <small>Wrap long source lines inside the editor.</small>
        </span>
        <input
          type="checkbox"
          checked={settings.wordWrap}
          onChange={(event) =>
            setSettings((current) => ({
              ...current,
              wordWrap: event.target.checked,
            }))
          }
        />
      </label>

      <label className="settings-row settings-toggle">
        <span>
          <strong>Word completion</strong>
          <small>
            Suggest the word you are typing and, in grey, the words likely to follow. It
            learns from your project, on this computer, without AI. Tab accepts.
          </small>
        </span>
        <input
          type="checkbox"
          checked={settings.wordCompletion}
          onChange={(event) =>
            setSettings((current) => ({
              ...current,
              wordCompletion: event.target.checked,
            }))
          }
        />
      </label>

      <label className="settings-row settings-toggle">
        <span>
          <strong>Intelligent completion</strong>
          <small>
            Let AI finish your sentence in grey and predict repeat edits. Tab accepts,
            ⌘/Ctrl+→ takes one word. Off by default; needs an AI model.
          </small>
        </span>
        <input
          type="checkbox"
          checked={settings.intelligentCompletion}
          onChange={(event) =>
            setSettings((current) => ({
              ...current,
              intelligentCompletion: event.target.checked,
            }))
          }
        />
      </label>

      <label className="settings-row settings-toggle">
        <span>
          <strong>Feature tips</strong>
          <small>
            Now and then, suggest a feature you have not tried yet, or following
            LatexDo.
          </small>
        </span>
        <input
          type="checkbox"
          checked={settings.featureTips}
          onChange={(event) =>
            setSettings((current) => ({
              ...current,
              featureTips: event.target.checked,
            }))
          }
        />
      </label>

      <label className="settings-row settings-toggle">
        <span>
          <strong>Minimap</strong>
          <small>Show the source overview beside the editor.</small>
        </span>
        <input
          type="checkbox"
          checked={settings.minimap}
          onChange={(event) =>
            setSettings((current) => ({
              ...current,
              minimap: event.target.checked,
            }))
          }
        />
      </label>

      <label className="settings-row settings-toggle">
        <span>
          <strong>Inline Git blame</strong>
          <small>
            Show who last changed the current line, with commit details on hover.
          </small>
        </span>
        <input
          type="checkbox"
          checked={settings.inlineBlame}
          onChange={(event) =>
            setSettings((current) => ({
              ...current,
              inlineBlame: event.target.checked,
            }))
          }
        />
      </label>

      <label className="settings-row settings-toggle">
        <span>
          <strong>Show raw LaTeX source</strong>
          <small>
            When off, LaTeX commands are faded so only document text is visible.
          </small>
        </span>
        <input
          type="checkbox"
          checked={settings.showRawLatex}
          onChange={(event) =>
            setSettings((current) => ({
              ...current,
              showRawLatex: event.target.checked,
            }))
          }
        />
      </label>

      <div className="settings-section-heading">
        <strong>Project tree</strong>
      </div>

      <div className="settings-row settings-row-stack">
        <span>
          <strong>Ignored folders and files</strong>
          <small>One name per line. Names apply anywhere in the project tree.</small>
        </span>
        <IgnoredNamesInput
          names={settings.projectTreeIgnoredNames}
          onChange={(projectTreeIgnoredNames) =>
            setSettings((current) => ({ ...current, projectTreeIgnoredNames }))
          }
        />
      </div>

      <label className="settings-row">
        <span>
          <strong>Folders shown inside folders</strong>
          <small>How deep the project tree goes.</small>
        </span>
        <NumberField
          className="settings-number-input"
          min={minProjectTreeDepth}
          max={maxProjectTreeDepth}
          value={settings.projectTreeMaxDepth}
          onCommit={(projectTreeMaxDepth) =>
            setSettings((current) => ({ ...current, projectTreeMaxDepth }))
          }
        />
      </label>

      <label className="settings-row">
        <span>
          <strong>Files shown at most</strong>
          <small>So a huge folder cannot slow the project down.</small>
        </span>
        <NumberField
          className="settings-number-input settings-wide-number-input"
          min={minProjectTreeEntries}
          max={maxProjectTreeEntries}
          step={100}
          value={settings.projectTreeMaxEntries}
          onCommit={(projectTreeMaxEntries) =>
            setSettings((current) => ({ ...current, projectTreeMaxEntries }))
          }
        />
      </label>
    </>
  );
}

export function renderSettingsSectionHeading2(ctx: AppCtx) {
  const {
    addSpellCheckerWord,
    clearSpellCheckerWords,
    filteredSpellCheckerLanguages,
    proofreadingError,
    proofreadingLoading,
    removeSpellCheckerWord,
    runProofreading,
    saveProofreadingSettings,
    setProofreadingSettings,
    setSpellCheckerLanguageQuery,
    setSpellCheckerWordDraft,
    spellCheckerError,
    spellCheckerLanguageQuery,
    spellCheckerLoading,
    spellCheckerSettings,
    spellCheckerWordDraft,
    toggleSpellCheckerEnabled,
    toggleSpellCheckerLanguage,
  } = ctx;
  const activeTextDocument = ctx.activeTextDocument!;
  const proofreadingResult = ctx.proofreadingResult!;
  const proofreadingSettings = ctx.proofreadingSettings!;
  type Proofreading = typeof proofreadingSettings;
  const editProofreading = (part: Partial<Proofreading>) =>
    setProofreadingSettings((current) => (current ? { ...current, ...part } : current));
  /** Like every other setting, a change is kept at once. */
  const keepProofreading = (part: Partial<Proofreading>) => {
    if (!proofreadingSettings) return;
    editProofreading(part);
    void saveProofreadingSettings({ ...proofreadingSettings, ...part });
  };
  const leaveOnEnter = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") event.currentTarget.blur();
  };
  return (
    <>
      <div className="settings-section-heading">
        <strong>Spelling</strong>
      </div>

      <label className="settings-row settings-toggle">
        <span>
          <strong>Check spelling while typing</strong>
          <small>Show misspellings directly in editable inputs across the app.</small>
        </span>
        <input
          type="checkbox"
          checked={spellCheckerSettings?.enabled ?? true}
          onChange={(event) => toggleSpellCheckerEnabled(event.target.checked)}
          disabled={spellCheckerLoading || !spellCheckerSettings}
        />
      </label>

      {spellCheckerSettings?.usesSystemLanguage ? (
        <div className="settings-row">
          <span>
            <strong>Spell checker languages</strong>
            <small>macOS recognises the language you write in by itself.</small>
          </span>
          <span className="settings-row-value">Chosen by macOS</span>
        </div>
      ) : (
        <div className="settings-row settings-row-stack">
          <span>
            <strong>Spell checker languages</strong>
            <small>Choose one or more dictionaries.</small>
          </span>
          <input
            type="text"
            aria-label="Filter languages"
            value={spellCheckerLanguageQuery}
            onChange={(event) => setSpellCheckerLanguageQuery(event.target.value)}
            placeholder="Filter languages"
            spellCheck={false}
            disabled={spellCheckerLoading || !spellCheckerSettings}
          />
          <div className="settings-chips settings-chips-scroll">
            {filteredSpellCheckerLanguages.length ? (
              filteredSpellCheckerLanguages.map((language) => (
                <label key={language} className="settings-chip">
                  <input
                    type="checkbox"
                    checked={
                      spellCheckerSettings?.languages.includes(language) ?? false
                    }
                    onChange={() => toggleSpellCheckerLanguage(language)}
                    disabled={spellCheckerLoading || !spellCheckerSettings}
                  />
                  <Check size={12} aria-hidden="true" />
                  {language}
                </label>
              ))
            ) : (
              <span className="settings-row-value">No language matches.</span>
            )}
          </div>
        </div>
      )}

      <div className="settings-row settings-words">
        <span>
          <strong>Custom words</strong>
          <small>
            Names and terms that are not mistakes. Proofreading and the AI leave them
            alone too.
          </small>
        </span>
        <form className="settings-add" onSubmit={addSpellCheckerWord}>
          <input
            type="text"
            aria-label="Add a custom word"
            value={spellCheckerWordDraft}
            onChange={(event) => setSpellCheckerWordDraft(event.target.value)}
            placeholder="Add a word"
            spellCheck={false}
            disabled={spellCheckerLoading || !spellCheckerSettings}
          />
          <button
            type="submit"
            aria-label="Add word"
            title="Add word"
            disabled={
              spellCheckerLoading ||
              !spellCheckerSettings ||
              !spellCheckerWordDraft?.trim()
            }
          >
            <Plus size={14} aria-hidden="true" />
          </button>
        </form>
        {spellCheckerSettings?.customWords?.length ? (
          <div className="settings-chips">
            {spellCheckerSettings.customWords.map((word) => (
              <span key={word} className="settings-chip">
                {word}
                <button
                  type="button"
                  onClick={() => removeSpellCheckerWord(word)}
                  disabled={spellCheckerLoading}
                  aria-label={`Remove "${word}" from the dictionary`}
                  title="Remove"
                >
                  <X size={12} aria-hidden="true" />
                </button>
              </span>
            ))}
            <button
              type="button"
              className="dialog-cancel"
              onClick={clearSpellCheckerWords}
              disabled={spellCheckerLoading}
            >
              Remove all
            </button>
          </div>
        ) : null}
      </div>

      <div className="settings-section-heading">
        <strong>Grammar and style</strong>
      </div>

      <label className="settings-row settings-toggle">
        <span>
          <strong>Grammar and style checking</strong>
          <small>
            Checks your sentences while you write and ignores LaTeX commands, math, and
            citations. The text of the open file is sent to the service below, so it is
            off until you turn it on.
          </small>
        </span>
        <input
          type="checkbox"
          checked={proofreadingSettings?.enabled ?? false}
          onChange={(event) => {
            if (!proofreadingSettings) return;
            void saveProofreadingSettings(
              { ...proofreadingSettings, enabled: event.target.checked },
              event.target.checked
                ? "Grammar checker enabled"
                : "Grammar checker disabled",
            );
          }}
          disabled={!proofreadingSettings}
        />
      </label>

      <label className="settings-row">
        <span>
          <strong>Language</strong>
        </span>
        <select
          value={proofreadingSettings?.language ?? "auto"}
          onChange={(event) => keepProofreading({ language: event.target.value })}
          disabled={!proofreadingSettings}
        >
          <option value="auto">Automatic</option>
          <option value="en-US">English (US)</option>
          <option value="en-GB">English (UK)</option>
          <option value="fr">French</option>
          <option value="de">German</option>
          <option value="es">Spanish</option>
          <option value="it">Italian</option>
          <option value="pt">Portuguese</option>
        </select>
      </label>

      <label className="settings-row">
        <span>
          <strong>Mother tongue</strong>
          <small>Finds the mistakes speakers of that language often make.</small>
        </span>
        <input
          type="text"
          value={proofreadingSettings?.motherTongue ?? ""}
          onChange={(event) => editProofreading({ motherTongue: event.target.value })}
          onBlur={() => keepProofreading({})}
          onKeyDown={leaveOnEnter}
          placeholder="For example fr"
          spellCheck={false}
          disabled={!proofreadingSettings}
        />
      </label>

      <label className="settings-row settings-toggle">
        <span>
          <strong>Stricter suggestions</strong>
          <small>Also points out matters of style.</small>
        </span>
        <input
          type="checkbox"
          checked={proofreadingSettings?.picky ?? false}
          onChange={(event) => keepProofreading({ picky: event.target.checked })}
          disabled={!proofreadingSettings}
        />
      </label>

      <label className="settings-row">
        <span>
          <strong>Proofreading service</strong>
          <small>
            The public LanguageTool, or the address of your own compatible server.
          </small>
        </span>
        <input
          type="text"
          value={proofreadingSettings?.serverUrl ?? ""}
          onChange={(event) => editProofreading({ serverUrl: event.target.value })}
          onBlur={() => keepProofreading({})}
          onKeyDown={leaveOnEnter}
          placeholder="https://api.languagetool.org/v2/check"
          spellCheck={false}
          disabled={!proofreadingSettings}
        />
      </label>

      {proofreadingSettings?.enabled ? (
        <div className="settings-row">
          <span>
            <strong>Check the open file</strong>
            <small className="settings-value">
              {proofreadingResult?.error ||
                proofreadingResult?.output ||
                "Suggestions appear in the text."}
            </small>
          </span>
          <button
            type="button"
            className="dialog-cancel"
            onClick={() => void runProofreading()}
            disabled={
              proofreadingLoading ||
              !activeTextDocument ||
              !supportsProofreading(activeTextDocument.name)
            }
          >
            {proofreadingLoading ? "Checking…" : "Check now"}
          </button>
        </div>
      ) : null}

      {spellCheckerError ? (
        <div className="settings-row settings-row-stack settings-inline-error">
          <div className="dialog-error">
            <CircleAlert size={14} />
            {spellCheckerError}
          </div>
        </div>
      ) : null}
      {proofreadingError ? (
        <div className="settings-row settings-row-stack settings-inline-error">
          <div className="dialog-error">
            <CircleAlert size={14} />
            {proofreadingError}
          </div>
        </div>
      ) : null}
    </>
  );
}

/** Settings, Accessibility: the choices from setup, group by group. */
export function renderAccessibilitySettings(ctx: AppCtx) {
  const { settings, setSettings } = ctx;
  return (
    <>
      {accessibilityGroups.map(({ id, label }) => (
        <Fragment key={id}>
          <div className="settings-section-heading">
            <strong>{label}</strong>
          </div>
          <AccessibilityOptions
            group={id}
            settings={settings}
            onChange={(key, on) =>
              setSettings((current) => ({ ...current, [key]: on }))
            }
          />
        </Fragment>
      ))}
    </>
  );
}
