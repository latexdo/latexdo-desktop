// Small text helpers shared by the fetchers and the import/export formats.
import type { Creator, CreatorRole } from "./types.js";

const namedEntities: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  eacute: "é",
  egrave: "è",
  aacute: "á",
  agrave: "à",
  ouml: "ö",
  uuml: "ü",
  auml: "ä",
  ccedil: "ç",
  szlig: "ß",
};

export function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, entity: string) => {
    if (entity[0] === "#") {
      const code =
        entity[1].toLowerCase() === "x"
          ? Number.parseInt(entity.slice(2), 16)
          : Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000
        ? String.fromCodePoint(code)
        : whole;
    }
    return namedEntities[entity.toLowerCase()] ?? whole;
  });
}

/** Markup (JATS, HTML) to plain text, whitespace collapsed. */
export function plainText(value: unknown): string {
  if (typeof value !== "string") return "";
  return decodeEntities(
    value
      .replace(/<(jats:)?title>[^<]*<\/(jats:)?title>/gi, " ")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/\s+/g, " ")
    .trim();
}

export function oneLine(value: unknown, max = 2000): string {
  return plainText(value).slice(0, max);
}

/** "Doe, Jane" / "Jane Doe" / "J. Doe" → a creator. */
export function parseName(raw: string, role: CreatorRole = "author"): Creator {
  const name = raw.replace(/\s+/g, " ").trim();
  if (name.includes(",")) {
    const [family, ...given] = name.split(",");
    return { role, family: family.trim(), given: given.join(",").trim() };
  }
  const parts = name.split(" ");
  if (parts.length === 1) return { role, family: name, given: "" };
  // Family-name particles stay with the family name: "Ludwig van Beethoven".
  let start = parts.length - 1;
  while (
    start > 1 &&
    /^(van|von|der|den|de|del|della|di|da|du|la|le|dos|das|ter|ten|bin|al)$/i.test(
      parts[start - 1],
    )
  ) {
    start -= 1;
  }
  return {
    role,
    family: parts.slice(start).join(" "),
    given: parts.slice(0, start).join(" "),
  };
}

export function creatorName(creator: Creator): string {
  if (creator.literal) return creator.literal;
  return [creator.given, creator.family].filter(Boolean).join(" ");
}

/** "2024-03-07", "2024 Mar 7", "March 2024", [2024, 3] → "2024-03-07" / "2024-03" / "2024". */
export function normalizeDate(value: unknown): string {
  if (Array.isArray(value)) {
    const [year, month, day] = value.map((part) => Number(part));
    if (!Number.isInteger(year) || year < 1 || year > 9999) return "";
    return [
      String(year).padStart(4, "0"),
      month >= 1 && month <= 12 ? String(month).padStart(2, "0") : null,
      month >= 1 && day >= 1 && day <= 31 ? String(day).padStart(2, "0") : null,
    ]
      .filter(Boolean)
      .join("-");
  }
  if (typeof value !== "string") return "";
  const text = value.trim();
  // "2024", "2024-03", "2024/03/07", "2024-03-07T10:00Z"; not "2024 Mar 7".
  const iso = /^(\d{4})(?:[-/](\d{1,2})(?:[-/](\d{1,2}))?)?(?=$|T|\s+\d{1,2}:)/.exec(
    text,
  );
  if (iso) return normalizeDate([iso[1], iso[2], iso[3]]);
  const year = /\b(1[5-9]\d{2}|2\d{3})\b/.exec(text)?.[1];
  if (!year) return "";
  const months = [
    "jan",
    "feb",
    "mar",
    "apr",
    "may",
    "jun",
    "jul",
    "aug",
    "sep",
    "oct",
    "nov",
    "dec",
  ];
  const monthIndex = months.findIndex((month) =>
    new RegExp(`\\b${month}`, "i").test(text),
  );
  if (monthIndex < 0) return year;
  const day = new RegExp(
    `\\b${months[monthIndex]}[a-z]*\\.?\\s+(\\d{1,2})\\b|\\b(\\d{1,2})\\s+${months[monthIndex]}`,
    "i",
  ).exec(text);
  return normalizeDate([year, monthIndex + 1, day?.[1] ?? day?.[2]]);
}

export function yearOf(date: string): string {
  return /^\d{4}/.exec(date)?.[0] ?? "";
}

/** Letters without accents, for citation keys and duplicate checks. */
export function asciiFold(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ß/g, "ss")
    .replace(/[æÆ]/g, "ae")
    .replace(/[øØ]/g, "o")
    .replace(/[łŁ]/g, "l");
}

export function normalizedTitle(title: string): string {
  return asciiFold(title)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** "123-9" or "123–129" → "123–129"; first and last page joined with an en dash. */
export function normalizePages(value: unknown): string {
  if (typeof value !== "string" && typeof value !== "number") return "";
  return String(value)
    .trim()
    .replace(/\s*(?:--?|–|—)\s*/g, "–")
    .slice(0, 60);
}
