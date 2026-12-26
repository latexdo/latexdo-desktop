import { defaultSettings, type AppSettings } from "../../features/settings/settings";
import type { Diagnostic } from "../../types";
import { runPaperChecks } from "../runPaperChecks";
import type { PaperCheckInput } from "../runPaperChecks";

/** Neutral English text with no trigger word, number or abbreviation. */
export const words = (count: number) =>
  Array.from({ length: Math.ceil(count / 10) }, () =>
    "the gardener walks along the river and of the trees.".trim(),
  ).join(" ");

export const abstract =
  "Gardeners often struggle to water many plants evenly. We present Sprout, a small " +
  "planner that orders the rounds by soil and by season, so that the plants that dry " +
  "first are visited first. In a trial in several gardens, the rounds were shorter and " +
  "the plants stayed healthier. The results suggest that a simple order helps more than " +
  "extra water, and that gardeners accept it after a short while and keep using it.";

export interface PaperParts {
  documentClass?: string;
  preamble?: string;
  front?: string;
  abstract?: string;
  introduction?: string;
  body?: string;
  conclusion?: string;
  end?: string;
}

/** A complete, unremarkable paper: every check should stay silent on it. */
export function paper(parts: PaperParts = {}): string {
  return [
    parts.documentClass ?? "\\documentclass[conference]{IEEEtran}",
    parts.preamble ?? "",
    "\\begin{document}",
    "\\title{Watering in Order}",
    parts.front ??
      "\\author{\\IEEEauthorblockN{Ada Example}\\IEEEauthorblockA{University of Somewhere}}",
    "\\maketitle",
    "\\begin{abstract}",
    parts.abstract ?? abstract,
    "\\end{abstract}",
    "\\begin{IEEEkeywords}gardens, planning\\end{IEEEkeywords}",
    "\\section{Introduction}\\label{sec:intro}",
    parts.introduction ??
      `Watering is hard to plan~\\cite{green2021}. We present a planner. ${words(150)}`,
    "\\section{Approach}",
    words(300),
    parts.body ?? "",
    "\\section{Evaluation}",
    `${words(400)} It took 14 minutes. The code is available at \\url{https://github.com/example/sprout}.`,
    "\\section{Conclusion}",
    parts.conclusion ?? "We presented a planner for watering rounds.",
    parts.end ?? "\\bibliographystyle{IEEEtran}\n\\bibliography{refs}",
    "\\end{document}",
  ].join("\n");
}

const everything: Partial<AppSettings> = {
  warnOldCitations: true,
  detectNotation: true,
  detectNotationConflicts: true,
  detectUndefinedNotation: true,
};

/** Every check switched on, run the way the app runs them. */
export function check(
  text: string,
  settings: Partial<AppSettings> = {},
  input: Partial<PaperCheckInput> = {},
): Diagnostic[] {
  return runPaperChecks({
    source: {
      text,
      origins: text
        .split("\n")
        .map((_, index) => ({ file: "main.tex", line: index + 1 })),
    },
    settings: { ...defaultSettings, ...everything, ...settings },
    fallbackFile: "main.tex",
    ...input,
  });
}

export const messages = (
  text: string,
  ...rest: [Partial<AppSettings>?, Partial<PaperCheckInput>?]
) => check(text, ...rest).map((item) => item.message);
