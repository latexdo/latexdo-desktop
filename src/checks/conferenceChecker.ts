import type {
  ConferenceCheckerSettings,
  ConferenceTemplate,
  Diagnostic,
} from "../types";
import {
  countWords,
  finding,
  findUnreferencedFloats,
  readGroup,
  viewPaper,
  type PaperView,
} from "./paperView";
import { abstractTooLong, abstractWords } from "./pdfCompliance";

type Venue = Exclude<ConferenceTemplate, "auto" | "custom">;

const venueNames: Record<Venue, string> = {
  ieee: "IEEE",
  acm: "ACM",
  springer: "Springer",
  elsevier: "Elsevier",
  neurips: "NeurIPS",
  cvpr: "CVPR",
};

const report = (line: number, message: string, detail: string, suggestion: string) =>
  finding("latex", line, message, detail, suggestion);

const templateClasses: [RegExp, Venue][] = [
  [/^(?:IEEEtran|IEEEconf)$/i, "ieee"],
  [/^(?:acmart|sig-alternate.*)$/i, "acm"],
  [/^(?:sn-jnl|svjour3?|llncs)$/i, "springer"],
  [/^(?:elsarticle|cas-[sd]c)$/i, "elsevier"],
  [/^neurips/i, "neurips"],
  [/^cvpr/i, "cvpr"],
];

/** The venue implied by the paper's active \documentclass, if known. */
export function detectConferenceTemplate(content: string): Venue | null {
  const { documentClass, body } = viewPaper(content);
  if (!documentClass) return null;
  for (const [pattern, venue] of templateClasses)
    if (pattern.test(documentClass.name)) return venue;
  // NeurIPS and CVPR ship a package that is loaded on top of article.
  const style = /\\usepackage\s*(?:\[[^\]]*\])?\s*\{(neurips|cvpr)[^}]*\}/i.exec(body);
  return style ? (style[1]!.toLowerCase() as Venue) : null;
}

function checkMargins(view: PaperView, venue: Venue): Diagnostic[] {
  // Inside the document these lengths are read, not set: 0.5\textwidth.
  const start = view.body.search(/\\begin\s*\{document\}/);
  const preamble = start >= 0 ? view.body.slice(0, start) : view.body;
  const changes = [
    ...preamble.matchAll(
      /\\usepackage\s*\[([^\]]*(?:margin|left|right|top|bottom|width|height)[^\]]*)\]\s*\{geometry\}|\\geometry\s*\{|\\(?:setlength|addtolength)\s*\{?\s*\\(textwidth|textheight|oddsidemargin|evensidemargin|topmargin|hoffset|voffset|columnsep)\b|\\(oddsidemargin|evensidemargin|topmargin|hoffset|voffset|textwidth|textheight)\s*=?\s*-?[\d.]+\s*(?:pt|cm|mm|in|em)\b/g,
    ),
  ];
  return changes.map((change) => {
    const length = change[2] ?? change[3];
    return report(
      view.lineAt(change.index),
      length
        ? `\\${length} changes the ${venueNames[venue]} page layout`
        : `The geometry package changes the ${venueNames[venue]} page layout`,
      `The ${venueNames[venue]} class sets the margins itself, and papers with other margins can be returned without review.`,
      "Remove it before you submit.",
    );
  });
}

function checkFontSize(view: PaperView, venue: Venue): Diagnostic[] {
  const { documentClass } = view;
  if (venue !== "ieee" || !documentClass?.options.includes("conference")) return [];
  const size = documentClass.options.find((option) => /^(?:9|11|12)pt$/.test(option));
  return size
    ? [
        report(
          view.lineAt(documentClass.start),
          `IEEE conference papers use 10pt text, not ${size}`,
          "10pt is what the IEEE conference template sets.",
          `Remove ${size} from the \\documentclass options.`,
        ),
      ]
    : [];
}

function checkAbstract(view: PaperView, venue: Venue | null): Diagnostic[] {
  if (!view.abstract) {
    const sections = view.sections.filter((section) => section.level === 2);
    if (sections.length < 3 || !view.documentClass) return [];
    return [
      report(
        view.lineAt(sections[0]!.start),
        "No abstract found",
        "The paper has several sections but no abstract environment or command.",
        "Add \\begin{abstract} … \\end{abstract} before the first section.",
      ),
    ];
  }
  const words = abstractWords(view);
  // IEEE is the only one of these venues that sets one limit for all papers.
  if (venue === "ieee") {
    const long = abstractTooLong(view, 250, "latex");
    if (long.length) return long;
  }
  if (words > 0 && words < 50 && countWords(view.prose) > 1500)
    return [
      report(
        view.abstract.line,
        `Abstract is only ${words} words`,
        "Most venues expect 100 to 250 words.",
        "Say what the problem is, what you did and what you found.",
      ),
    ];
  return [];
}

function checkKeywords(view: PaperView, venue: Venue | null): Diagnostic[] {
  // The other venues do not print keywords.
  if (!venue || venue === "neurips" || venue === "cvpr" || !view.abstract) return [];
  // Springer's conference series leaves them optional.
  if (view.documentClass?.name === "llncs") return [];
  if (
    /\\(?:keywords?|KW[DE]?|kwd|IEEEkeywords)\b|\\begin\s*\{(?:IEEEkeywords|keywords?|MSC)\}/i.test(
      view.body,
    ) ||
    /\b(?:key-?\s?words(?: and phrases)?|index terms)\b\s*[:.—–-]/i.test(view.prose)
  )
    return [];
  const command =
    venue === "ieee"
      ? "\\begin{IEEEkeywords} … \\end{IEEEkeywords}"
      : venue === "elsevier"
        ? "\\begin{keyword} … \\end{keyword}"
        : "\\keywords{…}";
  return [
    report(
      view.lineAt(view.abstract.end),
      "No keywords found",
      `${venueNames[venue]} papers usually list a few keywords after the abstract.`,
      `Add ${command} after the abstract.`,
    ),
  ];
}

const bibliographyStyles: Partial<Record<Venue, { usual: string; accepted: RegExp }>> =
  {
    ieee: { usual: "IEEEtran", accepted: /^ieee/i },
    acm: { usual: "ACM-Reference-Format", accepted: /^acm/i },
  };

function checkBibliographyStyle(view: PaperView, venue: Venue | null): Diagnostic[] {
  const styles = [...view.body.matchAll(/\\bibliographystyle\s*\{([^{}#]+)\}/g)];
  if (!styles.length) {
    const bibliography = /\\bibliography\s*\{/.exec(view.body);
    const setElsewhere =
      /^(?:sn-jnl|acmart|cas-[sd]c)$/i.test(view.documentClass?.name ?? "") ||
      /\{(?:biblatex|biblatex-[\w-]+)\}|\\addbibresource/.test(view.body);
    // A house class may set the style itself; the known ones do not.
    if (!bibliography || !venue || setElsewhere) return [];
    const usual = bibliographyStyles[venue]?.usual ?? "plain";
    return [
      report(
        view.lineAt(bibliography.index),
        "No \\bibliographystyle found",
        "BibTeX stops without one, and the reference list stays empty.",
        `Add \\bibliographystyle{${usual}} before \\bibliography.`,
      ),
    ];
  }
  const expected = venue && bibliographyStyles[venue];
  if (!expected) return [];
  return styles
    .filter((style) => !expected.accepted.test(style[1]!.trim().split("/").pop()!))
    .map((style) =>
      report(
        view.lineAt(style.index),
        `${venueNames[venue]} papers normally use the ${expected.usual} reference style, not "${style[1]!.trim()}"`,
        `${expected.usual} comes with the ${venueNames[venue]} template.`,
        `Use \\bibliographystyle{${expected.usual}} unless your venue asks for another.`,
      ),
    );
}

/** What stands inside every \author{…}. */
function authorBlock(view: PaperView): string {
  return [...view.body.matchAll(/\\author\b\*?/g)]
    .map((author) => {
      const at = author.index + author[0].length;
      const next = readGroup(view.body, at, "[")?.next ?? at;
      const group = readGroup(view.body, next, "{", true);
      return group ? view.body.slice(group.start, group.end) : "";
    })
    .join("\n");
}

/** The paper hides its authors: by class option, package option or by name. */
export function isAnonymous(view: PaperView): boolean {
  return (
    Boolean(view.documentClass?.options.some((option) => /^anon/.test(option))) ||
    /\b(?:anonym\w*|omitted|hidden|double[- ]blind)\b/i.test(authorBlock(view)) ||
    /\\usepackage\s*\[\s*review\s*\]\s*\{cvpr\}/.test(view.body)
  );
}

function checkAuthors(view: PaperView, venue: Venue | null): Diagnostic[] {
  if (!venue || isAnonymous(view)) return [];
  const authors = [...view.body.matchAll(/\\author\b\*?/g)];
  if (!authors.length) {
    if (!/\\(?:maketitle|title)\b/.test(view.body) || !view.abstract) return [];
    return [
      report(
        view.lineAt(view.abstract.start),
        "No \\author found",
        `The ${venueNames[venue]} template prints the authors from \\author.`,
        "Add \\author{…}, or \\author{Anonymous} for blind review.",
      ),
    ];
  }
  const first = authors[0]!.index;
  // Affiliations come as commands, or as further lines of the author block.
  const block = authorBlock(view);
  const front = view.body.slice(0, view.abstract?.end ?? view.body.length);
  if (
    /\\(?:affil\w*|affiliation|institut\w*|address|inst|IEEEauthorblockA|orgname|thanks|fntext|email|ead)\b/.test(
      front,
    ) ||
    /\\\\|@|\b(?:universit\w*|institut\w*|department|school|college|laborator\w*|lab|inc|gmbh|ltd)\b/i.test(
      block,
    )
  )
    return [];
  return [
    report(
      view.lineAt(first),
      "Authors have no affiliation",
      "LatexDo found the authors' names but no institution or address.",
      `Add ${venue === "ieee" ? "\\IEEEauthorblockA{…}" : venue === "springer" ? "\\institute{…} or \\affil{…}" : "\\affiliation{…}"}.`,
    ),
  ];
}

/** What reveals the authors of a paper that has to hide them. */
export function findAuthorTraces(view: PaperView): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const hidesAuthors = view.documentClass?.name === "acmart";
  if (!hidesAuthors) {
    for (const match of view.body.matchAll(/\\(?:thanks|email)\s*(?=\{)/g)) {
      const group = readGroup(view.body, match.index + match[0].length);
      const text = group ? view.body.slice(group.start, group.end) : "";
      if (/@(?!example|anonym)[\w-]+\.\w/i.test(text))
        diagnostics.push(
          report(
            view.lineAt(match.index),
            "An e-mail address is shown in an anonymous paper",
            "The author is marked anonymous, but this address will be printed.",
            "Remove it for the review version.",
          ),
        );
    }
    const thanks = view.sections.find((section) => /^acknowled/i.test(section.title));
    if (thanks && countWords(view.prose.slice(thanks.bodyStart, thanks.end)) > 5)
      diagnostics.push(
        report(
          view.lineAt(thanks.start),
          "Acknowledgments may reveal the authors",
          "Names, grants and institutions here can identify you to reviewers.",
          "Leave this section out until the paper is accepted.",
        ),
      );
  }
  for (const match of view.prose.matchAll(
    /\b(?:our|my)\s+(?:own\s+)?(?:previous|prior|earlier|recent)\s+(?:work|paper|study|studies|article|publication)s?\b/gi,
  )) {
    const after = match.index + match[0].length;
    if (
      !view.citations.some(
        (citation) => citation.start >= after && citation.start < after + 60,
      )
    )
      continue;
    diagnostics.push(
      report(
        view.lineAt(match.index),
        `"${match[0].replace(/\s+/g, " ")}" with a citation reveals the authors`,
        "Reviewers can read the authors' names in the cited reference.",
        'Write about it in the third person: "Smith et al. [4] showed …".',
      ),
    );
  }
  for (const match of view.body.matchAll(
    /https?:\/\/(?:www\.)?(?:github\.com|gitlab\.com|bitbucket\.org)\/([\w.-]+)/gi,
  )) {
    if (/anonym/i.test(match[1]!)) continue;
    const before = view.prose.slice(Math.max(0, match.index - 200), match.index);
    const sentence = before.split(/[.!?]\s/).pop()!;
    // Linking someone else's project is fine; "our code is at …" is not.
    if (!/\b(?:our|we|replication|artifact|source code|this paper)\b/i.test(sentence))
      continue;
    diagnostics.push(
      report(
        view.lineAt(match.index),
        "This repository link may reveal the authors",
        `The account name "${match[1]}" is visible in the address.`,
        "Use an anonymous copy for review, e.g. anonymous.4open.science.",
      ),
    );
  }
  return diagnostics;
}

function checkFigureFormats(view: PaperView): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  for (const match of view.body.matchAll(/\\includegraphics\b\*?/g)) {
    const at = match.index + match[0].length;
    const group = readGroup(view.body, readGroup(view.body, at, "[")?.next ?? at);
    if (!group) continue;
    const file = view.body.slice(group.start, group.end).trim();
    // The resolution is in the file, not the source, so only formats that
    // LaTeX cannot load are reported.
    const format = /\.(gif|bmp|tiff?|webp|svg|heic|avif)$/i.exec(file)?.[1];
    if (!format) continue;
    diagnostics.push(
      report(
        view.lineAt(match.index),
        `LaTeX cannot include ${format.toUpperCase()} images: "${file}"`,
        "\\includegraphics reads PDF, PNG, JPEG and EPS files.",
        /svg/i.test(format)
          ? "Convert it to PDF, or use \\includesvg from the svg package."
          : "Convert it to PNG or PDF.",
      ),
    );
  }
  return diagnostics;
}

function checkCompiler(view: PaperView, venue: Venue | null): Diagnostic[] {
  // IEEE, ACM and Springer rebuild papers from source and accept XeLaTeX or
  // LuaLaTeX in some cases only.
  if (venue !== "ieee" && venue !== "springer") return [];
  const font =
    /\\usepackage\s*(?:\[[^\]]*\])?\s*\{(?:[^{}]*,)?\s*(fontspec|polyglossia|xeCJK)\s*(?:,[^{}]*)?\}/.exec(
      view.body,
    );
  return font
    ? [
        report(
          view.lineAt(font.index),
          `${font[1]} does not work with pdfLaTeX`,
          `The paper then needs XeLaTeX or LuaLaTeX, while the ${venueNames[venue]} template is made for pdfLaTeX.`,
          "Check that your venue accepts it before you submit.",
        ),
      ]
    : [];
}

export function runConferenceChecks(
  content: string,
  settings: ConferenceCheckerSettings,
): Diagnostic[] {
  if (!settings.enabled || !content) return [];
  // The paper's own \documentclass wins over the template picked in Settings.
  // A custom template is read from the class line the person entered.
  const venue =
    detectConferenceTemplate(content) ??
    (settings.template === "custom"
      ? detectConferenceTemplate(settings.customTemplate ?? "")
      : settings.template === "auto"
        ? null
        : settings.template);
  const view = viewPaper(content);
  if (view.kind === "slides" || view.kind === "other") return [];

  const diagnostics: Diagnostic[] = [];
  if (settings.checkFigureReferences)
    diagnostics.push(...findUnreferencedFloats(view, "figure", "pdf-compliance"));
  if (settings.checkTableReferences)
    diagnostics.push(...findUnreferencedFloats(view, "table", "pdf-compliance"));
  if (settings.checkFigureResolution) diagnostics.push(...checkFigureFormats(view));
  // Venue rules are about papers; a thesis has its own.
  if (view.kind !== "paper") return diagnostics;
  if (settings.checkMargins && venue) diagnostics.push(...checkMargins(view, venue));
  if (settings.checkFontSize && venue) diagnostics.push(...checkFontSize(view, venue));
  if (settings.checkAbstractLength) diagnostics.push(...checkAbstract(view, venue));
  if (settings.checkKeywords) diagnostics.push(...checkKeywords(view, venue));
  if (settings.checkBibliographyStyle)
    diagnostics.push(...checkBibliographyStyle(view, venue));
  if (settings.checkAuthorInfo) diagnostics.push(...checkAuthors(view, venue));
  // A paper that shows its authors is not under blind review.
  if (settings.checkAnonymousReview)
    diagnostics.push(...(isAnonymous(view) ? findAuthorTraces(view) : []));
  if (settings.checkCompiler) diagnostics.push(...checkCompiler(view, venue));
  // The page count is read from the compiled PDF by the submission checks, and
  // embedded fonts from its log; guessing either from the source was wrong.
  return diagnostics;
}
