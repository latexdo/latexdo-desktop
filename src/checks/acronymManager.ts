import type { Diagnostic, AcronymManagerSettings } from "../types";
import { blank, finding, viewPaper, type PaperView } from "./paperView";

/** The document as a reader sees it; line numbers stay where they were. */
export function proseView(content: string): string {
  return viewPaper(content).prose;
}

// Abbreviations readers know, and names that are never spelled out.
const wellKnown = new Set(
  `PDF URL URI HTML CSS HTTP HTTPS USA US UK EU UN ID IDS OK CPU GPU TPU RAM ROM SSD DOI ISBN ISSN PHD MSC BSC
  CEO CTO CFO HR IT FAQ PC TV AM PM UTC GMT JSON JSONL XML YAML TOML CSV SQL USB LATEX TEX AI ML DL NLP LLM GPT API SDK
  CLI GUI UI UX IDE OS VM JVM JIT JDK JRE REPL CI CD CICD ASCII UTF UUID SVG PNG JPEG JPG GIF EPS DVI GB MB KB TB
  MHZ GHZ HZ IEEE ACM NIST ISO ANSI IETF RFC CNRS INRIA CNN BBC NASA DNA RNA HIV AIDS GPS TCP IP UDP DNS SSH SSL TLS FTP
  REST SOAP CRUD OOP UML AST GCC LLVM MIT BSD GPL CC BY README TODO COBOL FORTRAN BASIC LISP ICSE FSE ASE ISSTA ICML ICLR
  NEURIPS ACL EMNLP CVPR ICCV ECCV AAAI IJCAI KDD WWW CHI CAV PLDI POPL OOPSLA MSR SANER ICSME ESEC SIGSOFT SIGPLAN
  SE VS QA ANOVA AUC ROC RQ RQS PR PRS NO YES NB PS ETC IE EG VS II III IV VI VII VIII IX XI XII`
    .split(/\s+/)
    .filter(Boolean),
);
const smallWords =
  /^(?:a|an|and|as|at|by|de|des|du|for|from|in|la|le|of|on|or|the|to|via|with)$/i;

/** The words before "(ACR)" whose initials spell it, or null. */
function spelledOut(before: string, acronym: string): string | null {
  const words = before
    .trim()
    .split(/[\s-]+/)
    .filter(Boolean);
  const letters = acronym.replace(/[^A-Za-z]/g, "").toLowerCase();
  let letter = letters.length - 1;
  let index = words.length - 1;
  for (; index >= 0 && letter >= 0; index -= 1) {
    const word = words[index]!.replace(/^[^\p{L}\d]+/u, "");
    if (word[0]?.toLowerCase() === letters[letter]) letter -= 1;
    else if (!smallWords.test(word)) return null;
  }
  return letter < 0
    ? words
        .slice(index + 1)
        .join(" ")
        .replace(/^[^\p{L}\d]+|[^\p{L}\d]+$/gu, "")
    : null;
}

const singular = (acronym: string) => acronym.replace(/(?<=[A-Z])s$/, "");

interface Definition {
  acronym: string;
  /** Null when the words before it do not spell the acronym. */
  fullForm: string | null;
  start: number;
  end: number;
}

function findDefinitions(view: PaperView, text: string): Definition[] {
  const definitions: Definition[] = [];
  const add = (acronym: string, fullForm: string | null, start: number, end: number) =>
    definitions.push({ acronym: singular(acronym), fullForm, start, end });
  // Full Name (FN), full names (FNs), Full Name (FN, also …)
  for (const match of text.matchAll(
    /\(\s*(?:or\s+|i\.e\.,?\s*)?([A-Z][A-Za-z]*(?:[-/&][A-Za-z]+)*)\s*(?:[,;][^()]*)?\)/g,
  )) {
    const acronym = match[1]!;
    if (!/[A-Z].*[A-Z]/.test(acronym)) continue;
    const before = text
      .slice(Math.max(0, match.index - 160), match.index)
      .split(/[.;:()]|\n\s*\n/)
      .pop()!;
    add(
      acronym,
      spelledOut(before, singular(acronym)),
      match.index,
      match.index + match[0].length,
    );
  }
  // FN (Full Name)
  for (const match of text.matchAll(/\b([A-Z]{2,}s?)\s*\(([^()]{4,120})\)/g)) {
    const fullForm = spelledOut(match[2]!.split(/[,;]/)[0]!, singular(match[1]!));
    if (fullForm) add(match[1]!, fullForm, match.index, match.index + match[0].length);
  }
  for (const match of text.matchAll(
    /\b([A-Z]{2,})s?,?\s+(?:stands?\s+for|short\s+for|is\s+short\s+for)\b/g,
  ))
    add(match[1]!, null, match.index, match.index + match[0].length);
  // The glossaries, acronym and acro packages.
  for (const match of view.code.matchAll(
    /\\(?:newacronym\s*(?:\[[^\]]*\])?\s*\{[^{}]*\}\s*\{([^{}]+)\}|acro(?:def)?\s*\{([^{}]+)\}|DeclareAcronym\s*\{[^{}]*\}\s*\{[^}]*?\bshort\s*=\s*\{?([A-Za-z-]+))/g,
  ))
    add((match[1] ?? match[2] ?? match[3])!.trim(), null, match.index, match.index);
  return definitions.sort((a, b) => a.start - b.start);
}

/** Running text only: tables, figures and headings have no room to spell out. */
function runningText(view: PaperView): string {
  let text = view.prose;
  const drop = (start: number, end: number) => {
    text = text.slice(0, start) + blank(text.slice(start, end)) + text.slice(end);
  };
  for (const float of view.floats) drop(float.start, float.end);
  for (const match of view.body.matchAll(
    /\\begin\s*\{(tabular[xy*]?|tabularx|longtable|IEEEkeywords|keywords?|acks)\}[\s\S]*?\\end\s*\{\1\}/g,
  ))
    drop(match.index, match.index + match[0].length);
  for (const section of view.sections) {
    drop(section.start, section.bodyStart);
    if (
      /^(?:acknowled?ge?ments?|funding|declarations?|author.*)\b/i.test(section.title)
    )
      drop(section.start, section.end);
  }
  const title = /\\title\b[^\n]*/.exec(view.body);
  if (title) drop(title.index, title.index + title[0].length);
  return text;
}

function uses(view: PaperView, text: string): Map<string, number[]> {
  const found = new Map<string, number[]>();
  const names = new Set<string>();
  for (const match of text.matchAll(/(?<![\w\\/.@-])([A-Z]{2,})(s?)(?!\w)/g)) {
    const acronym = match[1]!;
    const end = match.index + match[0].length;
    // SWE-bench and VISOR++ are names, and so is TOOL~\cite{tool}.
    if (/^(?:-[A-Z\d]|-bench|\+|\.\w|\/\w)/i.test(text.slice(end, end + 8)))
      if (!/^-[a-z]/.test(text.slice(end, end + 2)) || /^-bench/i.test(text.slice(end)))
        continue;
    if (/^[\s~}]*\\[a-z]*cite/i.test(view.body.slice(end, end + 20)))
      names.add(acronym);
    // A run of capitals is a heading or a shouted phrase.
    if (/\b[A-Z]{2,}\s+$/.test(text.slice(Math.max(0, match.index - 20), match.index)))
      continue;
    if (/^\s+[A-Z]{2,}\b/.test(text.slice(end, end + 20))) continue;
    found.set(acronym, [...(found.get(acronym) ?? []), match.index]);
  }
  for (const name of names) found.delete(name);
  // AND, OR and NOT in a query are ordinary words in capitals.
  for (const acronym of found.keys())
    if (new RegExp(`(?<!\\w)${acronym.toLowerCase()}(?!\\w)`).test(view.prose))
      found.delete(acronym);
  return found;
}

const minimumUses = 3;

function checkUndefined(
  view: PaperView,
  text: string,
  definitions: Definition[],
): Diagnostic[] {
  const inAbstract = (index: number) =>
    Boolean(view.abstract && index >= view.abstract.start && index < view.abstract.end);
  const diagnostics: Diagnostic[] = [];
  for (const [acronym, all] of uses(view, text)) {
    if (wellKnown.has(acronym)) continue;
    const places = all.filter((index) => !inAbstract(index));
    if (!places.length) continue;
    const definition = definitions.find((item) => item.acronym === acronym);
    if (!definition) {
      // Seen once or twice it is usually a name; used often, readers need it.
      if (places.length < minimumUses) continue;
      diagnostics.push(
        finding(
          "latex",
          view.lineAt(places[0]!),
          `"${acronym}" may never be spelled out`,
          `It is used ${places.length} times, and LatexDo found no "Full Name (${acronym})". If it is a name or known to your readers, ignore this.`,
          `Spell it out the first time: "Full Name (${acronym})".`,
        ),
      );
      continue;
    }
    const body = definitions.find(
      (item) => item.acronym === acronym && item.fullForm && !inAbstract(item.start),
    );
    // Spelled out only in the abstract, or by a package, is spelled out.
    if (!body || definition.fullForm === null) continue;
    if (definitions.some((item) => item.acronym === acronym && item.start < places[0]!))
      continue;
    if (places[0]! < body.start)
      diagnostics.push(
        finding(
          "latex",
          view.lineAt(places[0]!),
          `"${acronym}" is used before it is spelled out`,
          `"${body.fullForm} (${acronym})" comes later in the paper.`,
          `Spell it out here, and use only "${acronym}" afterwards.`,
        ),
      );
  }
  return diagnostics;
}

export function runAcronymChecks(
  content: string,
  settings: AcronymManagerSettings,
): Diagnostic[] {
  if (!settings.enabled || !content) return [];
  const view = viewPaper(content);
  if (view.kind === "slides" || (view.kind === "other" && view.documentClass))
    return [];
  // The lists of known abbreviations and small words are English.
  if (!view.english) return [];
  const text = runningText(view);
  const definitions = findDefinitions(view, text);
  const diagnostics: Diagnostic[] = [];

  if (settings.checkUndefinedAcronym)
    diagnostics.push(...checkUndefined(view, text, definitions));

  // The abstract stands alone, so spelling out again in the body is right.
  const verified = definitions.filter(
    (item) =>
      item.fullForm &&
      !(
        view.abstract &&
        item.start >= view.abstract.start &&
        item.start < view.abstract.end
      ),
  );
  const first = new Map<string, Definition>();
  const comparable = (form: string) => form.toLowerCase().replace(/s\b/g, "");
  for (const item of verified) {
    const earlier = first.get(item.acronym);
    if (!earlier) {
      first.set(item.acronym, item);
      continue;
    }
    const line = view.lineAt(item.start);
    if (comparable(earlier.fullForm!) !== comparable(item.fullForm!)) {
      if (settings.checkConflictingDefinitions)
        diagnostics.push(
          finding(
            "latex",
            line,
            `"${item.acronym}" stands for two different things`,
            `Earlier the paper says "${earlier.fullForm}"; here it is "${item.fullForm}".`,
            "Use one meaning, or a different abbreviation for one of them.",
          ),
        );
    } else if (settings.checkDuplicateDefinition && view.kind !== "thesis") {
      diagnostics.push(
        finding(
          "latex",
          line,
          `"${item.acronym}" is spelled out again`,
          `"${earlier.fullForm} (${item.acronym})" was already given earlier.`,
          `Use only "${item.acronym}" here.`,
        ),
      );
    }
  }

  if (settings.checkUnusedAcronym) {
    for (const item of first.values()) {
      if (wellKnown.has(item.acronym)) continue;
      const count = [
        ...view.prose.matchAll(new RegExp(`(?<!\\w)${item.acronym}s?(?!\\w)`, "g")),
      ].filter((use) => use.index < item.start || use.index >= item.end).length;
      if (count > 0) continue;
      diagnostics.push(
        finding(
          "latex",
          view.lineAt(item.start),
          `"${item.acronym}" is introduced but never used`,
          `The paper gives "${item.fullForm} (${item.acronym})" and does not use "${item.acronym}" again.`,
          `Drop "(${item.acronym})", unless readers know it better by that name.`,
        ),
      );
    }
  }
  return diagnostics;
}
