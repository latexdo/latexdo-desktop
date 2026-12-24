import { getSetting } from "../../features/settings/settings";
import type { AppCtx } from "../appContext";

export function renderSettingsSectionHeading3(ctx: AppCtx) {
  const { setSettings, settings } = ctx;
  return (
    <>
      <div className="settings-section-heading">
        <strong>Conference / Journal Submission Checker</strong>
      </div>

      <label className="settings-row settings-toggle">
        <span>
          <strong>Enable conference checker</strong>
          <small>Run submission-format checks on your LaTeX source.</small>
        </span>
        <input
          type="checkbox"
          checked={settings.conferenceCheckerEnabled}
          onChange={(event) =>
            setSettings((c) => ({
              ...c,
              conferenceCheckerEnabled: event.target.checked,
            }))
          }
        />
      </label>

      <label className="settings-row">
        <span>
          <strong>Select template</strong>
          <small>Choose the target venue template.</small>
        </span>
        <select
          value={
            settings.conferenceTemplate === "custom"
              ? "custom"
              : settings.conferenceTemplate
          }
          onChange={(event) =>
            setSettings((c) => ({
              ...c,
              conferenceTemplate: event.target.value,
            }))
          }
        >
          <option value="auto">Detect from the paper</option>
          <option value="ieee">IEEE</option>
          <option value="acm">ACM</option>
          <option value="springer">Springer</option>
          <option value="elsevier">Elsevier</option>
          <option value="neurips">NeurIPS</option>
          <option value="cvpr">CVPR</option>
          <option value="custom">Custom</option>
        </select>
      </label>

      {settings.conferenceTemplate === "custom" ? (
        <div className="settings-row settings-row-stack">
          <span>
            <strong>Custom template</strong>
            <small>
              Paste the venue&apos;s \documentclass line; its class decides which rules
              apply. Your paper&apos;s own \documentclass wins when it names a known
              venue.
            </small>
          </span>
          <input
            type="text"
            value={settings.conferenceChecker_customTemplate}
            onChange={(event) =>
              setSettings((c) => ({
                ...c,
                conferenceChecker_customTemplate: event.target.value,
              }))
            }
            placeholder="e.g., \\documentclass[twocolumn]{article}"
          />
        </div>
      ) : null}

      <div
        className="settings-section-heading"
        style={{ marginTop: 16, fontSize: 12, opacity: 0.7 }}
      >
        <strong>Checks to perform</strong>
      </div>

      {[
        [
          "checkMargins",
          "Margins",
          "Find settings that change the template's margins.",
        ],
        [
          "checkFontSize",
          "Font size",
          "Find a text size other than 10pt in IEEE conference papers.",
        ],
        [
          "checkAbstractLength",
          "Abstract length",
          "Find a missing abstract, or one that is far too short or too long. PDF Compliance has its own word limit.",
        ],
        [
          "checkKeywords",
          "Missing keywords",
          "Ensure the document has keywords defined.",
        ],
        [
          "checkFigureReferences",
          "Figure references",
          "Find figures that are not referenced in the text. PDF Compliance checks this too.",
        ],
        [
          "checkTableReferences",
          "Table references",
          "Find tables that are not referenced in the text.",
        ],
        [
          "checkBibliographyStyle",
          "Bibliography style",
          "Check the reference style of IEEE and ACM papers.",
        ],
        [
          "checkAuthorInfo",
          "Author information",
          "Find missing authors or affiliations.",
        ],
        [
          "checkAnonymousReview",
          "Anonymous review",
          "In papers marked anonymous, find what may reveal the authors.",
        ],
        [
          "checkFigureResolution",
          "Figure formats",
          "Find image formats that LaTeX cannot include.",
        ],
        [
          "checkCompiler",
          "Compiler selection",
          "Find font packages that do not work with pdfLaTeX.",
        ],
      ].map(([key, label, desc]) => (
        <label key={key} className="settings-row settings-toggle">
          <span>
            <strong>{label}</strong>
            <small>{desc}</small>
          </span>
          <input
            type="checkbox"
            checked={getSetting(key, settings)}
            onChange={(event) =>
              setSettings((c) => ({ ...c, [key]: event.target.checked }))
            }
          />
        </label>
      ))}
    </>
  );
}

export function renderSettingsSectionHeading4(ctx: AppCtx) {
  const { setSettings, settings } = ctx;
  return (
    <>
      <div className="settings-section-heading">
        <strong>Smart Citation Assistant</strong>
      </div>

      <label className="settings-row settings-toggle">
        <span>
          <strong>Enable citation assistant</strong>
          <small>Run citation-related checks on your LaTeX source.</small>
        </span>
        <input
          type="checkbox"
          checked={settings.citationAssistantEnabled}
          onChange={(event) =>
            setSettings((c) => ({
              ...c,
              citationAssistantEnabled: event.target.checked,
            }))
          }
        />
      </label>

      {[
        [
          "detectMissingCitations",
          "Detect missing citations",
          "Find sentences about other people's work that cite nothing.",
        ],
        [
          "detectUnusedEntries",
          "Detect unused entries",
          "Find printed references that are never cited. PDF Compliance checks this too.",
        ],
        [
          "detectDuplicateReferences",
          "Detect duplicate references",
          "Find the same work cited under two keys.",
        ],
        [
          "detectBrokenLinks",
          "Detect broken links",
          "Find mistyped, empty or placeholder addresses and DOIs. Nothing is opened.",
        ],
        [
          "warnOldCitations",
          "No recent citations",
          "Tell you when nothing cited is from the last five years.",
        ],
      ].map(([key, label, desc]) => (
        <label key={key} className="settings-row settings-toggle">
          <span>
            <strong>{label}</strong>
            <small>{desc}</small>
          </span>
          <input
            type="checkbox"
            checked={getSetting(key, settings)}
            onChange={(event) =>
              setSettings((c) => ({ ...c, [key]: event.target.checked }))
            }
          />
        </label>
      ))}
    </>
  );
}

export function renderSettingsSectionHeading5(ctx: AppCtx) {
  const { setSettings, settings } = ctx;
  return (
    <>
      <div className="settings-section-heading">
        <strong>Research Structure Assistant</strong>
      </div>

      <label className="settings-row settings-toggle">
        <span>
          <strong>Enable structure assistant</strong>
          <small>Run structure quality checks on your LaTeX source.</small>
        </span>
        <input
          type="checkbox"
          checked={settings.structureAssistantEnabled}
          onChange={(event) =>
            setSettings((c) => ({
              ...c,
              structureAssistantEnabled: event.target.checked,
            }))
          }
        />
      </label>

      {[
        [
          "checkAbstractStructure",
          "Abstract structure",
          "Tell you when the abstract seems to lack a problem, an approach or a result.",
        ],
        [
          "checkIntroductionStructure",
          "Introduction structure",
          "Tell you when the introduction seems to lack a gap or a contribution.",
        ],
        [
          "checkRelatedWorkLength",
          "Related work length",
          "Find a related work section that is short and cites few works.",
        ],
        [
          "checkResultsDiscussion",
          "Results without evidence",
          "Find a results section that has no number, table or figure.",
        ],
        [
          "checkConclusionClaims",
          "Numbers match the paper",
          "Find numbers in the abstract or conclusion that appear nowhere else.",
        ],
      ].map(([key, label, desc]) => (
        <label key={key} className="settings-row settings-toggle">
          <span>
            <strong>{label}</strong>
            <small>{desc}</small>
          </span>
          <input
            type="checkbox"
            checked={getSetting(key, settings)}
            onChange={(event) =>
              setSettings((c) => ({ ...c, [key]: event.target.checked }))
            }
          />
        </label>
      ))}
    </>
  );
}

export function renderSettingsSectionHeading6(ctx: AppCtx) {
  const { setSettings, settings } = ctx;
  return (
    <>
      <div className="settings-section-heading">
        <strong>Reproducibility Checklist</strong>
      </div>

      <label className="settings-row settings-toggle">
        <span>
          <strong>Enable reproducibility checks</strong>
          <small>
            Run checks for code, data, and experiment reproducibility details.
          </small>
        </span>
        <input
          type="checkbox"
          checked={settings.reproducibilityEnabled}
          onChange={(event) =>
            setSettings((c) => ({
              ...c,
              reproducibilityEnabled: event.target.checked,
            }))
          }
        />
      </label>

      {[
        [
          "checkCodeLink",
          "Code availability",
          "Ensure a link to source code is provided (e.g., GitHub, Zenodo).",
        ],
        [
          "checkDatasetLink",
          "Dataset availability",
          "Check that datasets are linked or their availability is mentioned.",
        ],
        [
          "checkLicenseMentioned",
          "License information",
          "Verify the license for code/data is stated.",
        ],
        [
          "checkHyperparameters",
          "Hyperparameters",
          "Confirm hyperparameters are listed for ML experiments.",
        ],
        [
          "checkHardwareDetails",
          "Hardware details",
          "Check that GPU/CPU and computing resources are described.",
        ],
        [
          "checkRandomSeeds",
          "Random seeds",
          "Ensure random seeds are mentioned for reproducibility.",
        ],
        [
          "checkEvaluationMetrics",
          "Evaluation metrics",
          "Check that metrics are defined and computation is described.",
        ],
      ].map(([key, label, desc]) => (
        <label key={key} className="settings-row settings-toggle">
          <span>
            <strong>{label}</strong>
            <small>{desc}</small>
          </span>
          <input
            type="checkbox"
            checked={getSetting(key, settings)}
            onChange={(event) =>
              setSettings((c) => ({ ...c, [key]: event.target.checked }))
            }
          />
        </label>
      ))}
    </>
  );
}

export function renderSettingsSectionHeading7(ctx: AppCtx) {
  const { setSettings, settings } = ctx;
  return (
    <>
      <div className="settings-section-heading">
        <strong>Acronym & Glossary Manager</strong>
      </div>

      <label className="settings-row settings-toggle">
        <span>
          <strong>Enable acronym manager</strong>
          <small>Run acronym consistency checks on your LaTeX source.</small>
        </span>
        <input
          type="checkbox"
          checked={settings.acronymManagerEnabled}
          onChange={(event) =>
            setSettings((c) => ({
              ...c,
              acronymManagerEnabled: event.target.checked,
            }))
          }
        />
      </label>

      {[
        [
          "checkUndefinedAcronym",
          "Undefined acronyms",
          "Warn when an acronym is used without prior definition.",
        ],
        [
          "checkDuplicateDefinition",
          "Duplicate definitions",
          "Warn if the same acronym is defined multiple times.",
        ],
        [
          "checkUnusedAcronym",
          "Unused acronyms",
          "Warn if an acronym is defined but never used again.",
        ],
        [
          "checkConflictingDefinitions",
          "Conflicting definitions",
          "Warn if different full forms map to the same acronym.",
        ],
      ].map(([key, label, desc]) => (
        <label key={key} className="settings-row settings-toggle">
          <span>
            <strong>{label}</strong>
            <small>{desc}</small>
          </span>
          <input
            type="checkbox"
            checked={getSetting(key, settings)}
            onChange={(event) =>
              setSettings((c) => ({ ...c, [key]: event.target.checked }))
            }
          />
        </label>
      ))}
    </>
  );
}

export function renderSettingsSectionHeading8(ctx: AppCtx) {
  const { setSettings, settings } = ctx;
  return (
    <>
      <div className="settings-section-heading">
        <strong>LaTeX Error Doctor</strong>
      </div>

      <label className="settings-row settings-toggle">
        <span>
          <strong>Enable Error Doctor</strong>
          <small>
            Analyze compile output and provide intelligent error explanations.
          </small>
        </span>
        <input
          type="checkbox"
          checked={settings.errorDoctorEnabled}
          onChange={(event) =>
            setSettings((c) => ({
              ...c,
              errorDoctorEnabled: event.target.checked,
            }))
          }
        />
      </label>

      {[
        [
          "explainErrors",
          "Explain errors",
          "Say in plain words what each LaTeX error means.",
        ],
        ["suggestFixes", "Suggest fixes", "Say how each LaTeX error can be fixed."],
        [
          "autoFixCommon",
          "One-click fixes",
          "Show a button in Problems that fixes simple errors, such as a missing $ or brace.",
        ],
      ].map(([key, label, desc]) => (
        <label key={key} className="settings-row settings-toggle">
          <span>
            <strong>{label}</strong>
            <small>{desc}</small>
          </span>
          <input
            type="checkbox"
            checked={getSetting(key, settings)}
            onChange={(event) =>
              setSettings((c) => ({ ...c, [key]: event.target.checked }))
            }
          />
        </label>
      ))}
    </>
  );
}

export function renderSettingsSectionHeading9(ctx: AppCtx) {
  const { setSettings, settings } = ctx;
  return (
    <>
      <div className="settings-section-heading">
        <strong>Figure → TikZ Converter</strong>
      </div>

      <label className="settings-row settings-toggle">
        <span>
          <strong>Enable TikZ converter</strong>
          <small>Show the Figure → TikZ converter button in the activity bar.</small>
        </span>
        <input
          type="checkbox"
          checked={settings.tikzConverterEnabled}
          onChange={(event) =>
            setSettings((c) => ({
              ...c,
              tikzConverterEnabled: event.target.checked,
            }))
          }
        />
      </label>
    </>
  );
}

export function renderSettingsSectionHeading10(ctx: AppCtx) {
  const { setSettings, settings } = ctx;
  return (
    <>
      <div className="settings-section-heading">
        <strong>Notation Manager</strong>
      </div>

      <label className="settings-row settings-toggle">
        <span>
          <strong>Enable notation manager</strong>
          <small>Show the Notation Manager button in the activity bar.</small>
        </span>
        <input
          type="checkbox"
          checked={settings.notationManagerEnabled}
          onChange={(event) =>
            setSettings((c) => ({
              ...c,
              notationManagerEnabled: event.target.checked,
            }))
          }
        />
      </label>

      <label className="settings-row settings-toggle">
        <span>
          <strong>Detect notation conflicts</strong>
          <small>Flag symbols that are visually or semantically similar.</small>
        </span>
        <input
          type="checkbox"
          checked={settings.detectNotationConflicts}
          onChange={(event) =>
            setSettings((c) => ({
              ...c,
              detectNotationConflicts: event.target.checked,
            }))
          }
        />
      </label>

      <label className="settings-row settings-toggle">
        <span>
          <strong>Detect undefined notation</strong>
          <small>Warn when a symbol is used without a preceding definition.</small>
        </span>
        <input
          type="checkbox"
          checked={settings.detectUndefinedNotation}
          onChange={(event) =>
            setSettings((c) => ({
              ...c,
              detectUndefinedNotation: event.target.checked,
            }))
          }
        />
      </label>
    </>
  );
}
