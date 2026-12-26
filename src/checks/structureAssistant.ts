import type { Diagnostic, StructureAssistantSettings } from "../types";
import {
  blank,
  citedKeys,
  countWords,
  finding,
  viewPaper,
  type PaperView,
} from "./paperView";

// These rules look for words, not meaning. They stay silent when any usual
// wording is present, and say "may" when nothing is, because the paper can
// always make the point in words no list has.
const problemWords =
  /\b(?:problem\w*|challeng\w*|limit(?:s|ed|ations?|ing)?|issues?|gaps?|remain\w*|lack\w*|fail\w*|difficult\w*|hard(?:er)?|cost(?:ly|s)?|expensive|tedious|error-prone|errors?|un(?:clear|known|explored|derexplored|reliable|safe)|under-?(?:explored|studied)|little|few|however|but|yet|despite|although|though|while|whereas|cannot|not|no|need\w*|requir\w*|questions?|risk\w*|threat\w*|struggl\w*|suffer\w*|bugs?|defects?|faults?|vulnerab\w*|inconsisten\w*|incomplete|without|scattered|fragmented|slow|poor\w*|neglect\w*|overlook\w*|ignor\w*|rarely|seldom|only|critical|crucial)\b/i;
const approachWords =
  /\b(?:we|our|this (?:paper|work|article|study|report|survey|chapter|tool)|here|approach\w*|method\w*|propos\w*|present\w*|introduc\w*|develop\w*|design\w*|implement\w*|framework|technique|algorithm|tool|stud(?:y|ied|ies)|survey\w*|analy[sz]\w*|investigat\w*|describ\w*)\b/i;
const resultWords =
  /\b(?:results?|show\w*|find(?:s|ings?)?|found|achiev\w*|demonstrat\w*|improv\w*|outperform\w*|reduc\w*|increas\w*|decreas\w*|reveal\w*|indicat\w*|observ\w*|evaluat\w*|confirm\w*|suggest\w*|identif\w*|report\w*|percent|conclu\w*|prov(?:e|es|ed|en)|validat\w*|enabl\w*|allow\w*|provid\w*|support\w*|help\w*|lead\w*|highlight\w*|contribut\w*|yield\w*)\b|\d/i;
const contributionWords =
  /\b(?:contribut\w*|we|our|this (?:paper|work|article|study|report|survey|tool)|propos\w*|present\w*|introduc\w*)\b/i;

const lookedForWords =
  "LatexDo looks for usual wording and cannot judge meaning. If the text already says this another way, ignore this.";

function report(line: number, message: string, detail: string, suggestion: string) {
  return finding("structure-assistant", line, message, detail, suggestion);
}

function checkAbstractStructure(view: PaperView): Diagnostic[] {
  const { abstract } = view;
  if (!abstract || !view.english) return [];
  const text = view.prose.slice(abstract.start, abstract.end);
  // A stub is still being written.
  if (countWords(text) < 60) return [];
  const parts: [RegExp, string, string][] = [
    [
      problemWords,
      "Abstract may not say what problem it addresses",
      "Say in a sentence what is missing, difficult or unknown today.",
    ],
    [
      approachWords,
      "Abstract may not say what the paper does",
      "Say in a sentence what you did, built or studied.",
    ],
    [
      resultWords,
      "Abstract may not say what came out of the work",
      "Say in a sentence what you found, with the main number if there is one.",
    ],
  ];
  return parts
    .filter(([pattern]) => !pattern.test(text))
    .map(([, message, suggestion]) =>
      report(abstract.line, message, lookedForWords, suggestion),
    );
}

function checkIntroductionStructure(view: PaperView): Diagnostic[] {
  if (!view.english) return [];
  const section = view.sections.find((item) => /^introduction\b/i.test(item.title));
  if (!section) return [];
  const text = view.prose.slice(section.bodyStart, section.end);
  if (countWords(text) < 150) return [];
  const line = view.lineAt(section.start);
  const diagnostics: Diagnostic[] = [];
  if (!problemWords.test(text))
    diagnostics.push(
      report(
        line,
        "Introduction may not say what is missing today",
        lookedForWords,
        "Say what existing work does not solve, so readers see why the paper is needed.",
      ),
    );
  if (!contributionWords.test(text))
    diagnostics.push(
      report(
        line,
        "Introduction may not say what the paper contributes",
        lookedForWords,
        'Say what the paper adds, e.g. "We present …" or "This paper contributes …".',
      ),
    );
  return diagnostics;
}

function checkRelatedWork(view: PaperView): Diagnostic[] {
  const section = view.sections.find((item) =>
    /^(?:related works?|(?:background|motivation) and related works?|related works? and .*|state of the art|literature review)$/i.test(
      item.title,
    ),
  );
  if (!section) return [];
  const words = countWords(view.prose.slice(section.bodyStart, section.end));
  const works = citedKeys(view, section.bodyStart, section.end).size;
  // An empty section is a placeholder; a section citing nothing is reported
  // with the other sections that have no citations.
  if (words < 30 || words >= 150 || works === 0 || works >= 5) return [];
  return [
    report(
      view.lineAt(section.start),
      `"${section.title}" is short: ${words} words, ${works} cited ${works === 1 ? "work" : "works"}`,
      "Reviewers often ask how a paper differs from the closest existing work.",
      "Add the closest works and say how yours differs from each.",
    ),
  ];
}

function checkResults(view: PaperView): Diagnostic[] {
  return view.sections
    .filter(
      (section) =>
        section.level === 2 &&
        /^(?:(?:experimental |evaluation )?results?(?: and (?:discussion|analysis))?|(?:experimental |empirical )?evaluation|experiments?)$/i.test(
          section.title,
        ),
    )
    .filter((section) => {
      const code = view.body.slice(section.bodyStart, section.end);
      return (
        countWords(view.prose.slice(section.bodyStart, section.end)) >= 150 &&
        !/\d/.test(view.prose.slice(section.bodyStart, section.end)) &&
        !/\$|\\\(|\\\[|\\(?:begin\s*\{(?:.*?table|.*?figure|tabular|equation|align|longtable)|includegraphics|input|include|result)\b/.test(
          code,
        )
      );
    })
    .map((section) =>
      report(
        view.lineAt(section.start),
        `"${section.title}" has no number, table or figure`,
        "The section is all text, so readers cannot check how large an effect is.",
        "Add the measurements, or a table or figure that shows them.",
      ),
    );
}

interface PaperNumber {
  text: string;
  value: number;
  decimals: number;
  percent: boolean;
  start: number;
}

const numberPattern =
  /(?<![\w.\\#-])(\d{1,3}(?:(?:,|\{,\}|\\,|~)\d{3})+(?!\d)|\d+)(\.\d+)?(?:\s|~|\\,|\$|\})*(\\%|percent\b|per cent\b)?/g;

function readNumbers(code: string, offset = 0): PaperNumber[] {
  return [...code.matchAll(numberPattern)].map((match) => {
    const text = match[1]!.replace(/\D/g, "") + (match[2] ?? "");
    return {
      text: match[1]!.replace(/\{,\}|\\,|~/g, ",") + (match[2] ?? ""),
      value: Number(text),
      decimals: (match[2]?.length ?? 1) - 1,
      percent: Boolean(match[3]),
      start: offset + match.index,
    };
  });
}

/** Text whose digits are results: no keys, labels, addresses or sizes. */
function withoutKeys(code: string): string {
  return code
    .replace(
      /\\(?:[A-Za-z]*(?:cite|ref)[A-Za-z]*|label|url|href|input|include|includegraphics|vspace|hspace|setlength|fontsize|usepackage)\*?\s*(?:\[[^\]]*\]\s*)*\{[^{}]*\}(?:\{[^{}]*\})?/gi,
      blank,
    )
    .replace(/\\(?:[A-Za-z]+)\d/g, blank);
}

function sameNumber(claimed: PaperNumber, other: PaperNumber): boolean {
  const close = (value: number) =>
    Math.abs(value - claimed.value) <= 0.5 * 10 ** -claimed.decimals + 1e-9;
  // 87% in the abstract may be 87.3% or 0.873 in the table.
  return close(other.value) || (claimed.percent && close(other.value * 100));
}

function checkRepeatedNumbers(view: PaperView): Diagnostic[] {
  const conclusion = view.sections.find((section) =>
    /^(?:conclusions?|concluding remarks|summary)(?: (?:and|&) .*)?$/i.test(
      section.title,
    ),
  );
  const parts: [string, { start: number; end: number } | null][] = [
    ["abstract", view.abstract],
    [
      "conclusion",
      conclusion && conclusion !== view.sections[0]
        ? { start: conclusion.bodyStart, end: conclusion.end }
        : null,
    ],
  ];
  const documentStart = Math.max(0, view.code.search(/\\begin\s*\{document\}/));
  const diagnostics: Diagnostic[] = [];
  for (const [name, part] of parts) {
    if (!part) continue;
    // Macro definitions count: \newcommand{\cases}{175} is where 175 lives.
    const rest = withoutKeys(
      view.code.slice(0, part.start) +
        blank(view.code.slice(part.start, part.end)) +
        view.code.slice(part.end),
    );
    // With little else written there is nothing to compare with yet.
    if (countWords(view.prose.slice(documentStart)) < 800) continue;
    const elsewhere = readNumbers(rest);
    const text = withoutKeys(view.body.slice(part.start, part.end));
    const seen = new Set<string>();
    for (const claimed of readNumbers(text, part.start)) {
      const before = view.body.slice(Math.max(0, claimed.start - 40), claimed.start);
      if (
        seen.has(claimed.text) ||
        // Small counts are written as words elsewhere; years are not results.
        (!claimed.percent && !claimed.decimals && claimed.value <= 20) ||
        (!claimed.percent &&
          !claimed.decimals &&
          claimed.value >= 1900 &&
          claimed.value <= 2100 &&
          !claimed.text.includes(",")) ||
        // "Java 17" and "GPT 4.1" are names; "over 1,000" is a round figure.
        /[A-Z][\w+#-]*(?:\\xspace)?[}\s~]*\$?$/.test(before) ||
        /\\[A-Za-z]+[\s{}]*$/.test(before) ||
        /\b(?:over|than|about|around|nearly|almost|roughly|approximately|some|least|most|to|version|v)[\s~$]*$|[~≈<>–-][\s$]*$|\\(?:sim|approx|times)\s*$/i.test(
          before,
        )
      )
        continue;
      seen.add(claimed.text);
      if (elsewhere.some((other) => sameNumber(claimed, other))) continue;
      const shown = `${claimed.text}${claimed.percent ? "%" : ""}`;
      diagnostics.push(
        report(
          view.lineAt(claimed.start),
          `${shown} appears in the ${name} but nowhere else in the paper`,
          `LatexDo compared the ${name} with the rest of the LaTeX source, allowing for rounding. A number that is computed from others or shown only inside an image is not found this way.`,
          "Check that it still matches your latest results, and give it where the result is reported.",
        ),
      );
    }
  }
  return diagnostics;
}

export function runStructureChecks(
  content: string,
  settings: StructureAssistantSettings,
): Diagnostic[] {
  if (!settings.enabled || !content) return [];
  const view = viewPaper(content);
  // A thesis, CV, letter or slide deck does not follow a paper's structure.
  if (view.kind !== "paper") return [];
  const diagnostics: Diagnostic[] = [];
  if (settings.checkAbstractStructure)
    diagnostics.push(...checkAbstractStructure(view));
  if (settings.checkIntroductionStructure)
    diagnostics.push(...checkIntroductionStructure(view));
  if (settings.checkRelatedWorkLength) diagnostics.push(...checkRelatedWork(view));
  if (settings.checkResultsDiscussion) diagnostics.push(...checkResults(view));
  if (settings.checkConclusionClaims) diagnostics.push(...checkRepeatedNumbers(view));
  return diagnostics;
}
