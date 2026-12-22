import type { CitationEntry } from "../latex/latexIndex";
import type { Diagnostic, CitationAssistantSettings } from "../types";
import { finding, readGroup, viewPaper, type PaperView } from "./paperView";

const report = (line: number, message: string, detail: string, suggestion: string) =>
  finding("citation-assistant", line, message, detail, suggestion);

// Sentences that lean on someone else's work, as opposed to the paper's own.
const attribution =
  /\bet\s+al\b|\b(?:previous|prior|earlier|recent|existing|several|many|numerous|past)\s+(?:studies|work|works|research|papers|authors|researchers)\s+(?:have|has|had|show\w*|found|report\w*|suggest\w*|demonstrat\w*|argu\w*|propos\w*|indicat\w*|observ\w*|focus\w*|explor\w*|investigat\w*)|\bstudies\s+(?:have\s+)?(?:show|shown|found|report|reported|suggest|demonstrated|indicate)\b|\bit\s+(?:is|has\s+been)\s+(?:well[- ]known|well[- ]established|widely\s+(?:known|accepted|reported)|shown|reported|demonstrated)\s+that\b/i;

interface Sentence {
  start: number;
  end: number;
}

function sentences(view: PaperView): Sentence[] {
  const found: Sentence[] = [];
  let start = 0;
  // Not after "et al.", "e.g." or an initial.
  for (const match of view.prose.matchAll(
    /(?<!\b(?:al|e\.g|i\.e|cf|vs|Fig|Sec|Eq|resp|etc|[A-Z]))[.!?]["')\]]*(?=\s)|\n[ \t]*\n/g,
  )) {
    const end = match.index + match[0].length;
    found.push({ start, end });
    start = end;
  }
  found.push({ start, end: view.prose.length });
  return found;
}

function detectMissingCitations(view: PaperView): Diagnostic[] {
  if (!view.english || view.kind === "slides" || view.kind === "other") return [];
  const all = sentences(view);
  const cites = (sentence: Sentence | undefined) =>
    Boolean(
      sentence &&
      view.citations.some(
        (citation) => citation.start >= sentence.start && citation.start < sentence.end,
      ),
    );
  const diagnostics: Diagnostic[] = [];
  all.forEach((sentence, index) => {
    if (
      view.abstract &&
      sentence.start < view.abstract.end &&
      sentence.end > view.abstract.start
    )
      return;
    const match = attribution.exec(view.prose.slice(sentence.start, sentence.end));
    if (!match) return;
    // Advice for later work is not a claim about earlier work.
    if (/\bfuture\b/i.test(view.prose.slice(sentence.start, sentence.end))) return;
    // "These studies show" sums up works that were cited just before.
    if (
      /\b(?:these|those|such|both|our|two|three|all)\s+$/i.test(
        view.prose.slice(0, sentence.start + match.index).slice(-12),
      )
    )
      return;
    // "Prior studies found two things. One … [4]. The other … [5]." is fine,
    // and so is a sentence that follows up on a work cited just before.
    if (cites(sentence) || cites(all[index + 1]) || cites(all[index + 2])) return;
    if (cites(all[index - 1])) return;
    diagnostics.push(
      report(
        view.lineAt(sentence.start + match.index),
        `"${match[0].replace(/\s+/g, " ")}" has no citation nearby`,
        "The sentence refers to other people's work, and neither it nor the sentences around it cite anything.",
        "Cite the work it refers to, or reword it as your own claim.",
      ),
    );
  });
  return diagnostics;
}

interface BibItem {
  key: string;
  line: number;
  text: string;
}

export function readBibItems(view: PaperView): BibItem[] {
  const items: BibItem[] = [];
  const matches = [...view.body.matchAll(/\\bibitem\b/g)];
  matches.forEach((match, index) => {
    const option = readGroup(view.body, match.index + match[0].length, "[");
    const key = readGroup(view.body, option?.next ?? match.index + match[0].length);
    if (!key) return;
    const limit = matches[index + 1]?.index ?? view.body.length;
    items.push({
      key: view.body.slice(key.start, key.end).trim(),
      line: view.lineAt(match.index),
      text: view.body.slice(key.next, limit).split(/\\end\s*\{thebibliography\}/)[0]!,
    });
  });
  return items;
}

/** \bibitem entries print even when nothing cites them; .bib entries do not. */
export function findUncitedBibItems(
  view: PaperView,
  source: Diagnostic["source"],
): Diagnostic[] {
  const cited = new Set(view.citations.flatMap((citation) => citation.keys));
  if (cited.has("*")) return [];
  return readBibItems(view)
    .filter((item) => !cited.has(item.key))
    .map((item) =>
      finding(
        source,
        item.line,
        `Reference "${item.key}" is never cited`,
        `It is printed in the reference list, but no citation command in the paper uses "${item.key}".`,
        "Cite it where it is relevant, or remove it from the list.",
      ),
    );
}

const plain = (text: string) =>
  text
    .replace(/\\[A-Za-z]+/g, " ")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

function detectDuplicateReferences(
  view: PaperView,
  bibliography: CitationEntry[],
): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const items = readBibItems(view);
  const keys = new Set<string>();
  const texts = new Map<string, string>();
  for (const item of items) {
    if (keys.has(item.key)) {
      diagnostics.push(
        report(
          item.line,
          `Reference "${item.key}" is defined twice`,
          "LaTeX uses only one of the two entries.",
          `Remove one \\bibitem{${item.key}}, or give it another key.`,
        ),
      );
      continue;
    }
    keys.add(item.key);
    const text = plain(item.text);
    const other = texts.get(text);
    if (text.length > 30 && other)
      diagnostics.push(
        report(
          item.line,
          `"${other}" and "${item.key}" are the same reference`,
          "Both entries have the same text, so the work is listed twice.",
          `Keep one, and cite it everywhere the other is cited.`,
        ),
      );
    else texts.set(text, item.key);
  }

  // Two .bib keys for one work matter only when both are cited: the reference
  // list then prints the same work twice.
  const firstCite = new Map<string, number>();
  for (const citation of view.citations)
    for (const key of citation.keys)
      if (!firstCite.has(key)) firstCite.set(key, citation.start);
  const works = new Map<string, CitationEntry>();
  const reported = new Set<string>();
  const cited = new Map(
    bibliography
      .filter((entry) => firstCite.has(entry.key))
      .map((entry) => [entry.key, entry]),
  );
  for (const entry of cited.values()) {
    const doi = entry.doi
      ?.toLowerCase()
      .replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/, "")
      .trim();
    const title = plain(entry.title ?? "");
    const author = plain(entry.author ?? "").split(" ")[0] ?? "";
    const identities = [
      ...(doi ? [`doi:${doi}`] : []),
      ...(title.length > 20 && author
        ? [`title:${title}:${plain(entry.author!).slice(0, 12)}:${entry.year ?? ""}`]
        : []),
    ];
    for (const identity of identities) {
      const other = works.get(identity);
      if (!other) {
        works.set(identity, entry);
        continue;
      }
      if (other.key === entry.key || reported.has(entry.key)) continue;
      reported.add(entry.key);
      diagnostics.push(
        report(
          view.lineAt(firstCite.get(entry.key)!),
          `"${other.key}" and "${entry.key}" are the same work`,
          `They have the same ${identity.startsWith("doi:") ? "DOI" : "title, authors and year"}, and both are cited, so the reference list shows the work twice.`,
          `Cite only one of them.`,
        ),
      );
    }
  }
  return diagnostics;
}

function detectBrokenLinks(view: PaperView): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  for (const match of view.body.matchAll(/\\(url|href|doi)\b\s*(?=[{[])/g)) {
    const command = match[1]!;
    const option = readGroup(view.body, match.index + match[0].length, "[");
    const group = readGroup(view.body, option?.next ?? match.index + match[0].length);
    if (!group) continue;
    const address = view.body.slice(group.start, group.end).trim();
    // Built from macros, or a place inside this PDF: nothing to judge.
    if (/\\(?![%#&_~])/.test(address) || address.startsWith("#")) continue;
    const line = view.lineAt(match.index);
    if (command === "doi") {
      if (
        !/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)?10\.\d{4,9}(?:\.\d+)*\/\S+$/i.test(
          address,
        )
      )
        diagnostics.push(
          report(
            line,
            `"${address}" is not a valid DOI`,
            "A DOI starts with 10., then a number, a slash and a suffix.",
            "Copy the DOI from the publisher's page, e.g. \\doi{10.1145/1234567}.",
          ),
        );
      continue;
    }
    if (!address) {
      diagnostics.push(
        report(
          line,
          `Empty address in \\${command}`,
          "The link goes nowhere.",
          "Add the address.",
        ),
      );
    } else if (
      /^(?:https?|ftp)(?::\/?(?!\/)|\/\/|;)|^(?:htp|htps|http?s?p|hhtps?|htttps?):\/\//i.test(
        address,
      )
    ) {
      diagnostics.push(
        report(
          line,
          `"${address}" has a mistyped beginning`,
          "Links start with https:// or http://.",
          "Correct the beginning of the address.",
        ),
      );
    } else if (/\S\s+\S/.test(address)) {
      diagnostics.push(
        report(
          line,
          `"${address}" contains a space`,
          "A space ends an address, so the link will be cut there.",
          "Remove the space, or write it as \\%20.",
        ),
      );
    } else if (
      command === "href" &&
      /^(?:www\.|[\w-]+\.(?:com|org|net|io|edu|dev)(?:\/|$))/i.test(address)
    ) {
      diagnostics.push(
        report(
          line,
          `"${address}" needs https:// to work as a link`,
          "Without it, PDF readers look for a file with that name.",
          `Write \\href{https://${address}}{…}.`,
        ),
      );
    } else if (
      /^https?:\/\/(?:www\.)?(?:example\.(?:com|org)|todo|xxx+)\b|\b(?:TODO|XXXX+)\b/i.test(
        address,
      )
    ) {
      diagnostics.push(
        report(
          line,
          `"${address}" looks like a placeholder`,
          "The address does not seem to be the real one yet.",
          "Replace it with the final address.",
        ),
      );
    }
  }
  return diagnostics;
}

function warnOldCitations(
  view: PaperView,
  bibliography: CitationEntry[],
): Diagnostic[] {
  const cited = new Set(view.citations.flatMap((citation) => citation.keys));
  const latestPossible = new Date().getFullYear();
  const years = [
    ...readBibItems(view).flatMap(
      (item) => item.text.match(/\b(?:19|20)\d{2}\b/g) ?? [],
    ),
    ...bibliography
      .filter((entry) => cited.has(entry.key))
      .flatMap((entry) => entry.year?.match(/\b(?:19|20)\d{2}\b/) ?? []),
  ]
    .map(Number)
    .filter((year) => year <= latestPossible + 1);
  // Citing an old paper is normal; citing nothing recent is worth a look.
  if (years.length < 5) return [];
  const newest = Math.max(...years);
  if (newest >= latestPossible - 5) return [];
  const related = view.sections.find((section) => /related work/i.test(section.title));
  return [
    report(
      related ? view.lineAt(related.start) : 1,
      `The newest work cited is from ${newest}`,
      `None of the ${years.length} dated references is from the last five years.`,
      "Check whether recent work on the topic should be cited.",
    ),
  ];
}

export function runCitationChecks(
  content: string,
  settings: CitationAssistantSettings,
  bibliography: CitationEntry[] = [],
): Diagnostic[] {
  if (!settings.enabled || !content) return [];
  const view = viewPaper(content);
  const diagnostics: Diagnostic[] = [];
  if (settings.detectMissingCitations)
    diagnostics.push(...detectMissingCitations(view));
  if (settings.detectUnusedEntries)
    diagnostics.push(...findUncitedBibItems(view, "citation-assistant"));
  if (settings.detectDuplicateReferences)
    diagnostics.push(...detectDuplicateReferences(view, bibliography));
  if (settings.detectBrokenLinks) diagnostics.push(...detectBrokenLinks(view));
  if (settings.warnOldCitations)
    diagnostics.push(...warnOldCitations(view, bibliography));
  return diagnostics;
}
