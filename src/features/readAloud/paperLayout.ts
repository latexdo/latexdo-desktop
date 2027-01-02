// Works out what each line of a compiled paper is: running text, a heading, a
// caption, a footnote, a formula, or something nobody reads out (author block,
// running header, page number, labels inside a figure, table cells, code).
// pdf.js only gives loose pieces of text with positions, so this goes by size,
// font, position and how much the words look like sentences.

/** The subset of a pdf.js text item that reading needs. */
export interface PaperTextItem {
  str: string;
  /** [a, b, c, d, e, f] — e/f is the baseline origin in PDF user space. */
  transform: number[];
  width: number;
  height: number;
  hasEOL?: boolean;
  fontName?: string;
  /** Set for fixed-width fonts, which papers use for code. */
  mono?: boolean;
}

export interface PaperPage {
  pageNumber: number;
  /** [x0, y0, x1, y1] of the page in PDF user space. */
  viewBox: [number, number, number, number];
  items: PaperTextItem[];
}

export interface Segment {
  start: number;
  end: number;
  item: PaperTextItem;
  lineId: number;
  page: PaperPage;
}

export type LineRole =
  | "text"
  | "heading"
  | "caption"
  | "footnote"
  | "equation"
  /** Table cells, figure labels, code. */
  | "matter"
  /** Page numbers, running headers, notices, the author block. */
  | "furniture";

export interface Line {
  id: number;
  page: PaperPage;
  text: string;
  segments: Segment[];
  x0: number;
  x1: number;
  y: number;
  size: number;
  /** Larger than `size` in small capitals. */
  maxSize: number;
  font: string;
  mono: boolean;
  /** Starts with a raised mark such as ¹ or ∗, as footnotes do. */
  marked: boolean;
  role: LineRole;
}

export interface PaperLayout {
  lines: Line[];
  bodySize: number;
  /** A gap (in units of the font size) that separates paragraphs. */
  paragraphGap: number;
}

interface RawLine {
  page: PaperPage;
  items: PaperTextItem[];
  y: number;
  size: number;
}

export const fontSize = (item: PaperTextItem) =>
  Math.hypot(item.transform[2] ?? 0, item.transform[3] ?? 0) || item.height || 10;
const left = (item: PaperTextItem) => item.transform[4] ?? 0;
const right = (item: PaperTextItem) => left(item) + item.width;
const baseline = (item: PaperTextItem) => item.transform[5] ?? 0;
const isRotated = (item: PaperTextItem) =>
  Math.abs(item.transform[1] ?? 0) > 0.1 * fontSize(item);

function median(values: number[], fallback: number): number {
  if (!values.length) return fallback;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function rawLines(page: PaperPage): RawLine[] {
  const lines: RawLine[] = [];
  const letters = (items: PaperTextItem[]) =>
    items.reduce((sum, item) => sum + item.str.trim().length, 0);
  const rotated = page.items.filter(isRotated);
  // The arXiv stamp and axis labels run up the page. On a page that is turned
  // as a whole, the turned text is the text.
  const items =
    letters(rotated) * 2 < letters(page.items)
      ? page.items.filter((item) => !isRotated(item))
      : page.items;

  let line: RawLine | null = null;
  let weight = 0;
  let previous: PaperTextItem | null = null;
  let ended = false;
  /** Where the last full-size piece of the line ends. */
  let mainRight = 0;
  for (const item of items) {
    if (!item.str) {
      ended ||= Boolean(item.hasEOL);
      continue;
    }
    const size = fontSize(item);
    if (line && previous) {
      const dy = Math.abs(baseline(item) - line.y);
      const gap = left(item) - right(previous);
      const tallest = Math.max(size, line.size);
      const follows = gap > -1.2 * tallest && gap < 1.2 * tallest;
      const breaks = ended
        ? // An inline fraction ends the line for pdf.js, but the text goes on.
          // The same goes for a lowered piece under a raised one: +160 over −180.
          !(dy < 0.1 * tallest && gap > -1 && follows) &&
          !(
            size < 0.86 * line.size &&
            dy < 0.6 * line.size &&
            left(item) > mainRight - 1 &&
            gap < 0.3 * line.size
          )
        : (dy > 0.6 * tallest && !(follows && dy < 1.2 * tallest)) ||
          // Moving far left on the same baseline means a new column.
          left(item) < left(previous) - size * 2;
      if (breaks) {
        lines.push(line);
        line = null;
      }
    }
    if (!line) {
      line = { page, items: [], y: baseline(item), size };
      weight = 0;
    }
    line.items.push(item);
    // The line's size is the size of most of its characters.
    if (item.str.trim().length > weight) {
      weight = item.str.trim().length;
      line.size = size;
      line.y = baseline(item);
    }
    if (item.str.trim() && size >= 0.86 * line.size) mainRight = right(item);
    previous = item;
    ended = Boolean(item.hasEOL);
  }
  if (line) lines.push(line);
  // A line is as large as most of its characters: in "P_drop = 0.1" the longest
  // piece is the small one.
  for (const entry of lines) {
    const weights = new Map<string, number>();
    for (const item of entry.items) {
      const key = String(Math.round(fontSize(item) * 2) / 2);
      weights.set(key, (weights.get(key) ?? 0) + item.str.trim().length);
    }
    const main = Number(heaviest(weights));
    const largest = entry.items
      .filter((item) => Math.abs(fontSize(item) - main) <= 0.3)
      .sort((a, b) => b.str.trim().length - a.str.trim().length)[0];
    if (largest) {
      entry.size = fontSize(largest);
      entry.y = baseline(largest);
    }
  }
  return lines.filter((entry) => entry.items.some((item) => item.str.trim()));
}

const footnoteMark = /^[\s\d,∗*⋆†‡§¶‖#]+$/u;

/** Is a raised number here a note mark, rather than a power? */
function isNoteMark(before: string, mark: string): boolean {
  // "SacreBLEU" with a raised f: a lettered note.
  if (/^[a-z]$/.test(mark) && /\p{L}{3,}$/u.test(before)) return true;
  if (!footnoteMark.test(mark)) return false;
  if (/[∗⋆†‡§¶‖]/u.test(mark) && !/\d/.test(mark)) return true;
  if (/\p{L}{2,}\s*$|[.,;:?!”"’'\]]\s*$/u.test(before)) return true;
  const group = /\(([^()]*)\)$/.exec(before);
  return Boolean(group && /\p{L}{3,}/u.test(group[1]));
}

/** Writes a line out, with x_i for lowered and x^2 for raised pieces. */
function composeLine(raw: RawLine, id: number, bodyFont: string): Line {
  const { page, size, y } = raw;
  const items = raw.items;
  let text = "";
  let marked = false;
  const segments: Segment[] = [];
  const add = (item: PaperTextItem, str = item.str) => {
    const start = text.length;
    text += str;
    segments.push({ start, end: text.length, item, lineId: id, page });
  };
  const script = (item: PaperTextItem): "up" | "down" | null => {
    if (!item.str.trim() || fontSize(item) >= 0.86 * size) return null;
    const dy = baseline(item) - y;
    return dy > 0.2 * size ? "up" : dy < -0.07 * size ? "down" : null;
  };

  let previous: PaperTextItem | null = null;
  let below: { y: number; size: number } | null = null;
  let afterFraction = false;
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    const kind = script(item);
    const gap = previous ? left(item) - right(previous) : 0;
    const spaced = gap > 0.12 * Math.min(size, fontSize(item));

    if (below) {
      // Inside the lower half of an inline fraction until the text goes on.
      const inFraction =
        fontSize(item) < 0.86 * size && baseline(item) < y + 0.2 * size;
      if (inFraction) {
        if (/^√+$/u.test(item.str.trim())) {
          add(item);
        } else if (!below.size) {
          below = { y: baseline(item), size: fontSize(item) };
          add(item);
        } else {
          if (fontSize(item) < 0.86 * below.size && item.str.trim()) text += "_";
          add(item);
        }
        previous = item;
        continue;
      }
      below = null;
      afterFraction = true;
    }

    if (kind) {
      const run = [item];
      while (items[i + run.length] && script(items[i + run.length]) === kind)
        run.push(items[i + run.length]);
      const written = run
        .map((entry) => entry.str)
        .join("")
        .trim();
      const next = items[i + run.length];
      const isFraction =
        kind === "up" &&
        next !== undefined &&
        fontSize(next) < 0.86 * size &&
        left(next) < right(run[run.length - 1]) - 0.5 &&
        (!text || /\s$/.test(text) || spaced);
      if (isFraction) {
        if (text && !/\s$/.test(text)) text += " ";
        run.forEach((entry) => add(entry));
        text += " over ";
        below = { y: 0, size: 0 };
      } else if (kind === "up" && !text.trim() && footnoteMark.test(written)) {
        marked = true;
      } else if (kind === "up" && isNoteMark(text, written)) {
        // The mark itself is not read.
      } else if (kind === "up" && /^(?:st|nd|rd|th)$/i.test(written)) {
        run.forEach((entry) => add(entry));
      } else {
        text = text.trimEnd();
        const braces = written.length > 1;
        text += `${kind === "up" ? "^" : "_"}${braces ? "{" : ""}`;
        run.forEach((entry) => add(entry));
        if (braces) text = `${text}}`;
      }
      previous = run[run.length - 1];
      i += run.length - 1;
      continue;
    }

    // A large first letter belongs to the word after it.
    if (
      /^\p{Lu}$/u.test(text) &&
      previous &&
      fontSize(previous) > 1.8 * fontSize(item)
    ) {
      add(item, item.str.trimStart());
      previous = item;
      continue;
    }

    const wasScript = previous !== null && script(previous) !== null;
    if (
      text &&
      !/\s$/.test(text) &&
      !/^\s/.test(item.str) &&
      ((spaced && !(wasScript && /^[.,;:)\]]/.test(item.str))) ||
        ((wasScript || afterFraction) && /^[\p{L}\d]/u.test(item.str)))
    ) {
      text += " ";
    }
    afterFraction = false;
    // "Residual Dropout We apply…": a bold lead-in is its own short sentence.
    if (
      previous &&
      item.fontName !== undefined &&
      item.fontName === bodyFont &&
      lastFont(items, i) !== bodyFont &&
      segments.every((segment) => segment.item.fontName !== bodyFont) &&
      /^\s*\p{Lu}/u.test(item.str) &&
      /^(?:[\d.]+\s+)?\p{Lu}[^.!?:]*\p{L}\s*$/u.test(text) &&
      text.trim().split(/\s+/).length <= 8
    ) {
      text = `${text.trimEnd()}. `;
    }
    add(item);
    previous = item;
  }

  const visible = items.filter((item) => item.str.trim());
  const weights = new Map<string, number>();
  let mono = 0;
  let total = 0;
  for (const item of visible) {
    const length = item.str.trim().length;
    total += length;
    if (item.mono) mono += length;
    const font = item.fontName ?? "";
    weights.set(font, (weights.get(font) ?? 0) + length);
  }
  return {
    id,
    page,
    text,
    segments,
    x0: Math.min(...visible.map(left)),
    x1: Math.max(...visible.map(right)),
    y,
    size,
    maxSize: Math.max(size, ...visible.map(fontSize)),
    font: heaviest(weights),
    mono: mono > 0.6 * total,
    marked,
    role: "text",
  };
}

function lastFont(items: PaperTextItem[], before: number): string | undefined {
  for (let i = before - 1; i >= 0; i -= 1)
    if (items[i].str.trim()) return items[i].fontName;
  return undefined;
}

function heaviest(weights: Map<string, number>): string {
  let best = "";
  let most = -1;
  for (const [key, weight] of weights) if (weight > most) [best, most] = [key, weight];
  return best;
}

export const referencesHeading =
  /^\s*(?:\d+\.?|[IVX]+\.)?\s*(?:references|bibliography|works cited|literature cited|références|bibliographie|literatur(?:verzeichnis)?|referencias|bibliografía)\s*$/iu;

const sectionHeading =
  /^\s*(?:\d+(?:\.\d+)*\.?|[A-Z](?:\.\d+)*\.?|[IVX]+\.)\s+\p{Lu}[^.!?]{0,90}\??$/u;

const namedHeading =
  /^\s*(?:abstract|introduction|background|related work|method(?:s|ology)?|experiments?|results|discussion|conclusions?|acknowledge?ments?|appendix(?:\s+\p{Lu})?|limitations|future work|résumé|zusammenfassung|resumen)\s*$/iu;

const abstractStart = /^\s*(?:abstract|summary|résumé|zusammenfassung|resumen)\b/iu;
const introductionStart = /^\s*(?:(?:\d+|I)\.?\s+)?i\s?ntroduction\s*$/iu;

/** Blocks publishers add around a paper. */
const notice =
  /^\s*(?:permission to make|copyright\b|©|\(c\) (?:19|20)\d\d|acm reference format|ccs concepts|categories and subject|(?:additional )?key\s?words\b|index terms|general terms|manuscript received|provided proper attribution|preprint\. |under review|published as a conference paper|accepted (?:at|to|for)|to appear in|this work is licensed|arxiv:\d)/i;

const captionStart =
  /^\s*(?:figure|fig\.|table|tab\.|algorithm|listing|scheme|tableau|abbildung|abb\.|tabelle|figura|tabla)\s*(?:\d+|[IVX]+|[A-Z]\.?\d+)(?:\.\d+)*[a-z]?\s*(?:[:.|–—-]|$)/iu;

/** Small words that hold sentences together, which tables and labels lack. */
const linkingWords = new Set(
  (
    "the of a an and to in is are was were we for that with on as by this it be from or not have has can our which these their at but than " +
    "le la les des du de et un une est sont dans pour que qui nous sur par avec au aux ce cette " +
    "der die das und ist sind von zu den mit im auf für ein eine wir nicht dass werden " +
    "el los las en es son por con para una del se il di che non gli os as um uma do da dos das em com"
  ).split(" "),
);

const words = (text: string) => text.match(/[\p{L}\d][^\s]*/gu) ?? [];
const linkingCount = (text: string) =>
  words(text).filter((word) =>
    linkingWords.has(word.toLowerCase().replace(/[^\p{L}]+$/u, "")),
  ).length;

const mathSymbols = /[=+−∑∫∏√≤≥≈∈∉∀∃∂∇∞→←↔⇒⇔×÷±∝⊂⊆∪∩|‖]/u;

export function isEquationLine(text: string): boolean {
  const compact = text.replace(/\s+/g, "");
  if (/^[^\p{L}\d]*$/u.test(compact)) return true;
  if (compact.length < 2) return false;
  const letters = compact.match(/\p{L}/gu)?.length ?? 0;
  const longWords = text.match(/\b\p{Ll}{3,}\b/gu)?.length ?? 0;
  if (letters / compact.length < 0.5) return true;
  // Stray pieces of a display formula: "N", "X", "i=1" on their own lines.
  if (compact.length <= 6 && longWords === 0 && !/[.!?:]$/.test(compact)) return true;
  return longWords <= 1 && mathSymbols.test(text);
}

/** Has the text come to a stop, so that what follows starts afresh? */
export const isFinished = (text: string) => /[.!?:…]["”’)\]]*\s*$/u.test(text);

export function analysePaper(pages: PaperPage[]): PaperLayout {
  const raw = pages.flatMap(rawLines);
  const bodySize = median(
    raw.flatMap((line) => {
      const length = line.items.reduce((sum, item) => sum + item.str.length, 0);
      return Array<number>(Math.min(40, Math.ceil(length / 10))).fill(line.size);
    }),
    10,
  );
  const fonts = new Map<string, number>();
  for (const line of raw) {
    if (Math.abs(line.size - bodySize) > 0.6) continue;
    for (const item of line.items) {
      if (item.mono) continue;
      const font = item.fontName ?? "";
      fonts.set(font, (fonts.get(font) ?? 0) + item.str.trim().length);
    }
  }
  const bodyFont = heaviest(fonts);
  const lines = raw
    .map((line, id) => composeLine(line, id, bodyFont))
    .filter((line) => line.text.trim());

  const isBody = (line: Line) => Math.abs(line.size - bodySize) <= 0.07 * bodySize;
  const prose = lines.filter((line) => isBody(line) && linkingCount(line.text) >= 2);
  const width = median(
    prose
      .filter((line) => words(line.text).length >= 6)
      .map((line) => line.x1 - line.x0),
    0,
  );
  const leading = median(
    lines.flatMap((line, i) => {
      const before = lines[i - 1];
      if (!before || !isBody(line) || !isBody(before) || before.page !== line.page)
        return [];
      const gap = (before.y - line.y) / line.size;
      return gap > 0.8 && gap < 3 && linkingCount(line.text) >= 2 ? [gap] : [];
    }),
    1.2,
  );
  const paragraphGap = Math.max(1.45, leading * 1.21);
  // In a language these small words do not cover, sentences cannot be told
  // from labels by them; then every line counts as text.
  const allWords = lines.reduce((sum, line) => sum + words(line.text).length, 0);
  const allLinking = lines.reduce((sum, line) => sum + linkingCount(line.text), 0);
  const knownLanguage = allWords >= 150 && allLinking / allWords > 0.15;

  const below = (upper: Line, lower: Line) =>
    upper.page === lower.page &&
    upper.y > lower.y &&
    Math.min(upper.x1, lower.x1) - Math.max(upper.x0, lower.x0) >
      0.5 * Math.min(upper.x1 - upper.x0, lower.x1 - lower.x0);
  const follows = (upper: Line, lower: Line) =>
    below(upper, lower) &&
    upper.y - lower.y <= paragraphGap * Math.max(upper.size, lower.size) &&
    Math.abs(upper.size - lower.size) <= 0.6;

  const edges = new Map<PaperPage, number[]>();
  for (const page of pages)
    edges.set(
      page,
      prose.filter((line) => line.page === page).map((line) => line.x0),
    );
  const allEdges = prose.map((line) => line.x0);
  /** At the left side of a text column, or indented as a paragraph is. */
  const atMargin = (line: Line) => {
    const near = (edge: number) =>
      line.x0 > edge - 2 && line.x0 < edge + 2.2 * line.size;
    return (
      (edges.get(line.page) ?? []).filter(near).length >= 2 ||
      allEdges.filter(near).length >= 5
    );
  };

  markFurniture(lines);

  const isHeading = (line: Line): boolean => {
    const text = line.text.trim();
    const size = /\p{Ll}/u.test(text) ? line.size : line.maxSize;
    if (!text || text.length > 140 || line.mono) return false;
    if (referencesHeading.test(text)) return true;
    const standsOut =
      line.size >= 1.05 * bodySize ||
      line.font === "" ||
      line.font !== bodyFont ||
      !/\p{Ll}/u.test(text);
    if (
      namedHeading.test(text) &&
      standsOut &&
      /^\p{Lu}/u.test(text) &&
      size >= 0.93 * bodySize
    )
      return true;
    if (/[.,;:]$/.test(text) || captionStart.test(text)) return false;
    if (
      standsOut &&
      sectionHeading.test(text) &&
      /\p{L}{3,}/u.test(text) &&
      words(text).length <= 16 &&
      size >= 0.93 * bodySize &&
      !(mathSymbols.test(text) && linkingCount(text) === 0) &&
      (atMargin(line) || !knownLanguage || !/\p{Ll}/u.test(text))
    )
      return true;
    const [pageLeft, , pageRight] = line.page.viewBox;
    const centred =
      Math.abs((line.x0 + line.x1) / 2 - (pageLeft + pageRight) / 2) <
      0.03 * (pageRight - pageLeft);
    return (
      line.size >= bodySize * 1.15 &&
      /\p{L}{3,}/u.test(text) &&
      /^[\p{Lu}\d]/u.test(text) &&
      // Labels in a figure can be large too, but stand anywhere.
      (atMargin(line) || centred || !knownLanguage || line.page === pages[0])
    );
  };

  const active = () => lines.filter((line) => line.role === "text");
  for (const line of active()) if (isHeading(line)) line.role = "heading";
  // The second line of a long heading.
  lines.forEach((line, i) => {
    const before = lines[i - 1];
    if (
      line.role === "text" &&
      before?.role === "heading" &&
      line.font !== bodyFont &&
      line.font === before.font &&
      Math.abs(line.size - before.size) < 0.3 &&
      follows(before, line) &&
      words(before.text).length >= 4 &&
      words(line.text).length <= 10
    )
      line.role = "heading";
  });
  // First: a figure on page one can come before the title in the file.
  markCaptions(lines, follows, paragraphGap);
  markFrontMatter(lines, bodySize, isHeading);
  for (const line of active())
    if (line.mono || algorithmLine.test(line.text)) line.role = "matter";
  markNotices(lines, follows);
  markFootnotes(lines, bodySize, below);

  // Formulas, but not the short last line of a paragraph ("in 2017.").
  let before: Line | null = null;
  for (const line of lines) {
    if (line.role !== "text") {
      before = null;
      continue;
    }
    const text = line.text.trim();
    const isTail =
      before !== null &&
      follows(before, line) &&
      !isFinished(before.text) &&
      before.x1 - before.x0 > 0.85 * width &&
      Math.abs(line.x0 - before.x0) < 2.2 * line.size &&
      /[.,;:)]$/.test(text) &&
      !/\(\d+[a-z]?\)$/.test(text);
    const displayed =
      (mathSymbols.test(text) || /\(\d+(?:\.\d+)?[a-z]?\)\s*$/.test(text)) &&
      linkingCount(text) <= 1 &&
      (text.match(/(?<![\p{L}_{])\p{Ll}{4,}\b/gu)?.length ?? 0) <= 2 &&
      line.x1 - line.x0 < 0.95 * (width || Infinity) &&
      !edges.get(line.page)?.some((edge) => Math.abs(edge - line.x0) < 2);
    // A full line of a paragraph can be mostly symbols too.
    const runsOn =
      before !== null &&
      width > 0 &&
      follows(before, line) &&
      Math.abs(line.x0 - before.x0) < 2 &&
      line.x1 - line.x0 > 0.9 * width &&
      before.x1 - before.x0 > 0.85 * width &&
      /\p{L}{3,}/u.test(text) &&
      !/\(\d+[a-z]?\)$/.test(text);
    if (!isTail && !runsOn && (isEquationLine(text) || displayed)) {
      line.role = "equation";
      before = null;
      continue;
    }
    before = line;
  }

  if (knownLanguage) markMatter(lines, follows, isBody, atMargin, bodyFont);
  joinDropCaps(lines, bodySize);
  return { lines, bodySize, paragraphGap };
}

/** Page numbers, and headers and footers that come back on other pages. */
function markFurniture(lines: Line[]) {
  const seen = new Map<string, Set<PaperPage>>();
  const place = (line: Line) => {
    const [, bottom, , top] = line.page.viewBox;
    return (line.y - bottom) / (top - bottom || 1);
  };
  const inMargin = (line: Line) => place(line) > 0.88 || place(line) < 0.1;
  const key = (line: Line) =>
    `${place(line) > 0.5 ? "top" : "bottom"}:${line.text
      .replace(/\d+/g, "#")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase()}`;
  const extremes = new Map<PaperPage, { top: number; bottom: number }>();
  for (const line of lines) {
    const range = extremes.get(line.page) ?? { top: -Infinity, bottom: Infinity };
    range.top = Math.max(range.top, line.y);
    range.bottom = Math.min(range.bottom, line.y);
    extremes.set(line.page, range);
    if (!inMargin(line)) continue;
    const pages = seen.get(key(line)) ?? new Set();
    pages.add(line.page);
    seen.set(key(line), pages);
  }
  let contents: PaperPage | null = null;
  for (const line of lines) {
    // A table of contents: its heading, then lines ending in a page number.
    const dotted = /(?:\.\s?){4,}\s*\d{1,4}\s*$/.test(line.text);
    if (/^\s*(?:table of )?contents\s*$/i.test(line.text)) {
      contents = line.page;
      line.role = "furniture";
      continue;
    }
    if (
      contents &&
      (dotted || (contents === line.page && /\s\d+\s*$/.test(line.text)))
    ) {
      line.role = "furniture";
      continue;
    }
    const range = extremes.get(line.page)!;
    const outermost = line.y >= range.top - 1 || line.y <= range.bottom + 1;
    const isFolio =
      /^\s*(?:page\s+)?(?:\d{1,5}|[ivxl]{1,6})(?:\s*(?:of|\/|:)\s*\d{1,4})?\s*$/i.test(
        line.text,
      ) &&
      (outermost || inMargin(line));
    if (isFolio || (inMargin(line) && (seen.get(key(line))?.size ?? 0) >= 2))
      line.role = "furniture";
  }
}

/** Everything around the title up to the abstract: notices, names, addresses. */
function markFrontMatter(
  lines: Line[],
  bodySize: number,
  isHeading: (line: Line) => boolean,
) {
  const first = lines[0]?.page;
  const opening = lines.filter((line) => line.page === first);
  const candidates = opening.filter(
    (line) =>
      line.role !== "furniture" &&
      line.size >= 1.2 * bodySize &&
      /\p{L}{3,}/u.test(line.text) &&
      (line.size >= 1.35 * bodySize || !sectionHeading.test(line.text)) &&
      !namedHeading.test(line.text) &&
      !notice.test(line.text),
  );
  if (!candidates.length) return;
  const titleSize = Math.max(...candidates.map((line) => line.size));
  const start = lines.findIndex(
    (line) => candidates.includes(line) && line.size > titleSize - 0.5,
  );
  let end = start;
  while (
    lines[end + 1]?.page === first &&
    Math.abs(lines[end + 1].size - titleSize) < 0.5
  )
    end += 1;
  const reads = (at: number) =>
    linkingCount(lines[at]?.text ?? "") >= 2 && words(lines[at].text).length >= 7;
  let stop = -1;
  for (let i = end + 1; i < lines.length; i += 1) {
    const text = lines[i].text;
    if (
      abstractStart.test(text) ||
      (introductionStart.test(text) && isHeading(lines[i])) ||
      // No "Abstract" heading: the first real paragraph.
      (reads(i) && reads(i + 1) && reads(i + 2))
    ) {
      stop = i;
      break;
    }
  }
  if (stop < 0) return;
  for (let i = start; i <= end; i += 1) lines[i].role = "heading";
  for (let i = 0; i < stop; i += 1)
    if ((i < start || i > end) && lines[i].role !== "caption")
      lines[i].role = "furniture";
}

function markNotices(lines: Line[], follows: (a: Line, b: Line) => boolean) {
  const early = lines.filter(
    (line) =>
      (line.role === "text" || line.role === "heading") && line.page.pageNumber <= 2,
  );
  let within: Line | null = null;
  // "Keywords" as a heading of its own: up to the next heading.
  let underHeading = 0;
  for (const line of early) {
    if (line.role === "heading") {
      underHeading = notice.test(line.text) && words(line.text).length <= 4 ? 8 : 0;
      if (underHeading) line.role = "furniture";
      within = null;
      continue;
    }
    if (underHeading) {
      underHeading -= 1;
      line.role = "furniture";
      continue;
    }
    if (notice.test(line.text) || (within && follows(within, line))) {
      line.role = "furniture";
      within = line;
    } else within = null;
  }
}

function markFootnotes(
  lines: Line[],
  bodySize: number,
  below: (a: Line, b: Line) => boolean,
) {
  const starts: Line[] = [];
  for (const line of lines) {
    if (line.role !== "text") continue;
    const [, bottom, , top] = line.page.viewBox;
    const isLow = line.y < bottom + 0.55 * (top - bottom);
    if (line.size > 0.95 * bodySize) {
      // Notes as large as the text: known by their raised mark alone.
      const last = starts[starts.length - 1];
      const goesOn =
        last !== undefined &&
        last.id === line.id - 1 &&
        last.size > 0.95 * bodySize &&
        below(last, line) &&
        last.y - line.y < 1.4 * line.size;
      if ((line.marked && isLow) || goesOn) {
        line.role = "footnote";
        starts.push(line);
      }
      continue;
    }
    const begins =
      isLow &&
      (line.marked ||
        /^\s*[∗*†‡]/u.test(line.text) ||
        // Where the authors work, at the foot of the first page.
        (line.page.pageNumber === 1 &&
          /\b(?:is|are) with (?:the )?\p{Lu}|\be-?mails?:|corresponding author/iu.test(
            line.text,
          )));
    // Once a column has reached its notes, only notes come below.
    if (begins || starts.some((start) => below(start, line))) {
      line.role = "footnote";
      starts.push(line);
    }
  }
}

/** The numbered or labelled lines of an algorithm. */
const algorithmLine =
  /^\s*(?:(?:require|ensure|input|output|\d{1,2}):|end (?:while|for|if|function)\b|(?:while|for)\b.*\bdo\s*$|if\b.*\bthen\s*$)/i;

function markCaptions(
  lines: Line[],
  follows: (a: Line, b: Line) => boolean,
  paragraphGap: number,
) {
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.role !== "text" || !captionStart.test(line.text)) continue;
    const before = lines[i - 1];
    // "…as depicted in / Figure 2. The model…" is running text.
    if (
      before?.role === "text" &&
      before.page === line.page &&
      follows(before, line) &&
      Math.abs(before.x0 - line.x0) < 2.2 * line.size &&
      linkingCount(before.text) >= 1 &&
      !isFinished(before.text)
    )
      continue;
    line.role = "caption";
    let last = line;
    for (let j = i + 1; j < lines.length; j += 1) {
      const next = lines[j];
      const loneLabel = /^\s*\p{L}+\.?\s+[\dIVX]+[.:]?\s*$/u.test(last.text);
      const cells =
        isFinished(last.text) &&
        !loneLabel &&
        linkingCount(next.text) === 0 &&
        words(next.text).length > 1;
      if (
        next.role !== "text" ||
        cells ||
        algorithmLine.test(next.text) ||
        captionStart.test(next.text) ||
        !(
          follows(last, next) ||
          (loneLabel &&
            last.page === next.page &&
            last.y - next.y > 0 &&
            last.y - next.y < (paragraphGap + 0.4) * last.size)
        )
      )
        break;
      next.role = "caption";
      last = next;
    }
  }
}

/** Table cells and labels inside figures: words that do not form sentences. */
function markMatter(
  lines: Line[],
  follows: (a: Line, b: Line) => boolean,
  isBody: (line: Line) => boolean,
  atMargin: (line: Line) => boolean,
  bodyFont: string,
) {
  let cluster: Line[] = [];
  let lastText: Line | null = null;
  const close = () => {
    if (!cluster.length) return;
    const text = cluster.map((line) => line.text).join(" ");
    const all = words(text);
    const count = all.length;
    const numbers = all.filter((word) => /\d/.test(word)).length;
    const goesOn =
      lastText !== null && !isFinished(lastText.text) && /^\p{Ll}/u.test(text.trim());
    const settled = cluster.some(
      (line) => isBody(line) && atMargin(line) && line.font === bodyFont,
    );
    const ratio = linkingCount(text) / Math.max(1, count);
    const reads =
      count >= 12
        ? ratio >= (settled ? 0.1 : 0.17)
        : settled &&
          // The last words of a sentence may stand alone in the next column.
          (goesOn ||
            (isFinished(text) && numbers * 2 <= count) ||
            (ratio > 0 && numbers === 0));
    if (reads) lastText = cluster[cluster.length - 1];
    else for (const line of cluster) line.role = "matter";
    cluster = [];
  };
  for (const line of lines) {
    if (line.role !== "text") {
      close();
      continue;
    }
    const last = cluster[cluster.length - 1];
    if (last && !follows(last, line)) close();
    cluster.push(line);
  }
  close();
}

/** A large first letter belongs to the word after it. */
function joinDropCaps(lines: Line[], bodySize: number) {
  for (let i = 0; i < lines.length - 1; i += 1) {
    const line = lines[i];
    if (!/^\s*\p{Lu}\s*$/u.test(line.text) || line.size < 1.8 * bodySize) continue;
    const next = lines
      .slice(i + 1, i + 4)
      .find((entry) => entry.role === "text" && /^\p{L}/u.test(entry.text));
    if (!next || next.page !== line.page) continue;
    const letter = line.text.trim();
    next.text = letter + next.text;
    for (const segment of next.segments) {
      segment.start += letter.length;
      segment.end += letter.length;
    }
    line.role = "furniture";
  }
}
