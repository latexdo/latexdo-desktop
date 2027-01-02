// Turns a compiled paper into the sentences a person would read out: running
// text in order, with footnotes, tables, figure labels and page furniture left
// out and captions kept for the end of the paragraph. Each sentence keeps the
// rectangles it covers so the preview can follow along.
import {
  analysePaper,
  fontSize,
  isFinished,
  referencesHeading,
  type Line,
  type PaperPage,
  type Segment,
} from "./paperLayout";
import { toSpokenText } from "./spokenText";

export { isEquationLine } from "./paperLayout";
export type { PaperPage, PaperTextItem } from "./paperLayout";
export { toSpokenText } from "./spokenText";

/** A rectangle as fractions (0–1) of the unrotated page, top-left origin. */
export interface PaperRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type PaperSentenceKind = "heading" | "text";

export interface PaperSentence {
  page: number;
  /** The words as they appear on the page. */
  text: string;
  /** The words as they are spoken (citations removed, abbreviations expanded…). */
  spoken: string;
  kind: PaperSentenceKind;
  /** First sentence of a paragraph or section — a longer pause comes before it. */
  paragraphStart: boolean;
  rects: Array<PaperRect & { page: number }>;
}

export interface PaperTextOptions {
  skipCitations: boolean;
  skipReferences: boolean;
  skipEquations: boolean;
  /** Captions are read after the paragraph they stand in. */
  skipCaptions: boolean;
  skipFootnotes: boolean;
  expandAbbreviations: boolean;
}

export const defaultPaperTextOptions: PaperTextOptions = {
  skipCitations: true,
  skipReferences: true,
  skipEquations: true,
  skipCaptions: false,
  skipFootnotes: true,
  expandAbbreviations: true,
};

interface Block {
  text: string;
  segments: Segment[];
  kind: PaperSentenceKind;
}

/** Joins the halves of words split at the end of a line. */
class WordJoiner {
  private readonly words = new Set<string>();
  private readonly compounds = new Set<string>();

  constructor(lines: Line[]) {
    let split = false;
    for (const line of lines) {
      let text = line.text.toLowerCase();
      // …and the first word its other half.
      if (split) text = text.replace(/^\s*\S+/, "");
      split = /\p{L}-\s*$/u.test(text);
      // The last word may be half a word.
      const whole = /\p{L}-\s*$/u.test(text) ? text.replace(/\S+\s*$/u, "") : text;
      for (const word of whole.match(/\p{L}+(?:-\p{L}+)*/gu) ?? []) {
        if (word.includes("-")) {
          const parts = word.split("-");
          for (let i = 1; i < parts.length; i += 1)
            this.compounds.add(`${parts[i - 1]}-${parts[i]}`);
        } else this.words.add(word);
      }
    }
  }

  /** Does the hyphen between these two halves belong to the word? */
  keepsHyphen(before: string, after: string): boolean {
    const first = /(\p{L}+|\d+)-$/u.exec(before)?.[1]?.toLowerCase() ?? "";
    const second = /^\p{L}+/u.exec(after)?.[0] ?? "";
    if (/^\d/.test(first) || /^[\p{Lu}\d]/u.test(after)) return true;
    if (this.compounds.has(`${first}-${second}`)) return true;
    if (this.words.has(first + second)) return false;
    // "left-to-" + "right", "English-" + "to-German"
    if (/^\p{L}+-\p{L}/u.test(after) || /-\p{L}+-$/u.test(before)) return true;
    return (
      first.length >= 3 &&
      second.length >= 3 &&
      this.words.has(first) &&
      this.words.has(second)
    );
  }
}

/** "…the unbiased estimator, the formula shown" but "The loss is equation 1". */
const stopBefore = (text: string) =>
  /(?:[,:;.!?(]|\b(?:is|are|be|as|by|of|to|with|that|where|and|or|the|than|equals|in|from|for|gives?|form))$/i.test(
    text,
  )
    ? ""
    : ",";

const endsInAddress = /(?:https?:\/\/|www\.)(?:\S*[/_=-])?$/i;

function append(block: Block, line: Line, joiner: WordJoiner, aside = "") {
  const text = line.text.trimStart();
  const trimmed = line.text.length - text.length;
  block.text = block.text.trimEnd();
  if (aside) {
    block.text += `${stopBefore(block.text)} ${aside}`;
    block.text += /^[\p{Ll}(]/u.test(text) ? ", " : ". ";
  } else if (/[\p{L}\d]-$/u.test(block.text) && /^[\p{L}\d]/u.test(text)) {
    if (!joiner.keepsHyphen(block.text, text)) {
      block.text = block.text.slice(0, -1);
      const last = block.segments[block.segments.length - 1];
      if (last) last.end = Math.min(last.end, block.text.length);
    }
  } else if (block.text && !endsInAddress.test(block.text)) block.text += " ";
  const offset = block.text.length - trimmed;
  block.text += text;
  for (const segment of line.segments) {
    if (segment.end <= trimmed) continue;
    block.segments.push({
      ...segment,
      start: Math.max(trimmed, segment.start) + offset,
      end: segment.end + offset,
    });
  }
}

const listStart = /^\s*(?:[•·▪◦●■►–]|\(?(?:\d{1,2}|[a-z]|[ivx]{1,4})\)|\d{1,2}\.\s)/u;

function buildBlocks(
  pages: PaperPage[],
  options: PaperTextOptions,
): { blocks: Block[]; lastReference: number } {
  const { lines, bodySize, paragraphGap } = analysePaper(pages);
  const joiner = new WordJoiner(lines);
  const blocks: Block[] = [];
  // Captions and notes wait here until the paragraph they interrupt is over.
  let waiting: Block[] = [];
  interface Aside {
    block: Block;
    role: Line["role"];
    last: Line;
  }
  let aside = null as Aside | null;
  let block = null as Block | null;
  let previous: Line | null = null;
  let interrupted = false;
  let equation = "";
  let inReferences = false;
  let lastReference = 0;

  const flush = (atEnd = false) => {
    // Never between a heading and its text, nor before the title.
    const release = atEnd || block?.kind === "text";
    if (block) {
      if (equation && !/[.!?]\s*$/.test(block.text)) {
        const text = block.text.trimEnd();
        block.text = `${text}${stopBefore(text)} ${equation}.`;
      }
      if (block.text.trim()) blocks.push(block);
    }
    equation = "";
    block = null;
    if (release) {
      blocks.push(...waiting);
      waiting = [];
    }
    aside = null;
  };
  const wanted = (line: Line): boolean => {
    switch (line.role) {
      case "furniture":
        return false;
      case "caption":
        return !options.skipCaptions;
      case "footnote":
        return !options.skipFootnotes;
      case "equation":
      case "matter":
        return !options.skipEquations;
      default:
        return true;
    }
  };

  for (const line of lines) {
    const text = line.text.trim();
    if (referencesHeading.test(text) && line.role === "heading") inReferences = true;
    else if (inReferences) {
      const number = /^\[(\d+)\]|^(\d+)\.\s/.exec(text);
      if (number)
        lastReference = Math.max(lastReference, Number(number[1] ?? number[2]));
      // An appendix after the reference list is part of the paper.
      if (
        line.role === "heading" &&
        line.size >= 1.1 * bodySize &&
        /^(?:appendi|supplement|[A-Z]\.?\s+\p{Lu}\p{Ll})/iu.test(text) &&
        !/^\p{Lu}\.\s+\p{Lu}\p{Ll}+,/u.test(text)
      )
        inReferences = false;
    }
    if (inReferences && options.skipReferences) continue;

    if (!wanted(line)) {
      const last: Line | null = previous;
      const displayedHere =
        last !== null &&
        last.page === line.page &&
        last.y > line.y &&
        last.y - line.y < 5 * bodySize &&
        line.x1 > last.x0 - 2 * bodySize &&
        line.x0 < Math.max(last.x1, last.x0 + 20 * bodySize);
      if (line.role === "equation" && block?.kind === "text" && displayedHere) {
        const number = /\((\d+(?:\.\d+)*[a-z]?)\)\s*$/.exec(text)?.[1];
        if (number) equation = `equation ${number}`;
        else equation ||= "the formula shown";
      }
      interrupted = true;
      continue;
    }
    if (line.role === "caption" || line.role === "footnote") {
      if (
        aside?.role === line.role &&
        aside.last.page === line.page &&
        aside.last.id === line.id - 1 &&
        !(line.role === "footnote" && line.marked)
      ) {
        append(aside.block, line, joiner);
        aside.last = line;
      } else {
        aside = {
          block: { text: "", segments: [], kind: "text" },
          role: line.role,
          last: line,
        };
        append(aside.block, line, joiner);
        waiting.push(aside.block);
      }
      interrupted = true;
      continue;
    }

    const kind: PaperSentenceKind = line.role === "heading" ? "heading" : "text";
    const open: Block | null = block;
    const samePage: boolean = previous?.page === line.page;
    const gap: number = previous && samePage ? previous.y - line.y : 0;
    const wide: boolean = gap > paragraphGap * Math.max(line.size, previous?.size ?? 0);
    let starts: boolean;
    if (!open || open.kind !== kind) starts = true;
    else if (kind === "heading") {
      starts = !(
        samePage &&
        !interrupted &&
        Math.abs((previous?.size ?? 0) - line.size) < 0.5 &&
        gap > 0 &&
        gap < 1.6 * line.size &&
        !/^\s*\d+(?:\.\d+)*\.?\s+\p{Lu}/u.test(text)
      );
    } else {
      const finished = isFinished(open.text);
      const crossed = interrupted || gap <= 0;
      if (
        listStart.test(line.text) &&
        (finished || /[;,]\s*(?:and|or)?$/.test(open.text))
      )
        starts = true;
      else if (equation)
        starts = finished && !/:$/.test(open.text) && /^\p{Lu}/u.test(text);
      else if (crossed)
        // A sentence goes on after a figure, a note, or a new column.
        starts = finished;
      else
        starts =
          (wide && (finished || !/^\p{Ll}/u.test(text))) ||
          (finished &&
            previous !== null &&
            line.x0 - previous.x0 > 0.8 * line.size &&
            /^\p{Lu}/u.test(text));
    }
    if (starts) {
      flush();
      block = { text: "", segments: [], kind };
    }
    // "…access to the / properties": those lines were not in the way of it.
    const spokenEquation =
      !starts && equation && !/\b(?:the|an?|our|this|its)$/i.test(block!.text.trimEnd())
        ? equation
        : "";
    append(block!, line, joiner, /[.!?]\s*$/.test(block!.text) ? "" : spokenEquation);
    equation = "";
    interrupted = false;
    previous = line;
  }
  flush(true);
  return { blocks, lastReference };
}

const abbreviationEnd =
  /\b(?:e\.g|i\.e|et al|cf|vs|Fig|Figs|Eq|Eqs|Sec|Secs|Sect|Tab|Ref|Refs|No|Nos|Dr|Mr|Mrs|Ms|Prof|resp|approx|Ch|Chap|Thm|Def|Prop|Lem|Alg|App|Vol|pp|ca|al|St)\.\s*$/;

/** Sentence ranges in `text`, kept whole across "e.g.", "Fig. 3", "et al. (2020)". */
export function splitSentences(text: string): Array<[number, number]> {
  const raw: Array<[number, number]> = [];
  if (typeof Intl !== "undefined" && "Segmenter" in Intl) {
    const segmenter = new Intl.Segmenter("en", { granularity: "sentence" });
    for (const part of segmenter.segment(text)) {
      raw.push([part.index, part.index + part.segment.length]);
    }
  } else {
    for (const match of text.matchAll(/[^.!?]+(?:[.!?]+["')\]]*|$)\s*/g)) {
      raw.push([match.index, match.index + match[0].length]);
    }
  }

  const merged: Array<[number, number]> = [];
  for (const range of raw) {
    const last = merged[merged.length - 1];
    if (last) {
      const lastText = text.slice(last[0], last[1]);
      const nextText = text.slice(range[0], range[1]);
      if (
        abbreviationEnd.test(lastText) ||
        /^\s*[\p{Ll}\d([]/u.test(nextText) ||
        lastText.trim().length < 4
      ) {
        last[1] = range[1];
        continue;
      }
    }
    merged.push([range[0], range[1]]);
  }
  return merged
    .map(([start, end]): [number, number] => {
      const slice = text.slice(start, end);
      const lead = slice.length - slice.trimStart().length;
      return [start + lead, start + slice.trimEnd().length];
    })
    .filter(([start, end]) => end > start);
}

function rectsFor(start: number, end: number, segments: Segment[]) {
  const byLine = new Map<
    number,
    { page: number; x0: number; x1: number; y0: number; y1: number }
  >();
  for (const segment of segments) {
    const from = Math.max(start, segment.start);
    const to = Math.min(end, segment.end);
    const length = segment.end - segment.start;
    const { item, page } = segment;
    // Rotated or vertical text has no simple box; it is still read aloud.
    if (to <= from || length <= 0 || Math.abs(item.transform[1] ?? 0) > 0.01) continue;
    const [vx0, , vx1, vy1] = page.viewBox;
    const width = vx1 - vx0 || 1;
    const height = page.viewBox[3] - page.viewBox[1] || 1;
    const size = fontSize(item);
    const left =
      (item.transform[4] ?? 0) + (item.width * (from - segment.start)) / length;
    const right =
      (item.transform[4] ?? 0) + (item.width * (to - segment.start)) / length;
    const baseline = item.transform[5] ?? 0;
    const box = {
      page: page.pageNumber,
      x0: (left - vx0) / width,
      x1: (right - vx0) / width,
      y0: (vy1 - (baseline + size * 0.9)) / height,
      y1: (vy1 - (baseline - size * 0.25)) / height,
    };
    const existing = byLine.get(segment.lineId);
    if (existing) {
      existing.x0 = Math.min(existing.x0, box.x0);
      existing.x1 = Math.max(existing.x1, box.x1);
      existing.y0 = Math.min(existing.y0, box.y0);
      existing.y1 = Math.max(existing.y1, box.y1);
    } else {
      byLine.set(segment.lineId, box);
    }
  }
  return [...byLine.values()].map((box) => ({
    page: box.page,
    x: Math.max(0, box.x0 - 0.003),
    y: Math.max(0, box.y0),
    width: Math.min(1, box.x1 - box.x0 + 0.006),
    height: Math.min(1, box.y1 - box.y0),
  }));
}

/** Every sentence of the paper, in reading order. */
export function paperSentences(
  pages: PaperPage[],
  options: PaperTextOptions = defaultPaperTextOptions,
): PaperSentence[] {
  const sentences: PaperSentence[] = [];
  const { blocks, lastReference } = buildBlocks(pages, options);
  for (const block of blocks) {
    const ranges =
      block.kind === "heading"
        ? [[0, block.text.length] as [number, number]]
        : splitSentences(block.text);
    ranges.forEach(([start, end], index) => {
      const text = block.text.slice(start, end).replace(/\s+/g, " ").trim();
      const spoken = toSpokenText(text, { ...options, lastReference }, block.kind);
      if (!spoken) return;
      const rects = rectsFor(start, end, block.segments);
      const firstSegment =
        block.segments.find((segment) => segment.end > start) ?? block.segments[0];
      sentences.push({
        page: rects[0]?.page ?? firstSegment?.page.pageNumber ?? 1,
        text,
        spoken,
        kind: block.kind,
        paragraphStart: index === 0,
        rects,
      });
    });
  }
  return sentences;
}

/** A rectangle of the unrotated page as it appears after rotating the page. */
export function rotateRect(rect: PaperRect, rotation: number): PaperRect {
  switch (((rotation % 360) + 360) % 360) {
    case 90:
      return {
        x: 1 - rect.y - rect.height,
        y: rect.x,
        width: rect.height,
        height: rect.width,
      };
    case 180:
      return {
        x: 1 - rect.x - rect.width,
        y: 1 - rect.y - rect.height,
        width: rect.width,
        height: rect.height,
      };
    case 270:
      return {
        x: rect.y,
        y: 1 - rect.x - rect.width,
        width: rect.height,
        height: rect.width,
      };
    default:
      return rect;
  }
}
