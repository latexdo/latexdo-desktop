// The one LaTeX reader every paper check shares. It knows about nested braces,
// optional arguments, starred commands, the person's own \ref and \cite macros,
// and text that never reaches the page. All blanking keeps offsets, so an index
// in any view is an index in the source.
import type { Diagnostic } from "../types";
import { stripLatexComments } from "./paperSource";

export type PaperKind = "paper" | "thesis" | "slides" | "other";

export interface PaperSection {
  level: number;
  title: string;
  start: number;
  bodyStart: number;
  /** Where the next section of the same or a higher level starts. */
  end: number;
}

export interface PaperCitation {
  command: string;
  keys: string[];
  start: number;
  end: number;
}

export interface PaperFloat {
  kind: "figure" | "table";
  labels: string[];
  hasCaption: boolean;
  start: number;
  end: number;
}

export interface PaperView {
  /** Source without comments, verbatim blocks or anything after the document. */
  code: string;
  /** Like `code`, with macro definitions blanked out too. */
  body: string;
  /** The words a reader sees: no commands, math, keys, addresses or code. */
  prose: string;
  documentClass: { name: string; options: string[]; start: number } | null;
  kind: PaperKind;
  /** The word lists the checks use are English; other languages are left alone. */
  english: boolean;
  sections: PaperSection[];
  abstract: { start: number; end: number; line: number } | null;
  citations: PaperCitation[];
  floats: PaperFloat[];
  isReferenced(label: string): boolean;
  lineAt(index: number): number;
  hasBibliography: boolean;
}

export function blank(text: string): string {
  return text.replace(/[^\n]/g, " ");
}

export interface Group {
  start: number;
  end: number;
  next: number;
}

// An argument that runs into one of these is one still being typed.
const outsideArgument =
  /\\(?:begin|end|part|chapter|(?:sub)*section|paragraph|item|bibliography)(?![A-Za-z])/y;

/** The balanced {group} or [group] at `at`; null when there is no closed one. */
export function readGroup(
  text: string,
  at: number,
  open: "{" | "[" = "{",
  long = false,
): Group | null {
  let index = at;
  while (index < text.length && /\s/.test(text[index]!)) {
    if (text[index] === "\n" && /^\n[ \t]*\n/.test(text.slice(index, index + 80)))
      return null;
    index += 1;
  }
  if (text[index] !== open) return null;
  const close = open === "{" ? "}" : "]";
  const start = index + 1;
  let braces = 0;
  for (index = start; index < text.length; index += 1) {
    const char = text[index]!;
    if (char === "\\") {
      outsideArgument.lastIndex = index;
      if (!long && outsideArgument.test(text)) return null;
      index += 1;
      continue;
    }
    if (char === close && braces === 0) return { start, end: index, next: index + 1 };
    if (char === "{") braces += 1;
    else if (char === "}") {
      if (braces === 0) return null;
      braces -= 1;
    }
  }
  return null;
}

function skipOptional(text: string, at: number): number {
  let next = at;
  for (let count = 0; count < 3; count += 1) {
    const group = readGroup(text, next, "[");
    if (!group) break;
    next = group.next;
  }
  return next;
}

function blankRanges(text: string, ranges: [number, number][]): string {
  if (!ranges.length) return text;
  let result = "";
  let at = 0;
  for (const [start, end] of ranges.sort((a, b) => a[0] - b[0])) {
    if (end <= at) continue;
    const from = Math.max(start, at);
    result += text.slice(at, from) + blank(text.slice(from, end));
    at = end;
  }
  return result + text.slice(at);
}

const inertEnvironment =
  /\\begin\s*\{(comment|verbatim\*?|Verbatim|BVerbatim|lstlisting|minted|filecontents\*?)\}[\s\S]*?\\end\s*\{\1\}/g;

/** The source without comments, code listings and \iffalse text, line for line. */
export function visibleCode(content: string): string {
  return stripLatexComments(content.replace(/\r\n?/g, "\n"))
    .replace(inertEnvironment, blank)
    .replace(/\\verb\*?([^\w\s*])[^\n]*?\1/g, blank)
    .replace(/\\iffalse\b[\s\S]*?\\fi\b/g, blank);
}

function readableCode(content: string): string {
  let code = visibleCode(content);
  // The last one: chapters that also compile alone have an \end{document} too.
  const end = [...code.matchAll(/\\end\s*\{document\}/g)].at(-1)?.index ?? -1;
  if (end >= 0) code = code.slice(0, end) + blank(code.slice(end));
  return code;
}

const definition =
  /\\(?:(?:re)?newcommand|providecommand|DeclareRobustCommand|DeclareMathOperator|(?:New|Renew|Provide|Declare)DocumentCommand|(?:re)?newenvironment|[gex]?def|newtcolorbox|newtheorem|titleformat)\b\*?/g;

interface RefMacro {
  name: string;
  before: string;
  after: string;
}

function readDefinitions(code: string): {
  ranges: [number, number][];
  refs: RefMacro[];
} {
  const ranges: [number, number][] = [];
  const refs: RefMacro[] = [];
  for (const match of code.matchAll(definition)) {
    let at = match.index + match[0].length;
    const name = /^\s*\{?\s*\\([A-Za-z@]+)\s*\}?/.exec(code.slice(at, at + 80)) ?? null;
    const groups: Group[] = [];
    if (name) at += name[0].length;
    else {
      const first = readGroup(code, at, "{", true);
      if (!first) continue;
      at = first.next;
    }
    at = skipOptional(code, at);
    const parameters = /^\s*(?:#\d)+/.exec(code.slice(at, at + 40));
    if (parameters) at += parameters[0].length;
    for (let count = 0; count < 2; count += 1) {
      const group = readGroup(code, at, "{", true);
      if (!group) break;
      groups.push(group);
      at = group.next;
      if (!/environment|DocumentCommand/.test(match[0])) break;
    }
    if (!groups.length) continue;
    ranges.push([match.index, at]);
    if (!name) continue;
    const body = groups.map((group) => code.slice(group.start, group.end)).join(" ");
    for (const ref of body.matchAll(/\\[A-Za-z]*ref\*?\s*\{([^{}#]*)#1([^{}#]*)\}/gi))
      refs.push({ name: name[1]!, before: ref[1]!, after: ref[2]! });
  }
  return { ranges, refs };
}

const sectionLevels: Record<string, number> = {
  part: 0,
  chapter: 1,
  section: 2,
  subsection: 3,
  subsubsection: 4,
};

function readSections(body: string, prose: string): PaperSection[] {
  const sections: PaperSection[] = [];
  const pattern = /\\(part|chapter|section|subsection|subsubsection)\b\*?/g;
  for (const match of body.matchAll(pattern)) {
    const title = readGroup(body, skipOptional(body, match.index + match[0].length));
    if (!title) continue;
    const level = sectionLevels[match[1]!]!;
    for (const open of sections)
      if (open.end < 0 && open.level >= level) open.end = match.index;
    sections.push({
      level,
      title: prose
        .slice(title.start, title.end)
        .replace(/\s+/g, " ")
        .replace(/^\s*(?:\d+|[IVX]+)(?:\.\d+)*[.):]\s+/, "")
        .trim(),
      start: match.index,
      bodyStart: title.next,
      end: -1,
    });
  }
  const bibliography = body.search(
    /\\(?:(?:bibliography|printbibliography|appendix)\b|begin\s*\{thebibliography\})/,
  );
  for (const section of sections) {
    if (section.end < 0) section.end = body.length;
    if (bibliography > section.start && bibliography < section.end)
      section.end = bibliography;
  }
  return sections;
}

/** Every citation command and its keys, in `visibleCode` text. */
export function readCitations(body: string): PaperCitation[] {
  const citations: PaperCitation[] = [];
  for (const match of body.matchAll(/\\([A-Za-z]*cite[A-Za-z]*)\*?/gi)) {
    const command = match[1]!;
    if (/^(?:newcites?|(?:set)?citestyle|citesetup|defcitealias)$/i.test(command))
      continue;
    let at = match.index + match[0].length;
    const keys: string[] = [];
    do {
      const group = readGroup(body, skipOptional(body, at));
      if (!group) break;
      keys.push(
        ...body
          .slice(group.start, group.end)
          .split(",")
          .map((key) => key.trim())
          .filter((key) => key && !key.includes("#")),
      );
      at = group.next;
    } while (/cites$/i.test(command));
    if (keys.length) citations.push({ command, keys, start: match.index, end: at });
  }
  return citations;
}

const floatEnvironment =
  /\\begin\s*\{((?:SC|wrap|sideways|margin)?(figure|table)\*?|longtable)\}/g;

function readFloats(body: string): PaperFloat[] {
  const floats: PaperFloat[] = [];
  for (const match of body.matchAll(floatEnvironment)) {
    const name = match[1]!;
    const close = new RegExp(`\\\\end\\s*\\{${name.replace(/[\\*]/g, "\\$&")}\\}`).exec(
      body.slice(match.index),
    );
    // No \end yet: the float is still being typed.
    if (!close) continue;
    const end = match.index + close.index + close[0].length;
    const inside = body.slice(match.index, end);
    floats.push({
      kind: match[2] === "figure" ? "figure" : "table",
      labels: [
        ...inside.matchAll(
          /\\label\s*\{([^{}#]+)\}|[[,]\s*label\s*=\s*\{?([^{}#,\]]+)/g,
        ),
      ].map((label) => (label[1] ?? label[2]!).trim()),
      hasCaption: /\\caption\b(?!\*)/.test(inside),
      start: match.index,
      end,
    });
  }
  return floats;
}

function readReferences(body: string, macros: RefMacro[]): Set<string> {
  const references = new Set<string>();
  const add = (list: string, before = "", after = "") => {
    for (const label of list.split(","))
      if (label.trim()) references.add(before + label.trim() + after);
  };
  for (const match of body.matchAll(/\\([A-Za-z]*ref[A-Za-z]*)\*?/gi)) {
    let at = match.index + match[0].length;
    const option = readGroup(body, at, "[");
    if (option) add(body.slice(option.start, option.end));
    at = skipOptional(body, at);
    // \crefrange{a}{b} and \hyperref{…}{…} take more than one group.
    for (let count = 0; count < 2; count += 1) {
      const group = readGroup(body, at);
      if (!group) break;
      add(body.slice(group.start, group.end));
      at = group.next;
    }
  }
  for (const macro of macros) {
    for (const match of body.matchAll(
      new RegExp(`\\\\${macro.name}(?![A-Za-z@])`, "g"),
    )) {
      const group = readGroup(body, skipOptional(body, match.index + match[0].length));
      if (group) add(body.slice(group.start, group.end), macro.before, macro.after);
    }
  }
  return references;
}

// Commands whose arguments are names, addresses, keys, sizes or code.
const nonProseCommand =
  /^(?:.*(?:cite|ref).*|label|tag|author|affil|affiliation|institute|institution|address|email|ead|orgname|orgdiv|orgaddress|street|city|postcode|state|country|fnm|sur|thanks|orcid.*|corref|fntext|cortext|IEEE(?:authorblock[NA]|PARstart|membership)|inst|url|href|path|doi|includegraphics|includesvg|graphicspath|definecolor|colorlet|color|textcolor|colorbox|rowcolor|cellcolor|input|include|subfile|import|subimport|bibliography|bibliographystyle|addbibresource|usepackage|RequirePackage|documentclass|PassOptionsToPackage|begin|end|texttt|lstinline|mintinline|code|ct|lstinputlisting|lstset|lstdefine.*|tikzset|pgfplotsset|usetikzlibrary|hypersetup|setlength|addtolength|setcounter|addtocounter|newlength|vspace|hspace|vskip|rule|fontsize|pagestyle|thispagestyle|pagenumbering|index|gls.*|Gls.*|newacronym|DeclareAcronym|acrodef|ce|SI|si|num|qty|unit|ccsdesc|acm[A-Z]\w*|setcopyright|copyrightyear|multicolumn|resizebox|scalebox|raisebox|cmidrule|cline|hyphenation)$/;

const nonProseEnvironment =
  /\\begin\s*\{(equation|align|alignat|flalign|gather|multline|eqnarray|displaymath|math|tikzpicture|pgfpicture|axis|algorithmic|algorithm2e|CCSXML|thebibliography)(\*?)\}[\s\S]*?\\end\s*\{\1\2\}/g;

function readProse(body: string): string {
  let text = body;
  const start = text.search(/\\begin\s*\{document\}/);
  // An abstract given before \begin{document} (sn-jnl, IEEEtran) is still prose.
  if (start > 0) {
    const abstract = commandAbstract(text.slice(0, start));
    text =
      (abstract
        ? blank(text.slice(0, abstract.start)) +
          text.slice(abstract.start, abstract.end) +
          blank(text.slice(abstract.end, start))
        : blank(text.slice(0, start))) + text.slice(start);
  }
  text = text
    .replace(nonProseEnvironment, blank)
    .replace(
      /(?<!\\)\$\$[\s\S]*?\$\$|(?<!\\)\$(?:\\.|[^$\\\n]|\n(?!\s*\n))*\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)/g,
      blank,
    );
  const ranges: [number, number][] = [];
  const command = /\\(?:([A-Za-z@]+)\*?|\\(?:\[[^\]\n]*\])?|.)/g;
  let match: RegExpExecArray | null;
  while ((match = command.exec(text)) !== null) {
    const name = match[1];
    let end = match.index + match[0].length;
    if (name && nonProseCommand.test(name)) {
      for (let count = 0; count < 4; count += 1) {
        const group = readGroup(text, end) ?? readGroup(text, end, "[");
        if (!group) break;
        // Only what directly follows belongs to the command.
        if (text.slice(end, group.start - 1).includes("\n") && count > 0) break;
        end = group.next;
        // \href{address}{words} and \textcolor{red}{words}: keep the words.
        if (/^(?:href|textcolor|colorbox)$/.test(name) && text[group.start - 1] === "{")
          break;
      }
    } else if (name) {
      const option = text[end] === "[" ? readGroup(text, end, "[") : null;
      if (option) end = option.next;
    } else if (/^\\[%&_#$]$/.test(match[0])) {
      // An escaped character is part of the text; drop only the backslash.
      end = match.index + 1;
    }
    ranges.push([match.index, end]);
    command.lastIndex = Math.max(end, match.index + 1);
  }
  return blankRanges(text, ranges).replace(/[{}~]/g, " ");
}

function commandAbstract(body: string): { start: number; end: number } | null {
  const command = /\\(?:abstract|IEEEtitleabstractindextext)\s*(?=\{)/.exec(body);
  if (!command) return null;
  const group = readGroup(body, command.index + command[0].length, "{", true);
  return group ? { start: group.start, end: group.end } : null;
}

function readAbstract(
  body: string,
  sections: PaperSection[],
): { start: number; end: number; at: number } | null {
  const environment =
    /\\begin\s*\{(abstract|onecolabstract)\}([\s\S]*?)\\end\s*\{\1\}/.exec(body);
  if (environment) {
    const end = environment.index + environment[0].lastIndexOf("\\end");
    return { start: end - environment[2]!.length, end, at: environment.index };
  }
  const command = commandAbstract(body);
  if (command) return { ...command, at: command.start };
  const section = sections.find((item) => /^(?:abstract|summary)$/i.test(item.title));
  return section && section === sections[0]
    ? { start: section.bodyStart, end: section.end, at: section.start }
    : null;
}

const paperClass =
  /^(?:IEEEtran|IEEEconf|acmart|sig-alternate.*|sn-jnl|svjour3?|llncs|elsarticle|cas-[sd]c|elsart|lipics.*|lmcs|eptcs|easychair|mdpi|frontiers.*|wlscirep|revtex.*|aastex.*|mnras|aa|pnas.*|jfp|jss|interact|apa[67]|ceurart|usenix.*|neurips.*|cvpr.*|iclr.*|icml.*|aaai.*|acl.*|WileyNJD.*|informs.*|siamart.*|amsart)$/i;

function paperKind(
  code: string,
  name: string,
  sections: PaperSection[],
  hasAbstract: boolean,
  cites: boolean,
): PaperKind {
  if (/^(?:beamer|powerdot|tikzposter|beamerposter|seminar)$/i.test(name))
    return "slides";
  if (/cv$|resume|letter|lttr|standalone|exam/i.test(name)) return "other";
  if (paperClass.test(name)) return "paper";
  if (
    /thesis|dissertation|book|report|reprt|memoir/i.test(name) ||
    sections.some((section) => section.level === 1)
  )
    return "thesis";
  if (/\\begin\s*\{(?:frame|cventry)\}/.test(code)) return "other";
  if (hasAbstract) return "paper";
  // An article-class draft without an abstract yet; a dossier or a report cites
  // too, but has neither of these sections.
  return cites &&
    sections.some((section) =>
      /^(?:introduction|related works?|conclusions?)\b/i.test(section.title),
    ) &&
    sections.filter((section) => section.level === 2).length >= 2
    ? "paper"
    : "other";
}

function looksEnglish(prose: string): boolean {
  const words = prose.match(/[\p{L}']+/gu) ?? [];
  if (words.length < 60) return true;
  const common = words.filter((word) =>
    /^(?:the|of|and|to|is|are|that|we|for|with|this|by|as|from)$/i.test(word),
  ).length;
  return common / words.length > 0.08;
}

function buildPaperView(content: string): PaperView {
  const code = readableCode(content);
  const { ranges, refs } = readDefinitions(code);
  const body = blankRanges(code, ranges);
  const prose = readProse(body);
  const sections = readSections(body, prose);
  const found = readAbstract(body, sections);
  const citations = readCitations(body);
  const references = readReferences(body, refs);
  const lineStarts = [0];
  for (
    let index = code.indexOf("\n");
    index >= 0;
    index = code.indexOf("\n", index + 1)
  )
    lineStarts.push(index + 1);
  const lineAt = (index: number) => {
    let low = 0;
    let high = lineStarts.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (lineStarts[middle]! <= index) low = middle;
      else high = middle - 1;
    }
    return low + 1;
  };
  const classMatch = /\\documentclass\s*(?:\[([^\]]*)\])?\s*\{([^}]*)\}/.exec(code);
  const documentClass = classMatch
    ? {
        // A class kept in a folder of the project: includes/ThesisStyle.
        name: classMatch[2]!.trim().split("/").pop()!,
        options: (classMatch[1] ?? "").split(",").map((option) => option.trim()),
        start: classMatch.index,
      }
    : null;
  const hasBibliography =
    /\\(?:bibliography|addbibresource|printbibliography|bibitem)\b/.test(body);
  return {
    code,
    body,
    prose,
    documentClass,
    kind: paperKind(
      body,
      documentClass?.name ?? "",
      sections,
      Boolean(found),
      hasBibliography || citations.length > 0,
    ),
    english: looksEnglish(prose),
    sections,
    abstract: found
      ? { start: found.start, end: found.end, line: lineAt(found.at) }
      : null,
    citations,
    floats: readFloats(body),
    isReferenced: (label) => references.has(label),
    lineAt,
    hasBibliography,
  };
}

let latest: { content: string; view: PaperView } | null = null;

/** Reads a paper; every check of one run shares the same reading. */
export function viewPaper(content: string): PaperView {
  if (latest?.content !== content) latest = { content, view: buildPaperView(content) };
  return latest.view;
}

export function countWords(text: string): number {
  return (text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []).length;
}

/** The distinct works cited between two offsets (\nocite prints no citation). */
export function citedKeys(view: PaperView, start: number, end: number): Set<string> {
  return new Set(
    view.citations
      .filter(
        (citation) =>
          citation.start >= start &&
          citation.start < end &&
          citation.command !== "nocite",
      )
      .flatMap((citation) => citation.keys),
  );
}

export function finding(
  source: Diagnostic["source"],
  line: number,
  message: string,
  detail: string,
  suggestion?: string,
  severity: Diagnostic["severity"] = "warning",
): Diagnostic {
  return {
    file: "check",
    line,
    column: 1,
    severity,
    source,
    message,
    detail,
    suggestion,
  };
}

/** Figures or tables a reader is never pointed to. */
export function findUnreferencedFloats(
  view: PaperView,
  kind: PaperFloat["kind"],
  source: Diagnostic["source"],
): Diagnostic[] {
  if (view.kind === "slides" || view.kind === "other") return [];
  const name = kind === "figure" ? "Figure" : "Table";
  return view.floats
    .filter((float) => float.kind === kind && float.hasCaption)
    .filter((float) => !float.labels.some((label) => view.isReferenced(label)))
    .map((float) =>
      float.labels.length
        ? finding(
            source,
            view.lineAt(float.start),
            `${name} "${float.labels[0]}" is never referenced`,
            `No \\ref, \\cref, \\autoref or similar command in the paper points to "${float.labels[0]}".`,
            `Mention it where it is discussed, e.g. ${name}~\\ref{${float.labels[0]}}, or remove it.`,
          )
        : finding(
            source,
            view.lineAt(float.start),
            `${name} has a caption but no \\label`,
            `Without a \\label the text cannot refer to this ${kind} by number.`,
            `Add \\label{${kind === "figure" ? "fig" : "tab"}:name} after the \\caption.`,
          ),
    );
}
