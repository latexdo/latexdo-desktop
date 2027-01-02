/*
 * The dates a paper gives itself: \date{…} and "last updated …". A date is written
 * back the way the author wrote it. Every other date, such as the day of an
 * experiment or when a page was visited, is a fact and stays.
 */

export interface PaperDate {
  start: number;
  end: number;
  before: string;
  after: string;
}

const languages = ["en", "fr", "es", "de", "it", "pt"];

interface MonthName {
  language: string;
  style: "long" | "short";
}

const months = new Map<string, MonthName>();
const monthName = ({ language, style }: MonthName, date: Date) =>
  new Intl.DateTimeFormat(language, { month: style }).format(date);
for (const style of ["long", "short"] as const) {
  for (const language of languages) {
    for (let month = 0; month < 12; month += 1) {
      const name = monthName({ language, style }, new Date(2024, month, 15));
      // "May" is long and short, and "mars" is not only French: the first wins.
      if (!months.has(name.toLowerCase()))
        months.set(name.toLowerCase(), { language, style });
    }
  }
}
const month = [...months.keys()]
  .sort((a, b) => b.length - a.length)
  .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
  .join("|");
const of = "(?:\\s+de|\\s+del)?";
const year = "((?:19|20)\\d\\d)";
const edge = "(?![\\p{L}\\p{N}])";
const start = "(?<![\\p{L}\\p{N}])";
const patterns = {
  iso: new RegExp(`${start}(\\d{4})-(\\d\\d)-(\\d\\d)${edge}`, "u"),
  monthFirst: new RegExp(
    `${start}(${month})(\\s+)(\\d{1,2})(st|nd|rd|th)?(,?\\s+)${year}${edge}`,
    "iu",
  ),
  dayFirst: new RegExp(
    `${start}(\\d{1,2})(st|nd|rd|th|er|\\.)?(${of}\\s+)(${month})(${of}\\s+)${year}${edge}`,
    "iu",
  ),
  monthOnly: new RegExp(`${start}(${month})(${of}\\s+)${year}${edge}`, "iu"),
  yearOnly: new RegExp(`^\\s*${year}\\s*$`),
};

const english = (day: number) =>
  day % 100 >= 11 && day % 100 <= 13
    ? "th"
    : (["th", "st", "nd", "rd"][day % 10] ?? "th");

/** The text with its first date moved to `now`; null without one it knows. */
export function withDate(text: string, now: Date): string | null {
  const day = now.getDate();
  const two = (number: number) => String(number).padStart(2, "0");
  const newMonth = (old: string) => {
    const name = monthName(months.get(old.toLowerCase())!, now);
    if (old === old.toUpperCase()) return name.toUpperCase();
    return old[0] === old[0]!.toUpperCase()
      ? name[0]!.toUpperCase() + name.slice(1)
      : name;
  };
  const newDay = (old: string) => (/^0/.test(old) ? two(day) : String(day));
  const suffix = (old: string | undefined) => {
    if (old === ".") return ".";
    if (old?.toLowerCase() === "er") return day === 1 ? "er" : "";
    return old ? english(day) : "";
  };
  if (patterns.iso.test(text))
    return text.replace(
      patterns.iso,
      `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(day)}`,
    );
  if (patterns.monthFirst.test(text))
    return text.replace(
      patterns.monthFirst,
      (_, name: string, gap: string, old: string, end: string, comma: string) =>
        `${newMonth(name)}${gap}${newDay(old)}${suffix(end)}${comma}${now.getFullYear()}`,
    );
  if (patterns.dayFirst.test(text))
    return text.replace(
      patterns.dayFirst,
      (_, old: string, end: string, gap: string, name: string, second: string) =>
        `${newDay(old)}${suffix(end)}${gap}${newMonth(name)}${second}${now.getFullYear()}`,
    );
  if (patterns.monthOnly.test(text))
    return text.replace(
      patterns.monthOnly,
      (_, name: string, gap: string) => `${newMonth(name)}${gap}${now.getFullYear()}`,
    );
  if (patterns.yearOnly.test(text))
    return text.replace(/\d{4}/, String(now.getFullYear()));
  return null;
}

const updated =
  /\b(?:last\s+(?:updated|modified|revised)|updated\s+on|version\s+of|derni[eè]re\s+mise\s+[aà]\s+jour)(?:\s+on|\s+le)?\s*:?\s*([^\n{}\\]{4,40})/gi;

export function findPaperDates(source: string, now: Date): PaperDate[] {
  // Comments are not printed. The same length, so places stay right.
  const text = source.replace(/(?<!\\)%.*/g, (comment) => " ".repeat(comment.length));
  const dates: PaperDate[] = [];
  const add = (at: number, before: string) => {
    const after = withDate(before, now);
    if (
      after === null ||
      dates.some((date) => at < date.end && at + before.length > date.start)
    )
      return;
    dates.push({ start: at, end: at + before.length, before, after });
  };
  for (const match of text.matchAll(/\\date\s*(?:\[[^\]]*\]\s*)?\{([^{}]*)\}/g))
    add(match.index + match[0].lastIndexOf("{") + 1, match[1]!);
  for (const match of text.matchAll(updated))
    add(match.index + match[0].length - match[1]!.length, match[1]!);
  return dates.sort((a, b) => a.start - b.start);
}

/** Puts them in the paper, from the last to the first so places stay right. */
export function applyPaperDates(source: string, dates: PaperDate[]): string {
  return dates.reduceRight(
    (text, { start: from, end, after }) =>
      text.slice(0, from) + after + text.slice(end),
    source,
  );
}
