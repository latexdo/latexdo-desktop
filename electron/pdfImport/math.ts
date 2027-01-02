/**
 * Formula reconstruction.
 *
 * A rendered formula is a two dimensional arrangement of glyphs, so recovering the
 * source means recovering that structure rather than reading characters in order.
 * The approach is a baseline structure tree: composite constructions that are
 * delimited by drawn rules (fractions, radicals) are extracted first and collapsed
 * into single units, then the remaining units are walked left to right against a
 * dominant baseline, and anything sitting measurably above or below that baseline
 * with a smaller point size becomes a superscript, a subscript, or the limit of a
 * large operator. Scripts recurse through the same procedure.
 */

import { isExtensionFont, mathAlphabetCommand } from "./fonts.js";
import type { Glyph, RuleSegment } from "./model.js";
import { median } from "./model.js";
import {
  escapeText,
  mathAccents,
  mathOperatorNames,
  mathSymbolFor,
  mathTextIdentifiers,
  plainMathLetter,
  type MathClass,
} from "./symbols.js";

export interface MathContext {
  /** Horizontal rules on the page, used to find fraction bars and radicals. */
  rules: RuleSegment[];
  /** Nominal point size of running maths, used for relative size judgements. */
  baseSize: number;
  packages: Set<string>;
  warnings: string[];
  /** Inside a matrix: a jump between baselines this large leads to another row. */
  rowGap?: number;
}

export interface MathResult {
  latex: string;
  /** 0 to 1. Below about 0.6 the caller should flag the formula for review. */
  confidence: number;
  /** True when the region is laid out as several aligned lines. */
  multiline: boolean;
}

interface Unit {
  latex: string;
  mathClass: MathClass;
  left: number;
  right: number;
  top: number;
  bottom: number;
  /** Baseline the unit sits on, or the visual centre for composite units. */
  baseline: number;
  size: number;
  /** Single letter contents, so adjacent letters can be merged into words. */
  letter?: string;
  upright?: boolean;
  /** Delimiters drawn from an extension font, or otherwise oversized. */
  stretchy?: boolean;
  /** The bracket itself, without the scripts added to it since. */
  delimiter?: string;
  /** Marks units that already carry their own scripts. */
  closed?: boolean;
  sup?: boolean;
  sub?: boolean;
  penalty: number;
}

const openDelimiters = new Set([
  "(",
  "[",
  "\\{",
  "\\langle",
  "\\lceil",
  "\\lfloor",
  "\\llbracket",
]);
const closeDelimiters = new Set([
  ")",
  "]",
  "\\}",
  "\\rangle",
  "\\rceil",
  "\\rfloor",
  "\\rrbracket",
]);
const delimiterPairs = new Map<string, string>([
  ["(", ")"],
  ["[", "]"],
  ["\\{", "\\}"],
  ["\\langle", "\\rangle"],
  ["\\lceil", "\\rceil"],
  ["\\lfloor", "\\rfloor"],
  ["\\llbracket", "\\rrbracket"],
]);

const bigOperators = new Set([
  "\\sum",
  "\\prod",
  "\\coprod",
  "\\int",
  "\\iint",
  "\\iiint",
  "\\oint",
  "\\bigcap",
  "\\bigcup",
  "\\bigwedge",
  "\\bigvee",
  "\\bigoplus",
  "\\bigotimes",
  "\\bigodot",
  "\\biguplus",
  "\\bigsqcup",
  "\\lim",
  "\\limsup",
  "\\liminf",
  "\\max",
  "\\min",
  "\\sup",
  "\\inf",
]);

function glyphHeight(glyph: Glyph): number {
  return glyph.size;
}

/** Wraps `body` in braces. Always explicit, so the generated source reads clearly. */
function brace(body: string): string {
  return `{${body.trim()}}`;
}

function isHorizontalRule(rule: RuleSegment): boolean {
  return rule.horizontal && rule.x2 - rule.x1 > 1.5;
}

function unitFromGlyph(glyph: Glyph, context: MathContext): Unit | null {
  if (glyph.space) {
    return null;
  }
  const styled = plainMathLetter(glyph.text);
  const character = styled?.letter ?? glyph.text;
  if (!character) {
    return null;
  }

  const alphabet = styled ? styled.alphabet : mathAlphabetCommand(glyph.font);
  const height = glyphHeight(glyph);
  const base: Omit<Unit, "latex" | "mathClass"> = {
    left: glyph.x,
    right: glyph.x + glyph.width,
    top: glyph.y - height * 0.75,
    bottom: glyph.y + height * 0.25,
    baseline: glyph.y,
    size: height,
    penalty: 0,
  };

  // A letter: the maths alphabet of the font decides how it must be written.
  if (/^[A-Za-z]$/.test(character)) {
    const upright = !(styled?.italic ?? glyph.font.italic);
    let latex = character;
    if (alphabet && alphabet !== "mathrm") {
      latex = `\\${alphabet}{${character}}`;
    }
    return {
      ...base,
      latex,
      mathClass: "ord",
      letter: character,
      upright: upright && (!alphabet || alphabet === "mathrm"),
      closed: Boolean(alphabet && alphabet !== "mathrm"),
    };
  }

  // TeX prints "not equal" as a slash with no width, followed by the relation.
  if (character === "\u0338") {
    return { ...base, latex: "\\not", mathClass: "accent" };
  }

  const accent = mathAccents.get(character.codePointAt(0) ?? 0);
  if (accent && glyph.width < height * 0.55) {
    return { ...base, latex: `\\${accent}`, mathClass: "accent" };
  }

  const symbol = mathSymbolFor(character);
  if (!symbol) {
    context.warnings.push(
      `No LaTeX equivalent for "${character}" (U+${(character.codePointAt(0) ?? 0)
        .toString(16)
        .toUpperCase()
        .padStart(4, "0")}) in a formula.`,
    );
    // A combining mark cannot stand alone, and TeX has no way to print it.
    const readable = /^\p{M}+$/u.test(character) ? "" : escapeText(character);
    return {
      ...base,
      latex: readable ? `\\text{${readable}}` : "{}",
      mathClass: "ord",
      penalty: 1,
    };
  }
  const requires = symbol.requires;
  if (requires && requires !== "amsmath") {
    context.packages.add(requires);
  }

  const stretchy = isExtensionFont(glyph.font) || height > context.baseSize * 1.3;
  return {
    ...base,
    latex: symbol.latex,
    mathClass: symbol.mathClass,
    delimiter: symbol.latex,
    stretchy:
      stretchy &&
      (openDelimiters.has(symbol.latex) ||
        closeDelimiters.has(symbol.latex) ||
        symbol.latex === "\\mid" ||
        symbol.latex === "\\|"),
    // An extension font glyph is drawn much taller than its nominal size, so
    // report a height that reflects what the reader sees.
    top: isExtensionFont(glyph.font) ? glyph.y - height * 1.6 : base.top,
  };
}

interface Extraction {
  units: Unit[];
  consumed: Set<Glyph>;
}

/**
 * Collapses fractions and radicals into single units, innermost last: the widest
 * bar is taken first so nested fractions resolve in the right order.
 */
function extractComposites(
  glyphs: Glyph[],
  rules: RuleSegment[],
  context: MathContext,
  depth: number,
): Extraction {
  const consumed = new Set<Glyph>();
  const units: Unit[] = [];
  if (depth > 8) {
    return { units, consumed };
  }

  const grids = extractGrids(
    glyphs.filter((glyph) => !glyph.space && glyph.text),
    rules,
    context,
    depth,
  );
  units.push(...grids.units);
  const available = glyphs.filter(
    (glyph) => !glyph.space && glyph.text && !grids.consumed.has(glyph),
  );

  const radicalGlyphs = available.filter((glyph) => glyph.text === "√");
  const bars = rules
    .filter(isHorizontalRule)
    .sort((a, b) => b.x2 - b.x1 - (a.x2 - a.x1));

  // The overbar of a radical starts where its sign ends, and would otherwise look
  // like a fraction bar.
  const overbars = new Map<RuleSegment, Glyph>();
  for (const radical of radicalGlyphs) {
    const signEnd = radical.x + radical.width;
    const [bar] = bars
      .filter(
        (candidate) =>
          !overbars.has(candidate) &&
          candidate.x1 >= radical.x - radical.size * 0.2 &&
          candidate.x1 <= signEnd + radical.size * 0.6 &&
          candidate.y1 < radical.y - radical.size * 0.2,
      )
      .sort((a, b) => Math.abs(a.x1 - signEnd) - Math.abs(b.x1 - signEnd));
    if (bar) {
      overbars.set(bar, radical);
    }
  }

  // Widest first, so a fraction keeps the radical inside it and the reverse.
  for (const bar of bars) {
    const radical = overbars.get(bar);
    if (radical) {
      if (!consumed.has(radical)) {
        extractRadical(radical, bar);
      }
    } else {
      extractFraction(bar);
    }
  }

  function extractRadical(radical: Glyph, bar: RuleSegment): void {
    const innerRules = rules.filter((rule) => rule !== bar);
    const inside = available.filter(
      (glyph) =>
        !consumed.has(glyph) &&
        glyph !== radical &&
        glyph.x + glyph.width * 0.5 > bar.x1 - 0.5 &&
        glyph.x + glyph.width * 0.5 < bar.x2 + 0.5 &&
        glyph.y > bar.y1 &&
        glyph.y < radical.y + radical.size * 1.6,
    );
    // An index sits above and to the left of the sign, as in a cube root.
    const index = available.filter(
      (glyph) =>
        !consumed.has(glyph) &&
        glyph !== radical &&
        glyph.x + glyph.width <= radical.x + radical.width * 0.7 &&
        glyph.x + glyph.width > radical.x - radical.size * 0.1 &&
        glyph.size < radical.size * 0.86 &&
        glyph.y < radical.y - radical.size * 0.35,
    );
    if (!inside.length) {
      return;
    }
    consumed.add(radical);
    for (const glyph of [...inside, ...index]) {
      consumed.add(glyph);
    }
    const body = parseUnits(inside, innerRules, context, depth + 1);
    const degree = index.length
      ? parseUnits(index, innerRules, context, depth + 1)
      : null;
    units.push({
      latex: degree
        ? `\\sqrt[${degree.latex}]${brace(body.latex)}`
        : `\\sqrt${brace(body.latex)}`,
      mathClass: "ord",
      left: radical.x,
      right: bar.x2,
      top: bar.y1,
      bottom: Math.max(...inside.map((glyph) => glyph.y + glyph.size * 0.25)),
      baseline: radical.y,
      size: radical.size,
      closed: false,
      penalty: body.penalty,
    });
  }

  function extractFraction(bar: RuleSegment): void {
    const width = bar.x2 - bar.x1;
    const span = (glyph: Glyph) => {
      const centre = glyph.x + glyph.width * 0.5;
      return centre > bar.x1 - 1 && centre < bar.x2 + 1;
    };
    const sameRow = (part: Glyph[]): Glyph[] => {
      const { rowGap } = context;
      if (!rowGap) return part;
      const distance = (glyph: Glyph): number => Math.abs(glyph.y - bar.y1);
      const ordered = [...part].sort((a, b) => distance(a) - distance(b));
      const end = ordered.findIndex(
        (glyph, index) =>
          index > 0 && distance(glyph) - distance(ordered[index - 1]) > rowGap,
      );
      return end < 0 ? part : ordered.slice(0, end);
    };
    const above = sameRow(
      available.filter(
        (glyph) => !consumed.has(glyph) && span(glyph) && glyph.y < bar.y1,
      ),
    );
    const below = sameRow(
      available.filter(
        (glyph) => !consumed.has(glyph) && span(glyph) && glyph.y > bar.y1,
      ),
    );
    if (!above.length || !below.length) {
      return;
    }
    // A fraction bar is only as wide as its widest part; a rule that extends well
    // past its content is a table rule or an underline.
    const contentLeft = Math.min(...[...above, ...below].map((glyph) => glyph.x));
    const contentRight = Math.max(
      ...[...above, ...below].map((glyph) => glyph.x + glyph.width),
    );
    if (contentRight - contentLeft < width * 0.55) {
      return;
    }
    const nearest = Math.min(
      ...[...above, ...below].map((glyph) => Math.abs(glyph.y - bar.y1)),
    );
    const scale =
      median([...above, ...below].map((glyph) => glyph.size)) || context.baseSize;
    if (nearest > scale * 1.6) {
      return;
    }

    for (const glyph of [...above, ...below]) {
      consumed.add(glyph);
    }
    const innerRules = rules.filter(
      (rule) => rule !== bar && rule.x1 >= bar.x1 - 1 && rule.x2 <= bar.x2 + 1,
    );
    const numerator = parseUnits(above, innerRules, context, depth + 1);
    const denominator = parseUnits(below, innerRules, context, depth + 1);
    units.push({
      latex: `\\frac${brace(numerator.latex)}${brace(denominator.latex)}`,
      mathClass: "ord",
      left: bar.x1,
      right: bar.x2,
      top: Math.min(...above.map((glyph) => glyph.y - glyph.size * 0.75)),
      bottom: Math.max(...below.map((glyph) => glyph.y + glyph.size * 0.25)),
      // The bar sits on the maths axis, a quarter em above the text baseline.
      baseline: bar.y1 + scale * 0.25,
      size: scale,
      penalty: numerator.penalty + denominator.penalty,
    });
  }

  for (const glyph of available) {
    if (consumed.has(glyph)) {
      continue;
    }
    const unit = unitFromGlyph(glyph, context);
    if (unit) {
      units.push(unit);
      consumed.add(glyph);
    }
  }

  return { units: units.sort((a, b) => a.left - b.left), consumed };
}

const gridDelimiters = new Map<string, { close: string; environment: string }>([
  ["(", { close: ")", environment: "pmatrix" }],
  ["[", { close: "]", environment: "bmatrix" }],
  ["{", { close: "}", environment: "Bmatrix" }],
  ["\u2223", { close: "\u2223", environment: "vmatrix" }],
  ["\u2225", { close: "\u2225", environment: "Vmatrix" }],
]);

/**
 * Finds matrices and `cases`: content in two or more rows inside a large bracket.
 * One row, such as a fraction in brackets, is left to the ordinary reading.
 */
function extractGrids(
  glyphs: Glyph[],
  rules: RuleSegment[],
  context: MathContext,
  depth: number,
): Extraction {
  const units: Unit[] = [];
  const consumed = new Set<Glyph>();
  const sorted = [...glyphs].sort((a, b) => a.x - b.x);
  for (const open of sorted) {
    const kind = gridDelimiters.get(open.text);
    if (!kind || !open.tall || consumed.has(open)) continue;
    const matches = (glyph: Glyph): boolean =>
      glyph.tall !== undefined &&
      Math.abs(glyph.y - open.y) < open.size * 0.3 &&
      Math.abs(glyph.tall - open.tall!) < open.size * 0.3;
    let nested = 0;
    let close: Glyph | null = null;
    for (const glyph of sorted) {
      if (glyph.x <= open.x || !matches(glyph)) continue;
      if (glyph.text === kind.close) {
        if (nested === 0) {
          close = glyph;
          break;
        }
        nested -= 1;
      } else if (glyph.text === open.text) {
        nested += 1;
      }
    }
    if (!close && open.text !== "{") continue;

    const axis = open.y - open.size * 0.25;
    const inside = sorted.filter(
      (glyph) =>
        glyph !== open &&
        glyph !== close &&
        !consumed.has(glyph) &&
        glyph.x > open.x &&
        (!close || glyph.x < close.x) &&
        Math.abs(glyph.y - glyph.size * 0.25 - axis) < open.tall! / 2 + open.size * 0.4,
    );
    const grid = readGrid(inside, open.size, rules, context, depth);
    if (!grid) continue;
    for (const glyph of [open, close, ...inside]) {
      if (glyph) consumed.add(glyph);
    }
    context.packages.add("amsmath");
    const environment = grid.small ? "smallmatrix" : kind.environment;
    const body = grid.rows.map((cells) => cells.join(" & ")).join(" \\\\ ");
    let latex: string;
    if (!close) {
      latex =
        grid.columns <= 2
          ? `\\begin{cases}${body}\\end{cases}`
          : `\\left\\{\\begin{matrix}${body}\\end{matrix}\\right.`;
    } else if (grid.small) {
      const left = mathSymbolFor(open.text)?.latex ?? open.text;
      const right = mathSymbolFor(close.text)?.latex ?? close.text;
      latex = `\\left${left}\\begin{${environment}}${body}\\end{${environment}}\\right${right}`;
    } else {
      latex = `\\begin{${environment}}${body}\\end{${environment}}`;
    }
    const right =
      close ?? inside.reduce((a, b) => (a.x + a.width > b.x + b.width ? a : b));
    units.push({
      latex,
      mathClass: "ord",
      left: open.x,
      right: right.x + right.width,
      top: axis - open.tall / 2,
      bottom: axis + open.tall / 2,
      baseline: open.y,
      size: open.size,
      penalty: grid.penalty,
    });
  }
  return { units, consumed };
}

interface Grid {
  rows: string[][];
  columns: number;
  small: boolean;
  penalty: number;
}

function readGrid(
  glyphs: Glyph[],
  bracketSize: number,
  rules: RuleSegment[],
  context: MathContext,
  depth: number,
): Grid | null {
  if (!glyphs.length) return null;
  // Read into a copy: a region that is no grid is read again as something else.
  const trial: MathContext = {
    ...context,
    packages: new Set(context.packages),
    warnings: [],
    rowGap: Math.max(...glyphs.map((glyph) => glyph.size)) * 0.75,
  };
  const dots = joinDots(glyphs);
  const { units: composites } = extractComposites(dots.rest, rules, trial, depth + 1);
  const units = [...composites, ...dots.units].sort((a, b) => a.left - b.left);
  const size = Math.max(...units.map((unit) => unit.size));
  const rowUnits = units
    .filter((unit) => unit.size >= size * 0.82 && unit.mathClass !== "accent")
    .sort((a, b) => a.baseline - b.baseline);
  const rows: { baseline: number; units: Unit[] }[] = [];
  for (const unit of rowUnits) {
    const last = rows[rows.length - 1];
    if (last && unit.baseline - last.baseline < size * 0.8) last.units.push(unit);
    else rows.push({ baseline: unit.baseline, units: [unit] });
  }
  if (rows.length < 2) return null;
  for (const row of rows) {
    row.baseline = median(row.units.map((unit) => unit.baseline));
    row.units = [];
  }
  for (const unit of units) {
    const nearest = rows.reduce((best, row) =>
      Math.abs(row.baseline - unit.baseline) < Math.abs(best.baseline - unit.baseline)
        ? row
        : best,
    );
    nearest.units.push(unit);
  }

  // A column ends where no row has anything.
  const small = size < bracketSize * 0.86;
  const gap = size * (small ? 0.38 : 0.8);
  const starts: number[] = [];
  let end = Number.NEGATIVE_INFINITY;
  for (const unit of units) {
    if (unit.left - end > gap) starts.push(unit.left);
    end = Math.max(end, unit.right);
  }
  const columnOf = (unit: Unit): number =>
    starts.reduce((found, start, index) => (unit.left >= start ? index : found), 0);

  let penalty = 0;
  const cells = rows.map((row) =>
    starts.map((_, column) => {
      const cell = structure(
        row.units.filter((unit) => columnOf(unit) === column),
        trial,
        depth + 1,
      );
      penalty += cell.penalty;
      return cell.latex;
    }),
  );
  trial.packages.forEach((name) => context.packages.add(name));
  context.warnings.push(...trial.warnings);
  return { rows: cells, columns: starts.length, small, penalty };
}

/** Three dots in a line are one symbol, whichever way the line runs. */
function joinDots(glyphs: Glyph[]): { units: Unit[]; rest: Glyph[] } {
  const units: Unit[] = [];
  const used = new Set<Glyph>();
  const dots = glyphs.filter((glyph) => /^[.\u00b7\u22c5]$/.test(glyph.text));
  for (const first of dots) {
    if (used.has(first)) continue;
    const size = first.size;
    const patterns: [string, number, number][] =
      first.text === "."
        ? [
            ["\\vdots", 0, 0.4],
            ["\\ddots", 0.42, 0.3],
            ["\\ldots", 0.44, 0],
          ]
        : [["\\cdots", 0.44, 0]];
    for (const [latex, dx, dy] of patterns) {
      const next = (from: Glyph): Glyph | undefined =>
        dots.find(
          (glyph) =>
            glyph !== from &&
            !used.has(glyph) &&
            glyph.text === first.text &&
            Math.abs(glyph.x - from.x - dx * size) < size * 0.12 &&
            Math.abs(glyph.y - from.y - dy * size) < size * 0.12,
        );
      const second = next(first);
      const third = second && next(second);
      if (!second || !third) continue;
      for (const glyph of [first, second, third]) used.add(glyph);
      units.push({
        latex,
        mathClass: "ord",
        left: first.x,
        right: third.x + third.width,
        top: first.y - size * 0.2,
        bottom: third.y,
        baseline: third.y,
        size,
        penalty: 0,
      });
      break;
    }
  }
  return { units, rest: glyphs.filter((glyph) => !used.has(glyph)) };
}

interface ParsedUnits {
  latex: string;
  penalty: number;
}

function parseUnits(
  glyphs: Glyph[],
  rules: RuleSegment[],
  context: MathContext,
  depth: number,
): ParsedUnits {
  const { units } = extractComposites(glyphs, rules, context, depth);
  return structure(units, context, depth);
}

/**
 * Walks units against the dominant baseline, folding anything raised or lowered
 * into scripts. Returns LaTeX for the whole run.
 */
function structure(units: Unit[], context: MathContext, depth: number): ParsedUnits {
  if (!units.length) {
    return { latex: "", penalty: 0 };
  }
  if (depth > 10) {
    return { latex: units.map((unit) => unit.latex).join(""), penalty: 1 };
  }

  const sorted = attachLimits(
    attachAccents([...units].sort((a, b) => a.left - b.left)),
    context,
    depth,
  );
  const sizes = sorted.map((unit) => unit.size);
  const mainSize = Math.max(...sizes);
  const fullSize = sorted.filter((unit) => unit.size >= mainSize * 0.82);
  const baselineY = median(
    (fullSize.length ? fullSize : sorted).map((unit) => unit.baseline),
  );
  const referenceSize = median(
    (fullSize.length ? fullSize : sorted).map((u) => u.size),
  );

  type Relation = "base" | "sup" | "sub";
  const relationOf = (unit: Unit, previous: Unit | null): Relation => {
    const delta = unit.baseline - baselineY;
    const smaller = unit.size < referenceSize * 0.86;
    const raised = delta < -referenceSize * 0.17;
    const lowered = delta > referenceSize * 0.14;

    if (previous && bigOperators.has(previous.latex)) {
      // Limits are centred on the operator rather than offset to its right, and
      // their own baselines are the reliable signal: the glyph box of a stretched
      // operator says little about where TeX actually placed it.
      const previousCentre = (previous.left + previous.right) / 2;
      const unitCentre = (unit.left + unit.right) / 2;
      const aligned =
        Math.abs(unitCentre - previousCentre) <
        Math.max(previous.right - previous.left, referenceSize) * 0.85;
      if (aligned) {
        const offset = unit.baseline - previous.baseline;
        if (offset < -referenceSize * 0.22) {
          return "sup";
        }
        if (offset > referenceSize * 0.12) {
          return "sub";
        }
      }
    }

    if (!smaller) {
      // Same size text far off the baseline is still a script when it follows a
      // closed atom, which is how oversized exponents are typeset.
      if (raised && delta < -referenceSize * 0.45) {
        return "sup";
      }
      if (lowered && delta > referenceSize * 0.35) {
        return "sub";
      }
      return "base";
    }
    if (raised) {
      return "sup";
    }
    if (lowered) {
      return "sub";
    }
    return "base";
  };

  interface Pending {
    relation: Relation;
    units: Unit[];
  }

  const pieces: Unit[] = [];
  let index = 0;
  let penalty = 0;

  while (index < sorted.length) {
    const unit = sorted[index];
    const previous = pieces.length ? pieces[pieces.length - 1] : null;
    const relation = relationOf(unit, previous);

    if (relation === "base" || !previous) {
      pieces.push({ ...unit });
      index += 1;
      continue;
    }

    // Gather the whole script run: every following unit at the same relation.
    const group: Pending = { relation, units: [unit] };
    let lookahead = index + 1;
    while (lookahead < sorted.length) {
      const next = sorted[lookahead];
      if (relationOf(next, previous) !== relation) {
        break;
      }
      // A script run must stay close to its predecessors horizontally.
      const last = group.units[group.units.length - 1];
      if (next.left > last.right + referenceSize * 0.6) {
        break;
      }
      group.units.push(next);
      lookahead += 1;
    }
    index = lookahead;

    const inner = structure(group.units, context, depth + 1);
    penalty += inner.penalty;
    const isPrime = /^'+$/.test(inner.latex.trim());
    const target = pieces[pieces.length - 1];

    if (!inner.latex.trim()) {
      continue;
    }
    if (target[group.relation === "sup" ? "sup" : "sub"]) {
      // Two scripts of the same kind on one atom cannot be expressed; keep both
      // but brace them so the output still compiles.
      target.latex = brace(target.latex);
      target.sup = false;
      target.sub = false;
      penalty += 1;
    }
    if (group.relation === "sup") {
      target.latex += isPrime ? inner.latex.trim() : `^${brace(inner.latex)}`;
      target.sup = true;
    } else {
      target.latex += `_${brace(inner.latex)}`;
      target.sub = true;
    }
    target.closed = true;
    target.right = Math.max(target.right, ...group.units.map((item) => item.right));
    target.top = Math.min(target.top, ...group.units.map((item) => item.top));
    target.bottom = Math.max(target.bottom, ...group.units.map((item) => item.bottom));
  }

  const merged = mergeWords(pieces, context);
  const withDelimiters = pairDelimiters(merged, context);
  return {
    latex: joinUnits(withDelimiters, referenceSize),
    penalty: penalty + withDelimiters.reduce((total, unit) => total + unit.penalty, 0),
  };
}

/** Joins runs of upright letters into operator names or upright identifiers. */
function mergeWords(units: Unit[], context: MathContext): Unit[] {
  const result: Unit[] = [];
  let index = 0;
  while (index < units.length) {
    const unit = units[index];
    if (!unit.letter || !unit.upright || unit.closed) {
      result.push(unit);
      index += 1;
      continue;
    }
    const run = [unit];
    let cursor = index + 1;
    while (cursor < units.length) {
      const next = units[cursor];
      if (!next.letter || !next.upright || next.closed) {
        break;
      }
      const gap = next.left - run[run.length - 1].right;
      if (gap > next.size * 0.28) {
        break;
      }
      run.push(next);
      cursor += 1;
    }
    if (run.length < 2) {
      result.push(unit);
      index += 1;
      continue;
    }

    const word = run.map((item) => item.letter).join("");
    let latex: string;
    if (mathOperatorNames.has(word)) {
      latex = `\\${word}`;
    } else if (mathTextIdentifiers.has(word.toLowerCase())) {
      latex = `\\operatorname{${word}}`;
      context.packages.add("amsmath");
    } else {
      latex = `\\mathrm{${word}}`;
    }
    result.push({
      ...run[0],
      latex,
      letter: undefined,
      mathClass:
        mathOperatorNames.has(word) && bigOperators.has(`\\${word}`) ? "bigop" : "ord",
      right: run[run.length - 1].right,
      closed: false,
      penalty: 0,
    });
    index = cursor;
  }
  return result;
}

/**
 * Folds accents onto the atom they are drawn over. The PDF may hold the accent
 * before or after its letter, and over a capital it is raised like a script, so this
 * runs before anything is read as a script.
 */
function attachAccents(units: Unit[]): Unit[] {
  const accents = units.filter((unit) => unit.mathClass === "accent");
  if (!accents.length) {
    return units;
  }
  let result = units.filter((unit) => unit.mathClass !== "accent");
  for (const accent of accents) {
    const near = (unit: Unit): boolean =>
      Math.abs(unit.baseline - accent.baseline) < accent.size * 0.6;
    if (accent.latex === "\\not") {
      const relation = result.find(
        (unit) => near(unit) && unit.left >= accent.left - accent.size * 0.2,
      );
      if (relation) {
        relation.latex = `\\not${relation.latex.startsWith("\\") ? "" : " "}${relation.latex}`;
        relation.left = Math.min(relation.left, accent.left);
      }
      continue;
    }
    const overlap = (unit: Unit): number =>
      Math.min(unit.right, accent.right) - Math.max(unit.left, accent.left);
    const [base] = result
      .filter((unit) => near(unit) && overlap(unit) > 0)
      .sort((a, b) => overlap(b) - overlap(a));
    if (base) {
      base.latex = `${accent.latex}${brace(base.latex)}`;
      base.letter = undefined;
      base.closed = true;
      continue;
    }
    result = [
      ...result,
      {
        ...accent,
        latex: `${accent.latex}{}`,
        mathClass: "ord",
        penalty: accent.penalty + 0.5,
      },
    ];
  }
  return result.sort((a, b) => a.left - b.left);
}

/**
 * Attaches limits set above and below an operator. They are centred on it and often
 * wider, so the first letter of a limit can start left of the operator itself and
 * would otherwise be taken for a script of whatever comes before.
 */
function attachLimits(units: Unit[], context: MathContext, depth: number): Unit[] {
  const size = Math.max(...units.map((unit) => unit.size));
  const small = units.filter((unit) => unit.size < size * 0.86);
  if (!small.length) {
    return units;
  }
  // "lim" and "max" are separate letters, with their limit in between by position.
  let result = mergeWords(
    units.filter((unit) => !small.includes(unit)),
    context,
  );
  let scripts = small;
  const operators = result.filter((unit) => bigOperators.has(unit.latex));
  const centreOf = (unit: Unit): number => (unit.left + unit.right) / 2;
  // Limits of neighbouring operators nearly touch: each belongs to the closest one.
  const closest = (unit: Unit): Unit =>
    operators.reduce((best, item) =>
      Math.abs(centreOf(item) - centreOf(unit)) <
      Math.abs(centreOf(best) - centreOf(unit))
        ? item
        : best,
    );
  const owner = new Map(
    operators.length ? small.map((unit) => [unit, closest(unit)]) : [],
  );
  for (const operator of operators) {
    for (const side of ["sub", "sup"] as const) {
      const row = scripts.filter((unit) => {
        const offset = unit.baseline - operator.baseline;
        if (owner.get(unit) !== operator) return false;
        return side === "sub" ? offset > size * 0.4 : offset < -size * 0.5;
      });
      const runs: Unit[][] = [];
      for (const unit of row) {
        const run = runs[runs.length - 1];
        if (run && unit.left - Math.max(...run.map((u) => u.right)) < size * 0.4) {
          run.push(unit);
        } else {
          runs.push([unit]);
        }
      }
      const centre = centreOf(operator);
      const limit = runs.find((run) => {
        const left = Math.min(...run.map((unit) => unit.left));
        const right = Math.max(...run.map((unit) => unit.right));
        return Math.abs((left + right) / 2 - centre) < size * 0.3;
      });
      if (!limit) {
        continue;
      }
      scripts = scripts.filter((unit) => !limit.includes(unit));
      const inner = structure(limit, context, depth + 1);
      operator.latex += `${side === "sub" ? "_" : "^"}${brace(inner.latex)}`;
      operator.penalty += inner.penalty;
      operator[side] = true;
      operator.closed = true;
      operator.mathClass = "bigop";
    }
  }
  result = [...result, ...scripts];
  return result.sort((a, b) => a.left - b.left);
}

/** Turns oversized delimiter pairs into `\left` and `\right`. */
function pairDelimiters(units: Unit[], context: MathContext): Unit[] {
  const stack: number[] = [];
  const openIndex = new Map<number, number>();
  units.forEach((unit, index) => {
    if (unit.stretchy && openDelimiters.has(unit.delimiter ?? unit.latex)) {
      stack.push(index);
      return;
    }
    const closing = unit.delimiter ?? unit.latex;
    if (unit.stretchy && closeDelimiters.has(closing)) {
      for (let depth = stack.length - 1; depth >= 0; depth -= 1) {
        const candidate = stack[depth];
        const { delimiter, latex } = units[candidate];
        if (delimiterPairs.get(delimiter ?? latex) === closing) {
          openIndex.set(candidate, index);
          stack.length = depth;
          return;
        }
      }
    }
  });

  if (!openIndex.size) {
    return units;
  }
  context.packages.add("amsmath");
  const closers = new Set(openIndex.values());
  return units.map((unit, index) => {
    if (openIndex.has(index)) {
      return { ...unit, latex: `\\left${unit.latex}` };
    }
    if (closers.has(index)) {
      return { ...unit, latex: `\\right${unit.latex}` };
    }
    return unit;
  });
}

function joinUnits(units: Unit[], referenceSize: number): string {
  let result = "";
  for (let index = 0; index < units.length; index += 1) {
    const unit = units[index];
    if (index > 0) {
      const previous = units[index - 1];
      const gap = unit.left - previous.right;
      const spacedClass =
        previous.mathClass === "bin" ||
        previous.mathClass === "rel" ||
        unit.mathClass === "bin" ||
        unit.mathClass === "rel" ||
        previous.mathClass === "punct";
      if (gap > referenceSize * 1.1) {
        result += " \\quad ";
      } else if (!spacedClass && gap > referenceSize * 0.32) {
        result += "\\,";
      } else if (
        // Keep control words from running into the next token.
        /\\[A-Za-z]+$/.test(result) &&
        /^[A-Za-z]/.test(unit.latex)
      ) {
        result += " ";
      }
    }
    result += unit.latex;
  }
  return result.trim();
}

/**
 * Splits a region into the rows of a multi-line construction. Returns a single row
 * when the region is an ordinary one line formula.
 */
function splitRows(units: Unit[], referenceSize: number): Unit[][] {
  if (units.length < 2) {
    return [units];
  }
  const mainSize = Math.max(...units.map((unit) => unit.size));
  const fullSize = units.filter((unit) => unit.size >= mainSize * 0.82);
  if (fullSize.length < 2) {
    return [units];
  }

  const sorted = [...fullSize].sort((a, b) => a.baseline - b.baseline);
  const boundaries: number[] = [];
  for (let index = 1; index < sorted.length; index += 1) {
    const delta = sorted[index].baseline - sorted[index - 1].baseline;
    if (delta > referenceSize * 1.35) {
      boundaries.push((sorted[index].baseline + sorted[index - 1].baseline) / 2);
    }
  }
  if (!boundaries.length) {
    return [units];
  }

  const rows: Unit[][] = Array.from({ length: boundaries.length + 1 }, () => []);
  for (const unit of units) {
    let row = 0;
    while (row < boundaries.length && unit.baseline > boundaries[row]) {
      row += 1;
    }
    rows[row].push(unit);
  }
  return rows.filter((row) => row.length > 0);
}

/**
 * Reconstructs a formula from its glyphs. `display` selects between a single
 * expression and a possibly multi-line aligned block.
 */
export function reconstructMath(
  glyphs: Glyph[],
  context: MathContext,
  options: { display: boolean } = { display: false },
): MathResult {
  const meaningful = glyphs.filter((glyph) => !glyph.space && glyph.text);
  if (!meaningful.length) {
    return { latex: "", confidence: 1, multiline: false };
  }

  const box = {
    left: Math.min(...meaningful.map((glyph) => glyph.x)),
    right: Math.max(...meaningful.map((glyph) => glyph.x + glyph.width)),
    top: Math.min(...meaningful.map((glyph) => glyph.y - glyph.size * 2)),
    bottom: Math.max(...meaningful.map((glyph) => glyph.y + glyph.size)),
  };
  const rules = context.rules.filter(
    (rule) =>
      isHorizontalRule(rule) &&
      rule.x1 >= box.left - 2 &&
      rule.x2 <= box.right + 2 &&
      rule.y1 >= box.top &&
      rule.y1 <= box.bottom,
  );

  const { units } = extractComposites(meaningful, rules, context, 0);
  const referenceSize =
    median(
      units
        .filter((unit) => unit.size >= Math.max(...units.map((u) => u.size)) * 0.82)
        .map((unit) => unit.size),
    ) || context.baseSize;

  const rows = options.display ? splitRows(units, referenceSize) : [units];
  const rendered = rows.map((row) => structure(row, context, 0));
  const totalPenalty = rendered.reduce((sum, row) => sum + row.penalty, 0);
  const confidence = Math.max(
    0,
    Math.min(1, 1 - totalPenalty / Math.max(4, meaningful.length / 3)),
  );

  if (rows.length > 1) {
    context.packages.add("amsmath");
    // Align on the first relation symbol of each row, which is what authors do.
    const aligned = rendered.map((row) => alignOnRelation(row.latex));
    return {
      latex: aligned.join(" \\\\\n"),
      confidence,
      multiline: true,
    };
  }

  return { latex: rendered[0]?.latex ?? "", confidence, multiline: false };
}

const relationPattern =
  /^(?:\\(?:leq|geq|neq|equiv|approx|simeq|sim|subseteq|supseteq|subset|supset|in|to|rightarrow|Rightarrow|leftarrow|le|ge)(?![A-Za-z])|[=<>])/;

/** Puts the alignment mark at the first relation outside any group. */
function alignOnRelation(latex: string): string {
  let depth = 0;
  for (let index = 0; index < latex.length; index += 1) {
    const rest = latex.slice(index);
    if (depth === 0 && index > 0 && relationPattern.test(rest)) {
      return `${latex.slice(0, index).trimEnd()} &${rest}`;
    }
    const command = /^\\(?:[A-Za-z]+|[^A-Za-z])/.exec(rest)?.[0];
    if (command) {
      if (command === "\\left" || command === "\\begin") depth += 1;
      if (command === "\\right" || command === "\\end") depth -= 1;
      // A negated relation is one symbol: the mark goes in front of all of it.
      if (command === "\\not" && depth === 0 && index > 0) {
        return `${latex.slice(0, index).trimEnd()} &${rest}`;
      }
      index += command.length - 1;
    } else if (latex[index] === "{") {
      depth += 1;
    } else if (latex[index] === "}") {
      depth -= 1;
    }
  }
  return `& ${latex}`;
}

/**
 * Verifies a snippet is brace balanced and free of constructs that break builds:
 * two scripts of one kind on an atom, a script without a body, an alignment mark
 * inside a group, and stretched delimiters that do not pair up.
 */
export function isSafeMath(latex: string): boolean {
  // Every cell of a matrix is a formula of its own; the matrix then counts as a letter.
  const matrix =
    /\\begin\{([A-Za-z]*matrix|cases)\}((?:(?!\\begin\{)[\s\S])*?)\\end\{\1\}/;
  for (let found = matrix.exec(latex); found; found = matrix.exec(latex)) {
    if (!found[2].split(/\\\\|&/).every(isSafeMath)) return false;
    latex = `${latex.slice(0, found.index)}{M}${latex.slice(found.index + found[0].length)}`;
  }
  const tokens = latex.match(/\\(?:[A-Za-z]+|[^A-Za-z])|\s+|[^\\\s]/g) ?? [];
  if (/\\$/.test(latex.replace(/\\\\/g, "")) || latex.includes("$")) {
    return false;
  }
  interface Group {
    sup: boolean;
    sub: boolean;
    delimiters: number;
  }
  const open = (): Group => ({ sup: false, sub: false, delimiters: 0 });
  const stack: Group[] = [open()];
  let expectsBody = false;
  let previous = "";
  for (const token of tokens) {
    if (/^\s/.test(token)) {
      continue;
    }
    const group = stack[stack.length - 1];
    if (expectsBody && /^[\^_}&']$|^\\\\$/.test(token)) {
      return false;
    }
    const script = expectsBody;
    expectsBody = false;
    if (token === "{") {
      if (!script) {
        group.sup = false;
        group.sub = false;
      }
      stack.push(open());
    } else if (token === "}") {
      if (stack.length < 2 || group.delimiters !== 0) {
        return false;
      }
      stack.pop();
    } else if (token === "^" || token === "'") {
      if (group.sup && !(token === "'" && previous === "'")) {
        // A prime may be followed by one more superscript, but not the reverse.
        if (!(token === "^" && previous === "'")) return false;
      }
      group.sup = true;
      expectsBody = token === "^";
    } else if (token === "_") {
      if (group.sub) return false;
      group.sub = true;
      expectsBody = true;
    } else if (token === "&") {
      if (stack.length > 1 || group.delimiters !== 0) return false;
      group.sup = false;
      group.sub = false;
    } else {
      if (token === "\\left") group.delimiters += 1;
      if (token === "\\right") {
        group.delimiters -= 1;
        if (group.delimiters < 0) return false;
      }
      if (token === "\\\\" && (stack.length > 1 || group.delimiters !== 0)) {
        return false;
      }
      if (!script) {
        group.sup = false;
        group.sub = false;
      }
    }
    previous = token;
  }
  return stack.length === 1 && stack[0].delimiters === 0 && !expectsBody;
}
