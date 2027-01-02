/*
 * The reviewer's own form: the headings a conference or a journal asks for.
 * It is kept as they wrote it, and its headings are found in it.
 */
import { saved } from "../../wellbeing/saved";

export interface ReviewTemplate {
  id: string;
  name: string;
  text: string;
}

export interface FormSection {
  id: string;
  /** The line of the form, as it is written. */
  line: string;
  heading: string;
  /** What the form says under it. */
  guide: string;
  /** A score or a decision: only the reviewer gives one. */
  rating: boolean;
}

const maxTemplates = 20;
const maxTemplateLength = 20_000;

export const reviewTemplates = saved<readonly ReviewTemplate[]>(
  "latexdo.review-templates.v1",
  (stored) =>
    Array.isArray(stored)
      ? stored
          .filter(
            (item): item is ReviewTemplate =>
              typeof item?.id === "string" &&
              typeof item.name === "string" &&
              typeof item.text === "string",
          )
          .slice(0, maxTemplates)
      : [],
);

/** The form used last: most people review for one place at a time. */
export const lastTemplate = saved<string>("latexdo.review-template.last", (stored) =>
  typeof stored === "string" ? stored : "",
);

export function saveTemplate(template: ReviewTemplate): void {
  const kept = { ...template, text: template.text.slice(0, maxTemplateLength) };
  reviewTemplates.set((current) =>
    [kept, ...current.filter(({ id }) => id !== kept.id)].slice(0, maxTemplates),
  );
  lastTemplate.set(kept.id);
}

export const deleteTemplate = (id: string) =>
  reviewTemplates.set((current) => current.filter((item) => item.id !== id));

export const commonForm = `## Summary

## Strengths

## Weaknesses

## Questions for the authors

## Minor comments

## Confidence (1-5):`;

/** There from the start, for who has no form of their own. */
export const usualForm: ReviewTemplate = {
  id: "usual",
  name: "Usual form",
  text: commonForm,
};

const ratings =
  /\b(?:scores?|ratings?|rate|confidence|expertise|recommendation|decision|verdict|overall (?:evaluation|assessment|merit)|note globale|confiance|recommandation|décision)\b/i;
const scale = /[([]\s*\d+\s*(?:-|–|to|à|\/)\s*\d+\s*[)\]]/;
/** "Note: …" explains the form, it does not ask for anything. */
const asides = /^(?:notes?|hint|please|example|e\.g|i\.e|tip|warning|attention|nb)\b/i;

/** "What is new?": a heading, in a form that has no other ones. */
const question = /^\s*\p{Lu}[^.!]{3,140}\?\s*$/u;

const plain = (heading: string) =>
  heading
    .replace(/[*_`#]+/g, "")
    .replace(/^\s*\d+[.)]\s+/, "")
    .replace(/[\s:_]+$/, "")
    .trim();

/** The heading on a line of a form without Markdown, and what follows it. */
function looseHeading(
  line: string,
  next: string,
): { heading: string; rest: string } | null {
  const text = line.trim();
  if (!text || /^[-*•]\s/.test(text) || asides.test(plain(text))) return null;
  if (/^[=-]{3,}$/.test(next.trim()) && text.length <= 100)
    return { heading: text, rest: "" };
  const bold = /^\*\*(.+?)\*\*:?\s*(.*)$/.exec(text);
  if (bold) return { heading: bold[1]!, rest: bold[2]! };
  const labelled = /^((?:\d+[.)]\s+)?\p{Lu}[^:.!?]{1,70}):(?:\s+(.*))?$/u.exec(text);
  if (labelled && plain(labelled[1]!).split(/\s+/).length <= 9)
    return { heading: labelled[1]!, rest: labelled[2] ?? "" };
  if (/^\d+[.)]\s+\p{Lu}.{1,90}$/u.test(text) && !/\.$/.test(text))
    return { heading: text, rest: "" };
  if (text.length <= 70 && /\p{Lu}{3}/u.test(text) && text === text.toUpperCase())
    return { heading: text, rest: "" };
  return null;
}

export function readForm(text: string): FormSection[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const marked = lines.filter((line) => /^\s{0,3}#{1,6}\s+\S/.test(line)).length > 1;
  const headed =
    marked ||
    lines.filter((line, index) => looseHeading(line, lines[index + 1] ?? "")).length >
      1;
  const sections: FormSection[] = [];
  const add = (line: string, heading: string, guide: string) =>
    sections.push({
      id: `S${sections.length + 1}`,
      line: line.trim(),
      heading: plain(heading),
      guide,
      rating: ratings.test(heading) || scale.test(heading),
    });
  for (const [index, line] of lines.entries()) {
    if (/^\s*[=-]{3,}\s*$/.test(line)) continue;
    if (marked) {
      const heading = /^\s{0,3}#{1,6}\s+(.*\S)/.exec(line);
      if (heading) {
        add(line, heading[1]!, "");
        continue;
      }
    } else {
      const found =
        looseHeading(line, lines[index + 1] ?? "") ??
        (!headed && question.test(line) ? { heading: line, rest: "" } : null);
      // "1. Reject", "2. Accept" are the steps of a scale, not headings.
      const step = sections.at(-1)?.rating && /^\s*\d+\s*[.):]/.test(line);
      if (found && !step) {
        const at = found.rest ? line.lastIndexOf(found.rest) : line.length;
        add(line.slice(0, at), found.heading, found.rest.replace(/_{2,}/g, "").trim());
        continue;
      }
    }
    const last = sections.at(-1);
    if (last && line.trim()) last.guide = `${last.guide} ${line.trim()}`.trim();
  }
  if (sections.length) return sections;
  // A bare list of headings.
  for (const line of lines)
    if (line.trim() && line.trim().length <= 80) add(line, line, "");
  return sections;
}
