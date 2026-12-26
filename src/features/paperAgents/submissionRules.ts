// A venue's rules, read from its call for papers, and the paper held against
// them. Everything that can be measured is measured here, not by the assistant.

import { findAuthorTraces, isAnonymous } from "../../checks/conferenceChecker";
import { paperLineOrigin, type PaperSource } from "../../checks/paperSource";
import { countWords, viewPaper } from "../../checks/paperView";
import {
  askForJson,
  field,
  realQuote,
  records,
  relevantParts,
  untrusted,
  type AgentRun,
} from "./agentTools";
import type { PdfText } from "./pdfText";

export interface SubmissionRules {
  venue: string;
  deadline: string;
  /** Pages of the main text, or of everything when references count. */
  pageLimit: number | null;
  referencesCount: boolean;
  /** Most pages of references, when they have a limit of their own. */
  referencePages: number | null;
  documentClass: string;
  classOptions: string[];
  anonymous: boolean | null;
  abstractWords: number | null;
  paperSize: "a4" | "letter" | null;
  sections: string[];
  /** Everything else, in the venue's words. */
  other: string[];
  /** Where the call says it, by rule. */
  quotes: Partial<Record<string, string>>;
}

export const emptyRules: SubmissionRules = {
  venue: "",
  deadline: "",
  pageLimit: null,
  referencesCount: false,
  referencePages: null,
  documentClass: "",
  classOptions: [],
  anonymous: null,
  abstractWords: null,
  paperSize: null,
  sections: [],
  other: [],
  quotes: {},
};

export interface SubmissionFinding {
  id: string;
  state: "ok" | "problem" | "look";
  title: string;
  detail: string;
  /** The venue's words. */
  rule?: string;
  file?: string;
  line?: number;
}

const rulesPrompt = `You read a conference's or journal's call for papers and write down its rules for submitting a paper.

Answer with ONE JSON object and nothing else:
{"venue": "...", "deadline": "...", "pageLimit": 10, "referencesCount": false, "referencePages": 2, "documentClass": "acmart", "classOptions": ["sigconf", "review", "anonymous"], "anonymous": true, "abstractWords": null, "paperSize": "a4" | "letter" | null, "sections": ["Data Availability"], "other": ["..."], "quotes": {"pageLimit": "...", "anonymous": "...", "documentClass": "...", "abstractWords": "...", "sections": "...", "deadline": "..."}}

- When there are several tracks, use the one the author names, or else the main research track of full papers. Name it in "venue".
- "pageLimit" is the limit for the main text. "referencesCount" is true when references are inside that limit. "referencePages" is the extra room for references alone, or null when it is unlimited or not given.
- "documentClass" and "classOptions" are LaTeX names, without \\. Give them only when the text names a LaTeX class or a template that has exactly one.
- "sections" are sections every paper must have. "other" lists every further rule about the paper itself, one per entry, short.
- Copy each quote word for word from the text. Use null, "" or [] for whatever the text does not say. Never use your own knowledge of the venue.
- ${untrusted}`;

export function readRules(
  reply: Record<string, unknown>,
  call: string,
): SubmissionRules {
  const said = (reply.quotes ?? {}) as Record<string, unknown>;
  const quotes: SubmissionRules["quotes"] = {};
  for (const name of [
    "pageLimit",
    "anonymous",
    "documentClass",
    "abstractWords",
    "sections",
    "deadline",
  ]) {
    const quote = realQuote(said[name], call);
    if (quote) quotes[name] = quote;
  }
  const whole = (value: unknown, max: number) => {
    const number = Number(value);
    return value !== null && Number.isInteger(number) && number > 0 && number <= max
      ? number
      : null;
  };
  const list = (value: unknown, max: number, length: number) =>
    (Array.isArray(value) ? value : [])
      .map((entry) => field(entry, length))
      .filter(Boolean)
      .slice(0, max);
  return {
    venue: field(reply.venue, 200),
    deadline: quotes.deadline ? field(reply.deadline, 120) : "",
    // A limit without the venue's own words is a guess.
    pageLimit: quotes.pageLimit ? whole(reply.pageLimit, 500) : null,
    referencesCount: reply.referencesCount === true,
    referencePages: quotes.pageLimit ? whole(reply.referencePages, 100) : null,
    documentClass: /^[\w-]+$/.test(field(reply.documentClass, 60))
      ? field(reply.documentClass, 60)
      : "",
    classOptions: list(reply.classOptions, 10, 40),
    anonymous:
      quotes.anonymous && typeof reply.anonymous === "boolean" ? reply.anonymous : null,
    abstractWords: quotes.abstractWords ? whole(reply.abstractWords, 5000) : null,
    paperSize:
      reply.paperSize === "a4" || reply.paperSize === "letter" ? reply.paperSize : null,
    sections: list(reply.sections, 10, 100),
    other: list(reply.other, 20, 300),
    quotes,
  };
}

export async function extractRules(
  call: string,
  /** The track or kind of paper, in the author's words. */
  track: string,
  run: AgentRun,
  limit: number,
): Promise<SubmissionRules> {
  const text = relevantParts(
    call,
    `${track} submission page limit pages references template format latex anonymous double-blind review abstract words deadline required section availability supplementary`,
    limit,
  );
  const reply = await askForJson(
    run,
    rulesPrompt,
    `${track.trim() ? `The author submits to: ${track.trim().slice(0, 300)}\n\n` : ""}The call:\n<<<\n${text}\n>>>`,
  );
  return readRules(reply, call);
}

const referencesHeading =
  /^\s*(?:\d+\.?\s*|[IVX]+\.\s*)?(?:references|bibliography)\s*$/im;

/** How the PDF's pages divide into main text and references. */
export function countPages(pages: readonly string[]): {
  total: number;
  /** Pages with main text on them. */
  main: number;
  references: number;
  found: boolean;
} {
  const total = pages.length;
  // The last such heading: a table of contents can name it first.
  for (let index = total - 1; index >= 0; index -= 1) {
    const heading = referencesHeading.exec(pages[index]!);
    if (!heading) continue;
    // A page number and a running title are not main text.
    const before = countWords(pages[index]!.slice(0, heading.index));
    const main = before > 30 ? index + 1 : index;
    return { total, main, references: total - index, found: true };
  }
  return { total, main: total, references: 0, found: false };
}

/** Names, institutions and projects, one per comma or line. */
export function identityTerms(input: string): string[] {
  return [
    ...new Set(
      input
        .split(/[,;\n]/)
        .map((term) => term.replace(/\s+/g, " ").trim())
        .filter((term) => term.length >= 3),
    ),
  ].slice(0, 40);
}

const plainWords = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/(\p{L})-\s*\n\s*(?=\p{Ll})/gu, "$1")
    .replace(/\s+/g, " ")
    .toLowerCase();

function mentions(text: string, term: string): number {
  const wanted = plainWords(term).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return plainWords(text).search(
    new RegExp(`(?<![\\p{L}\\p{N}])${wanted}(?![\\p{L}\\p{N}])`, "u"),
  );
}

export function checkSubmission(
  rules: SubmissionRules,
  source: PaperSource,
  pdf: PdfText | null,
  identity: readonly string[],
): SubmissionFinding[] {
  const view = viewPaper(source.text);
  const findings: SubmissionFinding[] = [];
  const place = (at: number) => {
    const line = view.lineAt(at);
    const origin = paperLineOrigin(source, line);
    return { file: origin?.file, line: origin?.line ?? line };
  };
  const add = (finding: SubmissionFinding) => findings.push(finding);

  if (!pdf) {
    add({
      id: "pdf",
      state: "look",
      title: "Pages were not counted",
      detail: "The paper has to compile first.",
    });
  } else {
    const { total, main, references, found } = countPages(pdf.pages);
    if (rules.pageLimit) {
      const used = rules.referencesCount ? total : main;
      const over = used - rules.pageLimit;
      add({
        id: "pages",
        state: over > 0 ? "problem" : !found && !rules.referencesCount ? "look" : "ok",
        title:
          over > 0
            ? `${over} ${over === 1 ? "page" : "pages"} over the limit of ${rules.pageLimit}`
            : `${used} of ${rules.pageLimit} pages used`,
        detail: rules.referencesCount
          ? `The PDF has ${total} pages, and references count.`
          : found
            ? `The main text ends on page ${main} of ${total}. An appendix before the references counts as main text here.`
            : `No "References" heading was found, so all ${total} pages were counted.`,
        rule: rules.quotes.pageLimit,
      });
    }
    if (rules.referencePages && found && references > 0) {
      add({
        id: "reference-pages",
        state:
          references > rules.referencePages + 1
            ? "problem"
            : references > rules.referencePages
              ? "look"
              : "ok",
        title: `References take up to ${references} ${references === 1 ? "page" : "pages"} (limit: ${rules.referencePages})`,
        detail:
          "Counted from the page they start on to the end, with any appendix after them.",
        rule: rules.quotes.pageLimit,
      });
    }
    if (rules.paperSize && pdf.size.width) {
      const letter =
        Math.abs(pdf.size.width - 216) < 3 && Math.abs(pdf.size.height - 279) < 3;
      const a4 =
        Math.abs(pdf.size.width - 210) < 3 && Math.abs(pdf.size.height - 297) < 3;
      const right = rules.paperSize === "a4" ? a4 : letter;
      const name = rules.paperSize === "a4" ? "A4" : "US Letter";
      add({
        id: "paper-size",
        state: right ? "ok" : "problem",
        title: right ? `The pages are ${name}` : `The pages are not ${name}`,
        detail: `They measure ${pdf.size.width} × ${pdf.size.height} mm.`,
      });
    }
  }

  if (rules.documentClass) {
    const used = view.documentClass;
    const right = used?.name.toLowerCase() === rules.documentClass.toLowerCase();
    const missing = right
      ? rules.classOptions.filter(
          (option) =>
            !used!.options.some(
              (own) =>
                own.replace(/\s/g, "").replace(/=true$/, "") ===
                option.replace(/\s/g, "").replace(/=true$/, ""),
            ),
        )
      : [];
    add({
      id: "class",
      state: !right ? "problem" : missing.length ? "problem" : "ok",
      title: !right
        ? `The paper uses ${used ? `the class ${used.name}` : "no document class"}, not ${rules.documentClass}`
        : missing.length
          ? `The class option ${missing.join(", ")} is missing`
          : `The paper uses ${rules.documentClass}`,
      detail: right
        ? missing.length
          ? `Write \\documentclass[${[...used!.options, ...missing].join(",")}]{${used!.name}}.`
          : ""
        : `Start from the venue's template, with \\documentclass${rules.classOptions.length ? `[${rules.classOptions.join(",")}]` : ""}{${rules.documentClass}}.`,
      rule: rules.quotes.documentClass,
      ...(used && (!right || missing.length) ? place(used.start) : {}),
    });
  }

  if (rules.abstractWords) {
    const words = view.abstract
      ? countWords(view.prose.slice(view.abstract.start, view.abstract.end))
      : 0;
    const over = words - rules.abstractWords;
    add({
      id: "abstract",
      state: !words || over > 0 ? "problem" : "ok",
      title: !words
        ? "No abstract was found"
        : over > 0
          ? `The abstract is ${over} words too long`
          : `The abstract has ${words} of ${rules.abstractWords} words`,
      detail: words
        ? `It has ${words} words; the limit is ${rules.abstractWords}.`
        : "",
      rule: rules.quotes.abstractWords,
      ...(view.abstract ? place(view.abstract.start) : {}),
    });
  }

  for (const section of rules.sections) {
    const wanted = plainWords(section).match(/[a-z]{4,}/g) ?? [plainWords(section)];
    const own = view.sections.find(({ title }) =>
      wanted.every((word) => plainWords(title).includes(word.replace(/s$/, ""))),
    );
    // Statements are often a \paragraph or a macro of the class.
    const elsewhere = !own && mentions(view.prose, section) >= 0;
    add({
      id: `section-${section}`,
      state: own ? "ok" : elsewhere ? "look" : "problem",
      title: own
        ? `It has the section "${own.title}"`
        : elsewhere
          ? `"${section}" is mentioned, but is not a section`
          : `The section "${section}" is missing`,
      detail: "",
      rule: rules.quotes.sections,
    });
  }

  if (rules.anonymous) findings.push(...checkAnonymity(source, pdf, identity, rules));
  else if (rules.anonymous === false && isAnonymous(view))
    add({
      id: "named",
      state: "problem",
      title: "The paper hides its authors, but this venue wants their names",
      detail: "Review here is not double-blind.",
      rule: rules.quotes.anonymous,
    });
  return findings;
}

function checkAnonymity(
  source: PaperSource,
  pdf: PdfText | null,
  identity: readonly string[],
  rules: SubmissionRules,
): SubmissionFinding[] {
  const view = viewPaper(source.text);
  const rule = rules.quotes.anonymous;
  const findings: SubmissionFinding[] = [];
  if (!isAnonymous(view)) {
    const author = /\\author\b/.exec(view.body);
    const line = author ? view.lineAt(author.index) : 1;
    const origin = paperLineOrigin(source, line);
    findings.push({
      id: "authors-shown",
      state: "problem",
      title: "The authors are not hidden",
      detail:
        view.documentClass?.name === "acmart"
          ? "Add the options review and anonymous to \\documentclass."
          : "Write \\author{Anonymous Author(s)} without affiliations or addresses.",
      rule,
      file: origin?.file,
      line: origin?.line ?? line,
    });
  }
  for (const [index, trace] of findAuthorTraces(view).entries()) {
    const origin = paperLineOrigin(source, trace.line);
    findings.push({
      id: `trace-${index}`,
      state: "problem",
      title: trace.message,
      detail: [trace.detail, trace.suggestion].filter(Boolean).join(" "),
      file: origin?.file,
      line: origin?.line ?? trace.line,
    });
  }
  if (pdf) {
    const { pages } = pdf;
    const from = countPages(pages);
    // Own papers may be cited: names in the reference list are expected.
    const body = pages.map((page, index) => {
      if (!from.found || index < from.total - from.references) return page;
      if (index > from.total - from.references) return "";
      return page.slice(0, referencesHeading.exec(page)?.index ?? page.length);
    });
    for (const term of identity) {
      const page = body.findIndex((text) => mentions(text, term) >= 0);
      if (page >= 0)
        findings.push({
          id: `name-${term}`,
          state: "problem",
          title: `"${term}" is printed on page ${page + 1}`,
          detail: "It stands in the PDF before the references.",
          rule,
        });
    }
    for (const [name, value] of Object.entries(pdf.info)) {
      if (!/^(?:Author|Title|Subject|Keywords)$/.test(name)) continue;
      const known = identity.find((term) => mentions(value, term) >= 0);
      if ((name === "Author" && !/anonym/i.test(value)) || known)
        findings.push({
          id: `info-${name}`,
          state: "problem",
          title: `The PDF's properties name "${value.slice(0, 80)}"`,
          detail: `Reviewers see this under "${name}" in their PDF reader. Remove pdfauthor from \\hypersetup, or set it to Anonymous.`,
          rule,
        });
    }
  }
  if (!identity.length)
    findings.push({
      id: "no-names",
      state: "look",
      title: "No names were looked for",
      detail:
        "Enter the authors' names, institutions and project names to search the PDF for them.",
    });
  if (!findings.some(({ state }) => state === "problem"))
    findings.push({
      id: "anonymous",
      state: "ok",
      title: "Nothing found that reveals the authors",
      detail: pdf
        ? "Checked: author block, acknowledgments, links, self-citations, PDF text and properties. Text inside images is not read."
        : "Only the source was checked, not the PDF.",
      rule,
    });
  return findings;
}

/** The rules no program can measure, read by the assistant. */
export async function judgeOtherRules(
  rules: readonly string[],
  source: PaperSource,
  run: AgentRun,
  limit: number,
): Promise<SubmissionFinding[]> {
  if (!rules.length) return [];
  const paper = viewPaper(source.text).prose.replace(/[ \t]+/g, " ");
  const reply = await askForJson(
    run,
    `You check a scientific paper against rules of a venue.
Answer with ONE JSON object and nothing else: {"rules": [{"id": 1, "state": "met" | "not-met" | "unclear", "reason": "...", "quote": "..."}]}
- "met" needs a "quote": the passage of the paper that shows it, copied word for word, at most 40 words.
- "not-met" only when the paper's text clearly breaks the rule. Anything you cannot see in the text, such as layout, fonts, files or the submission form, is "unclear".
- "reason" is one plain sentence.
- ${untrusted}`,
    `Rules:\n${rules.map((rule, index) => `${index + 1}. ${rule}`).join("\n")}\n\nThe paper:\n<<<\n${relevantParts(paper, rules.join(" "), limit)}\n>>>`,
  );
  const answers = records(reply.rules, 50);
  return rules.map((rule, index) => {
    const answer = answers.find(({ id }) => Number(id) === index + 1);
    const quote = realQuote(answer?.quote, paper);
    const state =
      answer?.state === "met" && quote
        ? "ok"
        : answer?.state === "not-met"
          ? "problem"
          : "look";
    return {
      id: `other-${index}`,
      state,
      title: rule,
      detail:
        state === "look"
          ? "Check this one yourself."
          : `${field(answer?.reason, 300)}${quote ? ` “${quote}”` : ""}`,
    };
  });
}
