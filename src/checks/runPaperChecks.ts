// Runs the paper checks that are switched on and points each finding at the
// file and line it came from. The Problems panel and the AI assistant both use
// this, so they can never disagree.
import type { LinkedResultsReport } from "../../electron/linkedResults";
import type { CitationEntry } from "../latex/latexIndex";
import type { AppSettings } from "../features/settings/settings";
import type { ConferenceTemplate, Diagnostic } from "../types";
import { runAcronymChecks } from "./acronymManager";
import { runCitationChecks } from "./citationAssistant";
import { runConferenceChecks } from "./conferenceChecker";
import { runLinkedResultChecks } from "./linkedResults";
import { runNotationChecks } from "./notationManager";
import { paperLineOrigin, type PaperSource } from "./paperSource";
import { runPdfComplianceChecks } from "./pdfCompliance";
import { runReproducibilityChecks } from "./reproducibility";
import { runStructureChecks } from "./structureAssistant";

export type PaperCheckCategory =
  | "Venue"
  | "Citations"
  | "Structure"
  | "Linked results"
  | "Reproducibility"
  | "Acronyms"
  | "Notation"
  | "Submission";

export interface PaperCheckInput {
  source: PaperSource;
  settings: AppSettings;
  compileOutput?: string;
  linkedResults?: LinkedResultsReport | null;
  bibliography?: CitationEntry[];
  /** The file named when a finding has no origin. */
  fallbackFile: string;
  /** Told when a check breaks, so it is not taken for one that found nothing. */
  onFailure?: (category: PaperCheckCategory, error: unknown) => void;
}

/**
 * Someone who runs the notation check wants it to look for something. Its options
 * are for Problems and start switched off, which would pass every paper.
 */
export function withNotation(settings: AppSettings): AppSettings {
  return settings.detectNotationConflicts || settings.detectUndefinedNotation
    ? settings
    : { ...settings, detectNotationConflicts: true, detectUndefinedNotation: true };
}

export function runPaperChecks({
  source,
  settings,
  compileOutput = "",
  linkedResults = null,
  bibliography = [],
  fallbackFile,
  onFailure,
}: PaperCheckInput): Diagnostic[] {
  const content = source.text;
  const on = { ...settings, enabled: true };
  const checks: [PaperCheckCategory, boolean, () => Diagnostic[]][] = [
    [
      "Submission",
      settings.pdfComplianceEnabled,
      () => runPdfComplianceChecks(content, compileOutput, on),
    ],
    [
      "Venue",
      settings.conferenceCheckerEnabled,
      () =>
        runConferenceChecks(content, {
          ...on,
          template: settings.conferenceTemplate as ConferenceTemplate,
          customTemplate: settings.conferenceChecker_customTemplate,
        }),
    ],
    [
      "Citations",
      settings.citationAssistantEnabled,
      () => runCitationChecks(content, on, bibliography),
    ],
    [
      "Structure",
      settings.structureAssistantEnabled,
      () => runStructureChecks(content, on),
    ],
    [
      "Linked results",
      settings.reproducibilityEnabled,
      () => runLinkedResultChecks(content, linkedResults),
    ],
    [
      "Reproducibility",
      settings.reproducibilityEnabled,
      () => runReproducibilityChecks(content, on),
    ],
    ["Acronyms", settings.acronymManagerEnabled, () => runAcronymChecks(content, on)],
    [
      "Notation",
      settings.notationManagerEnabled,
      () =>
        runNotationChecks(content, {
          ...on,
          detectSymbols: settings.detectNotation,
          detectConflicts: settings.detectNotationConflicts,
        }).diagnostics,
    ],
  ];

  const seen = new Set<string>();
  const findings: Diagnostic[] = [];
  for (const [category, enabled, run] of checks) {
    if (!enabled) continue;
    let found: Diagnostic[] = [];
    try {
      found = run();
    } catch (error) {
      // One broken check must not take the others down with it.
      console.error(`The ${category} check failed`, error);
      onFailure?.(category, error);
    }
    for (const diagnostic of found) {
      const origin = paperLineOrigin(source, diagnostic.line);
      const located: Diagnostic = {
        ...diagnostic,
        file: origin?.file ?? fallbackFile,
        line: origin?.line ?? diagnostic.line,
        category,
      };
      // Two checks can look at the same thing; the person sees it once, and
      // their own limit (Submission comes first) wins over the venue's.
      const key = `${located.file}:${located.line}:${located.message.replace(/ \(limit: \d+\)$/, "")}`;
      if (seen.has(key)) continue;
      seen.add(key);
      findings.push(located);
    }
  }
  return findings;
}

/** The .bib files a paper names, as project paths. */
export function bibliographyFiles(source: PaperSource, rootFile: string): string[] {
  const folder = rootFile.includes("/") ? rootFile.replace(/\/[^/]*$/, "/") : "";
  const files = new Set<string>();
  for (const match of source.text.matchAll(
    /\\(?:bibliography|addbibresource)\s*(?:\[[^\]]*\])?\s*\{([^{}#]+)\}/g,
  ))
    for (const name of match[1]!.split(",")) {
      const path = name.trim();
      if (path) files.add(folder + (/\.bib$/i.test(path) ? path : `${path}.bib`));
    }
  return [...files];
}
