// Comparing result values. Used by the app's windows too, so no Node imports.

export interface ParsedValue {
  number: number;
  /** What follows the number, such as "%" or "ms". */
  unit: string;
  decimals: number;
}

/** A single number with an optional unit; null for "94.2 ± 0.3", "1,234" or text. */
export function parseValue(value: string): ParsedValue | null {
  const match = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*(\D*)$/i.exec(
    value.trim(),
  );
  if (!match) return null;
  return {
    number: Number(match[1]),
    unit: match[2]!,
    decimals: /\.(\d+)/.exec(match[1]!)?.[1]?.length ?? 0,
  };
}

/** "94.2%" against "91%" is "+3.2"; undefined when they cannot be subtracted. */
export function valueDifference(value: string, baseline: string): string | undefined {
  const a = parseValue(value);
  const b = parseValue(baseline);
  if (!a || !b || a.unit !== b.unit) return undefined;
  const difference = a.number - b.number;
  if (!Number.isFinite(difference)) return undefined;
  const text = /e/i.test(value + baseline)
    ? String(Number(difference.toPrecision(6)))
    : difference.toFixed(Math.min(20, Math.max(a.decimals, b.decimals)));
  if (Number(text) === 0) return text.replace("-", "");
  return difference > 0 ? `+${text}` : text;
}

export type ValueComparison = "same" | "close" | "different";

/** Relative difference still reported as "close". */
const closeTolerance = 0.01;

export function compareValues(reported: string, reproduced: string): ValueComparison {
  if (reported.trim() === reproduced.trim()) return "same";
  const a = parseValue(reported);
  const b = parseValue(reproduced);
  if (!a || !b || a.unit !== b.unit) return "different";
  const difference = Math.abs(a.number - b.number);
  if (difference === 0) return "same";
  return difference <= Math.abs(a.number) * closeTolerance ? "close" : "different";
}
