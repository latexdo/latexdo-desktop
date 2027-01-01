import { cleanup, fireEvent, render } from "@testing-library/react";
import { useState, type ReactNode } from "react";
import { describe, expect, it } from "vitest";
import type { AppCtx } from "../../app/appContext";
import { renderSettingsSectionHeading11 } from "../../app/views/settingsAboutView";
import {
  renderSettingsSectionHeading3,
  renderSettingsSectionHeading4,
  renderSettingsSectionHeading5,
  renderSettingsSectionHeading6,
  renderSettingsSectionHeading7,
  renderSettingsSectionHeading8,
  renderSettingsSectionHeading10,
} from "../../app/views/settingsToolsView";
import { applyErrorDoctorSettings } from "../../checks/errorDoctor";
import { runPaperChecks } from "../../checks/runPaperChecks";
import type { Diagnostic } from "../../types";
import appTests from "../../App.test.tsx?raw";
import { defaultSettings, type AppSettings } from "./settings";

/*
 * What each setting does, held in place: a switch is flipped on its own settings
 * page and its effect is checked, on and off. A new setting must be added here
 * (`coverage` below will not compile without it), so none ships untested.
 */

const filler = (sentences: number) =>
  "the gardener walks along the river and of the trees. ".repeat(sentences);
/** Breaks almost every rule once. */
const flawed = String.raw`\documentclass[conference,12pt]{IEEEtran}
\usepackage[margin=1in]{geometry}
\begin{document}
\title{Watering in Order}
\author{Ada Example}
\maketitle
\begin{abstract}
${filler(30)}
\end{abstract}
\section{Introduction}
${filler(20)}
\section{Related Work}
One earlier tool orders the rounds by season~\cite{a}. ${filler(4)}

${filler(6)}
\section{Approach}
Previous studies have shown that plants dry first. ${filler(20)}

We train a model with a neural network and gradient descent, then the neural network is fine-tuned. The dataset is large. The dataset is clean. The dataset is shared among gardeners.

${filler(20)}

The QRZ is small. The QRZ is fast. The QRZ is simple. A Garden Order Planner (GOP) is used, and the GOP helps. Later a Garden Order Planner (GOP) is used again. A Tree Water Index (TWI) helps, and TWI is low. A Total Weed Income (TWI) is high. One Unused Plant Name (UPN) is here.

See \url{http:/broken.org/x}.
\begin{figure}\caption{A plot.}\label{fig:a}\end{figure}
\begin{table}\caption{A table.}\label{tab:a}\begin{tabular}{l}x\end{tabular}\end{table}
\section{Evaluation}
${filler(20)}
\section{Conclusion}
We are done. The error is 42.7\%.
\bibliographystyle{plain}
\begin{thebibliography}{9}
\bibitem{a} A. Alder, Gardens and their many rivers, 1991.
\bibitem{b} B. Birch, Trees and their many leaves, 1992.
\bibitem{c} C. Cedar, Rivers and their many stones, 1993.
\bibitem{d} D. Dogwood, Stones and their many colours, 1994.
\bibitem{e} D. Dogwood, Stones and their many colours, 1994.
\end{thebibliography}
\end{document}
`;
/** An anonymous paper, for the rules the first one cannot break. */
const hidden = String.raw`\documentclass[conference]{IEEEtran}
\usepackage{fontspec}
\begin{document}
\title{Hidden}
\author{Anonymous Authors}
\maketitle
\section{Introduction}
${filler(50)}

$z + \phi + \varphi$ and $z + \phi$.

\includegraphics{plot.gif}
\section{Evaluation}
We release our tool to everyone. It took 14 minutes. ${filler(50)}
\section{Conclusion}
We are done.
\section*{Acknowledgments}
We thank Example University and the River Fund for their kind help.
\end{document}
`;
const compileOutput =
  "Output written on main.pdf (12 pages, 1 bytes).\n</fonts/pk/ljfour/public/bbm/bbm10.600pk>";

type Key = keyof AppSettings;
type View = (ctx: AppCtx) => ReactNode;

const venue = renderSettingsSectionHeading3;
const citations = renderSettingsSectionHeading4;
const structure = renderSettingsSectionHeading5;
const reproducibility = renderSettingsSectionHeading6;
const acronyms = renderSettingsSectionHeading7;
const errorDoctor = renderSettingsSectionHeading8;
const notation = renderSettingsSectionHeading10;
const submission = renderSettingsSectionHeading11;

/** Each check: its key, page, label, the paper that breaks it, what it reports. */
const checks: [Key, View, string, string, RegExp][] = [
  ["checkMargins", venue, "Margins", flawed, /geometry package changes/],
  ["checkFontSize", venue, "Font size", flawed, /10pt text, not 12pt/],
  ["checkAbstractLength", venue, "Abstract length", hidden, /No abstract found/],
  ["checkKeywords", venue, "Missing keywords", flawed, /No keywords found/],
  ["checkFigureReferences", venue, "Figure references", flawed, /Figure "fig:a"/],
  ["checkTableReferences", venue, "Table references", flawed, /Table "tab:a"/],
  ["checkBibliographyStyle", venue, "Bibliography style", flawed, /not "plain"/],
  ["checkAuthorInfo", venue, "Author information", flawed, /no affiliation/],
  ["checkAnonymousReview", venue, "Anonymous review", hidden, /may reveal the authors/],
  ["checkFigureResolution", venue, "Figure formats", hidden, /cannot include GIF/],
  ["checkCompiler", venue, "Compiler selection", hidden, /fontspec does not work/],

  [
    "detectMissingCitations",
    citations,
    "Detect missing citations",
    flawed,
    /has no citation nearby/,
  ],
  ["detectUnusedEntries", citations, "Detect unused entries", flawed, /never cited/],
  [
    "detectDuplicateReferences",
    citations,
    "Detect duplicate references",
    flawed,
    /"d" and "e" are the same/,
  ],
  ["detectBrokenLinks", citations, "Detect broken links", flawed, /mistyped beginning/],
  ["warnOldCitations", citations, "No recent citations", flawed, /newest work cited/],

  ["checkAbstractStructure", structure, "Abstract structure", flawed, /^Abstract may/],
  [
    "checkIntroductionStructure",
    structure,
    "Introduction structure",
    flawed,
    /^Introduction may/,
  ],
  ["checkRelatedWorkLength", structure, "Related work length", flawed, /is short/],
  [
    "checkResultsDiscussion",
    structure,
    "Results without evidence",
    flawed,
    /has no number, table or figure/,
  ],
  ["checkConclusionClaims", structure, "Numbers match the paper", flawed, /^42\.7%/],

  ["checkCodeLink", reproducibility, "Code availability", flawed, /No link to code/],
  [
    "checkDatasetLink",
    reproducibility,
    "Dataset availability",
    flawed,
    /uses a dataset/,
  ],
  [
    "checkLicenseMentioned",
    reproducibility,
    "License information",
    hidden,
    /names no license/,
  ],
  [
    "checkHyperparameters",
    reproducibility,
    "Hyperparameters",
    flawed,
    /hyperparameters/,
  ],
  ["checkHardwareDetails", reproducibility, "Hardware details", flawed, /No hardware/],
  ["checkRandomSeeds", reproducibility, "Random seeds", flawed, /No random seeds/],
  [
    "checkEvaluationMetrics",
    reproducibility,
    "Evaluation metrics",
    flawed,
    /No evaluation metric/,
  ],

  ["checkUndefinedAcronym", acronyms, "Undefined acronyms", flawed, /"QRZ" may never/],
  [
    "checkDuplicateDefinition",
    acronyms,
    "Duplicate definitions",
    flawed,
    /"GOP" is spelled/,
  ],
  ["checkUnusedAcronym", acronyms, "Unused acronyms", flawed, /"UPN" is introduced/],
  [
    "checkConflictingDefinitions",
    acronyms,
    "Conflicting definitions",
    flawed,
    /"TWI" stands for two/,
  ],

  [
    "detectNotationConflicts",
    notation,
    "Detect notation conflicts",
    hidden,
    /Both .*phi.* are used/,
  ],
  [
    "detectUndefinedNotation",
    notation,
    "Detect undefined notation",
    hidden,
    /\$z\$ may never be introduced/,
  ],

  ["checkPageCount", submission, "Check page count", flawed, /has 12 pages/],
  [
    "checkUnreferencedFigures",
    submission,
    "Check unreferenced figures",
    flawed,
    /Figure "fig:a"/,
  ],
  [
    "checkUncitedCitations",
    submission,
    "Check uncited citations",
    flawed,
    /never cited/,
  ],
  [
    "checkSectionsWithNoCitations",
    submission,
    "Check sections with no citations",
    flawed,
    /"Introduction" cites nothing/,
  ],
  [
    "checkType3Fonts",
    submission,
    "Check for Type 3 fonts",
    flawed,
    /bitmap \(Type 3\)/,
  ],
  [
    "checkAbstractWordCount",
    submission,
    "Check abstract word count",
    flawed,
    /Abstract is 300 words \(limit: 250\)/,
  ],
];

/** The switch of each group: key, page, label, its findings' category, a check. */
const groups: [Key, View, string, string, Key][] = [
  [
    "conferenceCheckerEnabled",
    venue,
    "Enable conference checker",
    "Venue",
    "checkMargins",
  ],
  [
    "citationAssistantEnabled",
    citations,
    "Enable citation assistant",
    "Citations",
    "detectBrokenLinks",
  ],
  [
    "structureAssistantEnabled",
    structure,
    "Enable structure assistant",
    "Structure",
    "checkAbstractStructure",
  ],
  [
    "reproducibilityEnabled",
    reproducibility,
    "Enable reproducibility checks",
    "Reproducibility",
    "checkCodeLink",
  ],
  [
    "acronymManagerEnabled",
    acronyms,
    "Enable acronym manager",
    "Acronyms",
    "checkUndefinedAcronym",
  ],
  [
    "notationManagerEnabled",
    notation,
    "Enable notation manager",
    "Notation",
    "detectUndefinedNotation",
  ],
  [
    "pdfComplianceEnabled",
    submission,
    "Enable PDF compliance checks",
    "Submission",
    "checkPageCount",
  ],
];

const groupOf = new Map(groups.map(([key, page]) => [page, key]));

function find(paper: string, settings: AppSettings): Diagnostic[] {
  return runPaperChecks({
    source: {
      text: paper,
      origins: paper
        .split("\n")
        .map((_, line) => ({ file: "main.tex", line: line + 1 })),
    },
    settings,
    compileOutput,
    fallbackFile: "main.tex",
  });
}

const messages = (paper: string, settings: AppSettings) =>
  find(paper, settings).map((item) => item.message);

/** Every group and check off, except those named. */
function only(...keys: Key[]): AppSettings {
  const settings: Record<string, unknown> = { ...defaultSettings };
  for (const [key] of [...checks, ...groups]) settings[key] = keys.includes(key as Key);
  return settings as unknown as AppSettings;
}

function openPage(view: View, initial: AppSettings) {
  let current = initial;
  function Page() {
    const [settings, setSettings] = useState(initial);
    current = settings;
    return <>{view({ settings, setSettings } as unknown as AppCtx)}</>;
  }
  const { container } = render(<Page />);
  const control = <T extends Element>(label: string, selector = "input"): T => {
    const row = [...container.querySelectorAll(".settings-row")].find(
      (item) => item.querySelector("strong")?.textContent === label,
    );
    const element = row?.querySelector<T>(selector);
    if (!element) throw new Error(`No "${label}" on this settings page`);
    return element;
  };
  return {
    container,
    control,
    settings: () => current,
    flip: (label: string) => fireEvent.click(control(label)),
  };
}

describe("each paper check", () => {
  it.each(checks)(
    "%s: its switch turns it on and off",
    (key, view, label, paper, says) => {
      const page = openPage(view, only(groupOf.get(view)!));
      expect(page.control<HTMLInputElement>(label).checked).toBe(false);
      expect(messages(paper, page.settings())).toEqual([]);

      page.flip(label);
      expect(page.settings()[key]).toBe(true);
      const found = messages(paper, page.settings());
      expect(found.length).toBeGreaterThan(0);
      for (const message of found)
        if (says.source.startsWith("^")) expect(message).toMatch(says);
      expect(found.some((message) => says.test(message))).toBe(true);

      page.flip(label);
      expect(messages(paper, page.settings())).toEqual([]);
    },
  );

  it.each(checks)(
    "%s: turned off, every other check still works",
    (key, view, label, paper) => {
      const all = only(
        ...checks.map(([name]) => name),
        ...groups.map(([name]) => name),
      );
      const own = new Set(messages(paper, only(groupOf.get(view)!, key)));
      const page = openPage(view, all);
      page.flip(label);
      const left = messages(paper, page.settings());
      const missing = messages(paper, all).filter((message) => !left.includes(message));
      for (const message of missing) expect(own).toContain(message);
    },
  );
});

describe("each group of checks", () => {
  it.each(groups)(
    "%s: its switch silences the group",
    (key, view, label, category, check) => {
      const paper = check === "detectUndefinedNotation" ? hidden : flawed;
      const page = openPage(view, only(key, check));
      expect(find(paper, page.settings()).map((item) => item.category)).toContain(
        category,
      );
      page.flip(label);
      expect(page.settings()[key]).toBe(false);
      expect(find(paper, page.settings())).toEqual([]);
      page.flip(label);
      expect(find(paper, page.settings()).map((item) => item.category)).toContain(
        category,
      );
    },
  );
});

describe("the limits and the venue", () => {
  it("maxPages: the page limit decides", () => {
    const page = openPage(submission, only("pdfComplianceEnabled", "checkPageCount"));
    const field = page.control("Maximum pages");
    fireEvent.change(field, { target: { value: "11" } });
    expect(messages(flawed, page.settings())[0]).toContain("your limit: 11");
    fireEvent.change(field, { target: { value: "12" } });
    expect(messages(flawed, page.settings())).toEqual([]);
  });

  it("maxAbstractWords: the word limit decides", () => {
    const page = openPage(
      submission,
      only("pdfComplianceEnabled", "checkAbstractWordCount"),
    );
    const field = page.control("Max abstract words");
    fireEvent.change(field, { target: { value: "299" } });
    expect(messages(flawed, page.settings())[0]).toContain("limit: 299");
    fireEvent.change(field, { target: { value: "300" } });
    expect(messages(flawed, page.settings())).toEqual([]);
  });

  const plain = flawed.replace(/^\\documentclass.*$/m, "\\documentclass{article}");

  it.each([
    ["auto", null],
    ["ieee", "IEEE"],
    ["acm", "ACM"],
    ["springer", "Springer"],
    ["elsevier", "Elsevier"],
    ["neurips", "NeurIPS"],
    ["cvpr", "CVPR"],
  ])("conferenceTemplate: %s applies its own rules", (template, name) => {
    const page = openPage(venue, only("conferenceCheckerEnabled", "checkMargins"));
    fireEvent.change(page.control("Select template", "select"), {
      target: { value: template },
    });
    expect(messages(plain, page.settings())).toEqual(
      name ? [`The geometry package changes the ${name} page layout`] : [],
    );
  });

  it("conferenceChecker_customTemplate: the pasted class decides", () => {
    const page = openPage(venue, only("conferenceCheckerEnabled", "checkMargins"));
    fireEvent.change(page.control("Select template", "select"), {
      target: { value: "custom" },
    });
    expect(messages(plain, page.settings())).toEqual([]);
    fireEvent.change(page.control("Custom template"), {
      target: { value: "\\documentclass{acmart}" },
    });
    expect(messages(plain, page.settings())).toEqual([
      "The geometry package changes the ACM page layout",
    ]);
  });
});

describe("Error Doctor", () => {
  const problem: Diagnostic = {
    severity: "error",
    message: "Missing $",
    line: 1,
    detail: "why",
    suggestion: "how",
    fixes: [{ title: "Add $", edits: [] }],
  } as unknown as Diagnostic;
  const shown = (settings: AppSettings) => {
    const [item] = applyErrorDoctorSettings([problem], {
      ...settings,
      enabled: settings.errorDoctorEnabled,
    });
    return { detail: item!.detail, suggestion: item!.suggestion, fixes: item!.fixes };
  };
  const everything = { detail: "why", suggestion: "how", fixes: problem.fixes };

  it.each([
    ["explainErrors", "Explain errors", { ...everything, detail: undefined }],
    ["suggestFixes", "Suggest fixes", { ...everything, suggestion: undefined }],
    ["autoFixCommon", "One-click fixes", { ...everything, fixes: undefined }],
    [
      "errorDoctorEnabled",
      "Enable Error Doctor",
      { detail: undefined, suggestion: undefined, fixes: undefined },
    ],
  ] as const)("%s: turned off, only its help goes", (key, label, without) => {
    const page = openPage(errorDoctor, defaultSettings);
    expect(shown(page.settings())).toEqual(everything);
    page.flip(label);
    expect(page.settings()[key]).toBe(false);
    expect(shown(page.settings())).toEqual(without);
    page.flip(label);
    expect(shown(page.settings())).toEqual(everything);
  });
});

/**
 * Where each setting's effect is tested. "app" ones are flipped in the running
 * app, in App.test.tsx. "none" ones have no control and must not get one until
 * they do something.
 */
type Coverage = "here" | "app" | "none";
const coverage: Record<Key, Coverage> = {
  builtInToolsVersion: "none",
  legalAccepted: "none",
  legalAcceptedAt: "none",
  legalPolicyVersion: "none",
  colorTheme: "app",
  customColors: "app",
  colorSlot: "app",
  colorIcon: "app",
  appearanceMode: "app",
  pdfReadingTheme: "app",
  defaultEngine: "app",
  livePreview: "app",
  pdfStamp: "app",
  editorFontSize: "app",
  wordWrap: "app",
  minimap: "app",
  wordCompletion: "app",
  intelligentCompletion: "app",
  inlineBlame: "app",
  showRawLatex: "app",
  featureTips: "app",
  readPapersAloud: "app",
  speakToWrite: "app",
  easyReading: "app",
  largeText: "app",
  largePointer: "app",
  largeControls: "app",
  clearFocus: "app",
  highContrast: "app",
  reduceMotion: "app",
  screenReader: "app",
  projectTreeIgnoredNames: "app",
  projectTreeMaxDepth: "app",
  projectTreeMaxEntries: "app",
  conferenceCheckerEnabled: "here",
  conferenceTemplate: "here",
  conferenceChecker_customTemplate: "here",
  checkMargins: "here",
  checkFontSize: "here",
  checkAbstractLength: "here",
  checkKeywords: "here",
  checkFigureReferences: "here",
  checkTableReferences: "here",
  checkBibliographyStyle: "here",
  checkPageLimit: "none",
  checkAuthorInfo: "here",
  checkAnonymousReview: "here",
  checkFigureResolution: "here",
  checkEmbeddedFonts: "none",
  checkCompiler: "here",
  projectBibliographyEnabled: "none",
  citationAssistantEnabled: "here",
  detectMissingCitations: "here",
  detectUnusedEntries: "here",
  detectDuplicateReferences: "here",
  detectBrokenLinks: "here",
  suggestCitationKeys: "none",
  importMetadataSources: "none",
  warnOldCitations: "here",
  structureAssistantEnabled: "here",
  checkAbstractStructure: "here",
  checkIntroductionStructure: "here",
  checkRelatedWorkLength: "here",
  checkMethodReproducibility: "none",
  checkResultsDiscussion: "here",
  checkConclusionClaims: "here",
  reproducibilityEnabled: "here",
  checkCodeLink: "here",
  checkDatasetLink: "here",
  checkLicenseMentioned: "here",
  checkHyperparameters: "here",
  checkHardwareDetails: "here",
  checkRandomSeeds: "here",
  checkEvaluationMetrics: "here",
  acronymManagerEnabled: "here",
  checkUndefinedAcronym: "here",
  checkDuplicateDefinition: "here",
  checkUnusedAcronym: "here",
  checkConflictingDefinitions: "here",
  errorDoctorEnabled: "here",
  explainErrors: "here",
  suggestFixes: "here",
  autoFixCommon: "here",
  tableGeneratorEnabled: "app",
  tikzConverterEnabled: "app",
  tikzConverterAutoOpen: "none",
  notationManagerEnabled: "here",
  detectNotation: "none",
  detectNotationConflicts: "here",
  detectUndefinedNotation: "here",
  pdfComplianceEnabled: "here",
  checkPageCount: "here",
  maxPages: "here",
  checkUnreferencedFigures: "here",
  checkUncitedCitations: "here",
  checkSectionsWithNoCitations: "here",
  checkType3Fonts: "here",
  checkAbstractWordCount: "here",
  maxAbstractWords: "here",
};

describe("the list of settings", () => {
  it("has an effect test for every setting", () => {
    expect(Object.keys(coverage).sort()).toEqual(Object.keys(defaultSettings).sort());
    const here = [...checks, ...groups].map(([key]) => key as string);
    here.push(
      "maxPages",
      "maxAbstractWords",
      "conferenceTemplate",
      "conferenceChecker_customTemplate",
      "errorDoctorEnabled",
      "explainErrors",
      "suggestFixes",
      "autoFixCommon",
    );
    for (const [key, where] of Object.entries(coverage)) {
      if (where === "here") expect(here).toContain(key);
      if (where === "app") expect(appTests).toContain(`"setting ${key}:`);
    }
  });

  it("shows no switch without a tested effect", () => {
    const tested = new Set<string>(
      [...checks, ...groups].map(([, , label]) => label as string),
    );
    for (const label of [
      "Explain errors",
      "Suggest fixes",
      "One-click fixes",
      "Enable Error Doctor",
    ])
      tested.add(label);
    for (const view of [...groupOf.keys(), errorDoctor]) {
      const { container } = openPage(view, defaultSettings);
      const labels = [...container.querySelectorAll('input[type="checkbox"]')].map(
        (box) => box.closest(".settings-row")?.querySelector("strong")?.textContent,
      );
      expect(labels.filter((label) => !tested.has(label ?? ""))).toEqual([]);
      cleanup();
    }
  });

  // Changing what new users get must be a decision, not a side effect.
  it("starts with these values", () => {
    const {
      projectTreeIgnoredNames,
      legalPolicyVersion: _policy,
      ...values
    } = defaultSettings;
    const on = Object.entries(values)
      .filter(([, value]) => value === true)
      .map(([key]) => key);
    const off = Object.entries(values)
      .filter(([, value]) => value === false)
      .map(([key]) => key);
    const rest = Object.fromEntries(
      Object.entries(values).filter(([, value]) => typeof value !== "boolean"),
    );
    expect({ on, off, rest, projectTreeIgnoredNames }).toMatchInlineSnapshot(`
      {
        "off": [
          "legalAccepted",
          "livePreview",
          "pdfStamp",
          "intelligentCompletion",
          "readPapersAloud",
          "speakToWrite",
          "easyReading",
          "largeText",
          "largePointer",
          "largeControls",
          "clearFocus",
          "highContrast",
          "reduceMotion",
          "screenReader",
          "projectBibliographyEnabled",
          "suggestCitationKeys",
          "importMetadataSources",
          "warnOldCitations",
          "tikzConverterAutoOpen",
          "detectNotation",
          "detectNotationConflicts",
          "detectUndefinedNotation",
        ],
        "on": [
          "colorIcon",
          "wordWrap",
          "minimap",
          "wordCompletion",
          "inlineBlame",
          "showRawLatex",
          "featureTips",
          "conferenceCheckerEnabled",
          "checkMargins",
          "checkFontSize",
          "checkAbstractLength",
          "checkKeywords",
          "checkFigureReferences",
          "checkTableReferences",
          "checkBibliographyStyle",
          "checkPageLimit",
          "checkAuthorInfo",
          "checkAnonymousReview",
          "checkFigureResolution",
          "checkEmbeddedFonts",
          "checkCompiler",
          "citationAssistantEnabled",
          "detectMissingCitations",
          "detectUnusedEntries",
          "detectDuplicateReferences",
          "detectBrokenLinks",
          "structureAssistantEnabled",
          "checkAbstractStructure",
          "checkIntroductionStructure",
          "checkRelatedWorkLength",
          "checkMethodReproducibility",
          "checkResultsDiscussion",
          "checkConclusionClaims",
          "reproducibilityEnabled",
          "checkCodeLink",
          "checkDatasetLink",
          "checkLicenseMentioned",
          "checkHyperparameters",
          "checkHardwareDetails",
          "checkRandomSeeds",
          "checkEvaluationMetrics",
          "acronymManagerEnabled",
          "checkUndefinedAcronym",
          "checkDuplicateDefinition",
          "checkUnusedAcronym",
          "checkConflictingDefinitions",
          "errorDoctorEnabled",
          "explainErrors",
          "suggestFixes",
          "autoFixCommon",
          "tableGeneratorEnabled",
          "tikzConverterEnabled",
          "notationManagerEnabled",
          "pdfComplianceEnabled",
          "checkPageCount",
          "checkUnreferencedFigures",
          "checkUncitedCitations",
          "checkSectionsWithNoCitations",
          "checkType3Fonts",
          "checkAbstractWordCount",
        ],
        "projectTreeIgnoredNames": [
          ".git",
          ".latexdo",
          "node_modules",
          "dist",
          "dist-electron",
          "release",
          "coverage",
          "out",
          ".cache",
        ],
        "rest": {
          "appearanceMode": "light",
          "builtInToolsVersion": 2,
          "colorSlot": 0,
          "colorTheme": "graphite",
          "conferenceChecker_customTemplate": "",
          "conferenceTemplate": "auto",
          "customColors": [],
          "defaultEngine": "pdflatex",
          "editorFontSize": 13.5,
          "legalAcceptedAt": "",
          "maxAbstractWords": 250,
          "maxPages": 8,
          "pdfReadingTheme": "original",
          "projectTreeMaxDepth": 8,
          "projectTreeMaxEntries": 5000,
        },
      }
    `);
  });
});
