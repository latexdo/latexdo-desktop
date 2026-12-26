import type { Diagnostic, PdfComplianceSettings } from "../types";
import { findUncitedBibItems } from "./citationAssistant";
import {
  citedKeys,
  countWords,
  finding,
  findUnreferencedFloats,
  viewPaper,
  type PaperView,
} from "./paperView";

const source: Diagnostic["source"] = "pdf-compliance";

const journalClass =
  /^(?:sn-jnl|svjour3?|elsarticle|cas-[sd]c|mdpi|WileyNJD.*|interact)$/i;
const defaultPageLimit = 8;

/** What the abstract is measured in: words the reader sees. */
export function abstractWords(view: PaperView): number {
  return view.abstract
    ? countWords(view.prose.slice(view.abstract.start, view.abstract.end))
    : 0;
}

export function abstractTooLong(
  view: PaperView,
  limit: number,
  from: Diagnostic["source"],
): Diagnostic[] {
  const words = abstractWords(view);
  if (!view.abstract || words <= limit) return [];
  return [
    finding(
      from,
      view.abstract.line,
      `Abstract is ${words} words (limit: ${limit})`,
      "Submission systems often refuse an abstract over the venue's limit.",
      `Cut about ${words - limit} words, or check that your venue allows more.`,
    ),
  ];
}

function checkPageCount(compileOutput: string, maxPages: number): Diagnostic[] {
  // TeX wraps its log at 79 characters, sometimes in the middle of this line,
  // and a rebuild writes it several times; the last one is the final PDF.
  const matches = [
    ...compileOutput.matchAll(/Output written on [\s\S]{1,400}?\((\d+)\s+pages?/g),
  ];
  const pages = Number(matches.at(-1)?.[1] ?? 0);
  if (pages <= maxPages) return [];
  return [
    finding(
      source,
      1,
      `The PDF has ${pages} pages (your limit: ${maxPages})`,
      "The count includes references and appendices, which many venues do not count.",
      "Shorten the paper, or change the page limit in Settings to match your venue.",
    ),
  ];
}

function checkSectionsWithNoCitations(view: PaperView): Diagnostic[] {
  if (view.kind !== "paper") return [];
  // Only these sections are about other people's work. Any other section may
  // rightly cite nothing.
  return view.sections
    .filter(
      (section) =>
        section.level === 2 &&
        /^(?:introduction|related works?|background|state of the art|literature review|(?:background|motivation) and .*|related works? and .*)$/i.test(
          section.title,
        ),
    )
    .filter(
      (section) =>
        countWords(view.prose.slice(section.bodyStart, section.end)) >= 100 &&
        citedKeys(view, section.bodyStart, section.end).size === 0,
    )
    .map((section) =>
      finding(
        source,
        view.lineAt(section.start),
        `"${section.title}" cites nothing`,
        "Readers expect this section to point to existing work.",
        "Cite the work it builds on or compares with.",
      ),
    );
}

function checkType3Fonts(compileOutput: string): Diagnostic[] {
  // pdfTeX lists the fonts it embeds; a .pk file is a bitmap (Type 3) font.
  const bitmap = /[<{/]([\w-]+)\.\d+pk\b/.exec(compileOutput);
  if (!bitmap) return [];
  return [
    finding(
      source,
      1,
      "The PDF contains bitmap (Type 3) fonts",
      `"${bitmap[1]}" was embedded as a bitmap. IEEE and some other publishers refuse Type 3 fonts, and they look blurred when enlarged.`,
      "Add \\usepackage{lmodern}, or install the cm-super fonts, and compile again.",
    ),
  ];
}

export function runPdfComplianceChecks(
  content: string,
  compileOutput: string,
  settings: PdfComplianceSettings,
): Diagnostic[] {
  if (!settings.enabled || !content) return [];
  const view = viewPaper(content);
  const diagnostics: Diagnostic[] = [];
  // Page and abstract limits belong to papers, not to a thesis or a talk.
  // The built-in limit is a conference's: a journal paper is only measured
  // against a limit the person set.
  const journal =
    journalClass.test(view.documentClass?.name ?? "") ||
    Boolean(view.documentClass?.options.includes("journal"));
  if (
    settings.checkPageCount &&
    compileOutput &&
    view.kind === "paper" &&
    !(journal && settings.maxPages === defaultPageLimit)
  )
    diagnostics.push(...checkPageCount(compileOutput, settings.maxPages));
  if (settings.checkUnreferencedFigures)
    diagnostics.push(...findUnreferencedFloats(view, "figure", source));
  if (settings.checkUncitedCitations)
    diagnostics.push(...findUncitedBibItems(view, source));
  if (settings.checkSectionsWithNoCitations)
    diagnostics.push(...checkSectionsWithNoCitations(view));
  if (settings.checkType3Fonts && compileOutput)
    diagnostics.push(...checkType3Fonts(compileOutput));
  if (settings.checkAbstractWordCount && view.kind === "paper")
    diagnostics.push(...abstractTooLong(view, settings.maxAbstractWords, source));
  return diagnostics;
}
