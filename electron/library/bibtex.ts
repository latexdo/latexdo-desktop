/*
 * BibTeX and biblatex: what LaTeX documents cite from. Export writes UTF-8
 * (biber and modern BibTeX read it), escapes LaTeX's special characters and
 * protects words whose capitals must survive a style's lower-casing.
 * Import reads @string macros, # concatenation, braces and quotes, and the
 * common accent commands.
 */
import { cleanArxiv, cleanDoi, cleanIsbn } from "./identifiers.js";
import { normalizeDate, normalizePages, parseName } from "./text.js";
import type { Creator, Item, ItemDraft, ItemType } from "./types.js";

// --- Export -----------------------------------------------------------------

const specials: Record<string, string> = {
  "\\": "\\textbackslash{}",
  // Not \{ and \}: BibTeX counts those braces too, so a lone one (in a shortened
  // abstract, say) would swallow the entries after it.
  "{": "\\textbraceleft{}",
  "}": "\\textbraceright{}",
  "&": "\\&",
  "%": "\\%",
  $: "\\$",
  "#": "\\#",
  _: "\\_",
  "~": "\\textasciitilde{}",
  "^": "\\textasciicircum{}",
};

export function escapeLatex(value: string): string {
  return value.replace(/[\\{}&%$#_~^]/g, (character) => specials[character]);
}

/** Keep "DNA", "LaTeX", "iPhone", "COVID-19" as written: wrap them in braces. */
export function protectCase(title: string): string {
  return escapeLatex(title)
    .split(/(\s+)/)
    .map((word) =>
      /[A-Z]/.test(word.slice(1).replace(/\\[a-z]+\{\}/g, "")) && !/^\\/.test(word)
        ? `{${word}}`
        : word,
    )
    .join("");
}

function names(creators: Creator[]): string {
  return creators
    .map((creator) =>
      creator.literal
        ? `{${escapeLatex(creator.literal)}}`
        : creator.given
          ? `${escapeLatex(creator.family)}, ${escapeLatex(creator.given)}`
          : escapeLatex(creator.family),
    )
    .join(" and ");
}

const bibtexTypes: Record<ItemType, string> = {
  "article-journal": "article",
  "paper-conference": "inproceedings",
  preprint: "misc",
  book: "book",
  chapter: "incollection",
  thesis: "phdthesis",
  report: "techreport",
  dataset: "misc",
  webpage: "misc",
  manuscript: "unpublished",
  other: "misc",
};

const biblatexTypes: Record<ItemType, string> = {
  "article-journal": "article",
  "paper-conference": "inproceedings",
  preprint: "online",
  book: "book",
  chapter: "incollection",
  thesis: "thesis",
  report: "report",
  dataset: "dataset",
  webpage: "online",
  manuscript: "unpublished",
  other: "misc",
};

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

export function itemToBibtex(
  item: Item,
  dialect: "bibtex" | "biblatex" = "bibtex",
): string {
  const biblatex = dialect === "biblatex";
  // [name, value, bare]: bare values (month macros) are written without braces.
  const fields: Array<[string, string, boolean?]> = [];
  const add = (name: string, value: string | undefined) => {
    if (value) fields.push([name, escapeLatex(value)]);
  };
  // Verbatim fields: biber and url.sty read them as is.
  const verbatim = (name: string, value: string | undefined) => {
    if (value) fields.push([name, value.replace(/[{}]/g, "")]);
  };
  const role = (wanted: Creator["role"]) =>
    item.creators.filter((creator) => creator.role === wanted);

  if (role("author").length) fields.push(["author", names(role("author"))]);
  if (role("editor").length) fields.push(["editor", names(role("editor"))]);
  if (biblatex && role("translator").length)
    fields.push(["translator", names(role("translator"))]);
  if (item.title) fields.push(["title", protectCase(item.title)]);

  const container = item.containerTitle;
  if (container) {
    if (item.type === "article-journal")
      add(biblatex ? "journaltitle" : "journal", container);
    else if (item.type === "paper-conference" || item.type === "chapter")
      add("booktitle", container);
    else add(biblatex ? "maintitle" : "series", container);
  }

  if (biblatex) {
    add("date", item.date);
  } else {
    const [year, month] = item.date.split("-");
    add("year", year);
    const macro = months[Number(month) - 1];
    if (macro) fields.push(["month", macro, true]);
  }
  add("volume", item.volume);
  add("number", item.issue);
  add("pages", item.pages.replace(/–/g, "--"));
  add("edition", item.edition);

  if (item.type === "thesis") add(biblatex ? "institution" : "school", item.publisher);
  else if (item.type === "report") add("institution", item.publisher);
  else add("publisher", item.publisher);
  add(biblatex ? "location" : "address", item.place);

  verbatim("doi", item.doi);
  add("isbn", item.isbn);
  add("issn", item.issn);
  if (item.arxiv) {
    verbatim("eprint", item.arxiv);
    add(biblatex ? "eprinttype" : "archiveprefix", "arXiv");
  }
  if (item.pmid)
    add(biblatex ? "pmid" : "note", biblatex ? item.pmid : `PMID: ${item.pmid}`);
  const url = item.url || (item.arxiv ? `https://arxiv.org/abs/${item.arxiv}` : "");
  if (url) {
    if (!biblatex && (item.type === "webpage" || item.type === "dataset")) {
      fields.push(["howpublished", `\\url{${url.replace(/[{}]/g, "")}}`]);
    }
    verbatim("url", url);
  }
  if (biblatex && item.type === "thesis") add("type", "phdthesis");
  add("abstract", item.abstract);
  add("keywords", item.tags.join(", "));
  add(biblatex ? "langid" : "language", item.language);

  const key = item.citationKey || item.id;
  const body = fields
    .filter(([, value]) => value)
    .map(([name, value, bare]) => `  ${name} = ${bare ? value : `{${value}}`}`)
    .join(",\n");
  const type = (biblatex ? biblatexTypes : bibtexTypes)[item.type];
  return `@${type}{${key},\n${body}\n}\n`;
}

// --- Import -----------------------------------------------------------------

const accents: Record<string, string> = {
  "'": "́",
  "`": "̀",
  "^": "̂",
  '"': "̈",
  "~": "̃",
  "=": "̄",
  ".": "̇",
  u: "̆",
  v: "̌",
  H: "̋",
  c: "̧",
  k: "̨",
  r: "̊",
};

const symbols: Record<string, string> = {
  ss: "ß",
  o: "ø",
  O: "Ø",
  ae: "æ",
  AE: "Æ",
  oe: "œ",
  OE: "Œ",
  aa: "å",
  AA: "Å",
  l: "ł",
  L: "Ł",
  i: "ı",
  textendash: "–",
  textemdash: "—",
  textbackslash: "\\",
  textasciicircum: "^",
  // Placeholders until grouping braces and "~" (a space) are gone.
  textasciitilde: "\ue002",
  textbraceleft: "\ue000",
  textbraceright: "\ue001",
};

/** LaTeX markup in a field → plain Unicode text. */
export function latexToText(value: string): string {
  let text = value
    // \'e, \'{e}, {\'e}: the braces belong to the accent only when it opened them.
    .replace(
      /\\(['`^"~=.])\s*(?:\{\\?([A-Za-z])\}|\\?([A-Za-z]))/g,
      (_m, accent: string, braced?: string, bare?: string) =>
        ((braced ?? bare)! + accents[accent]).normalize("NFC"),
    )
    .replace(
      /\\([uvHckr])\s*\{\\?([A-Za-z])\}|\\([uvHckr])\s+\\?([A-Za-z])/g,
      (_m, a1, l1, a2, l2) => ((l1 ?? l2) + accents[a1 ?? a2]).normalize("NFC"),
    )
    .replace(
      /\\(ss|ae|AE|oe|OE|aa|AA|o|O|l|L|i|textendash|textemdash|textasciitilde|textbackslash|textasciicircum|textbraceleft|textbraceright)\b(?:\{\}|\s)?/g,
      (_m, name: string) => symbols[name],
    )
    .replace(/\\\{/g, symbols.textbraceleft)
    .replace(/\\\}/g, symbols.textbraceright)
    .replace(/\\([&%$#_])/g, "$1")
    .replace(/\\(?:url|href)\{([^}]*)\}/g, "$1")
    .replace(
      /\\(?:emph|textit|textbf|textsc|textrm|textsf|texttt|mkbibquote|enquote|mathrm|text)\{/g,
      "{",
    )
    .replace(/---/g, "—")
    .replace(/--/g, "–")
    .replace(/~/g, " ");
  // Grouping braces carry no text.
  for (let previous = ""; previous !== text; ) {
    previous = text;
    text = text.replace(/\{([^{}]*)\}/g, "$1");
  }
  return text
    .replaceAll(symbols.textbraceleft, "{")
    .replaceAll(symbols.textbraceright, "}")
    .replaceAll(symbols.textasciitilde, "~")
    .replace(/\s+/g, " ")
    .trim();
}

export interface BibEntry {
  type: string;
  key: string;
  fields: Record<string, string>;
}

const defaultMacros: Record<string, string> = Object.fromEntries(
  months.map((month, index) => [month, String(index + 1)]),
);

/** Reads every entry of a .bib file. Broken entries are skipped, not fatal. */
export function parseBibtex(input: string): BibEntry[] {
  const entries: BibEntry[] = [];
  const macros: Record<string, string> = { ...defaultMacros };
  let position = 0;

  const skipSpace = () => {
    while (position < input.length && /\s/.test(input[position])) position += 1;
  };
  const readUntilBalanced = (open: string, close: string): string => {
    // position is just after the opening character.
    let depth = 1;
    const start = position;
    while (position < input.length) {
      const character = input[position];
      if (character === "\\") {
        position += 2;
        continue;
      }
      if (character === open) depth += 1;
      else if (character === close) {
        depth -= 1;
        if (depth === 0) {
          position += 1;
          return input.slice(start, position - 1);
        }
      }
      position += 1;
    }
    throw new Error("Unbalanced braces.");
  };
  const readValue = (): string => {
    const parts: string[] = [];
    for (;;) {
      skipSpace();
      const character = input[position];
      if (character === "{") {
        position += 1;
        parts.push(readUntilBalanced("{", "}"));
      } else if (character === '"') {
        position += 1;
        const start = position;
        let depth = 0;
        while (position < input.length && !(input[position] === '"' && depth === 0)) {
          if (input[position] === "{") depth += 1;
          if (input[position] === "}") depth -= 1;
          if (input[position] === "\\") position += 1;
          position += 1;
        }
        parts.push(input.slice(start, position));
        position += 1;
      } else {
        const match = /^[^\s,#}")]+/.exec(input.slice(position, position + 200));
        if (!match) break;
        position += match[0].length;
        const word = match[0];
        parts.push(/^\d+$/.test(word) ? word : (macros[word.toLowerCase()] ?? word));
      }
      skipSpace();
      if (input[position] === "#") {
        position += 1;
        continue;
      }
      break;
    }
    return parts.join("");
  };

  while (position < input.length) {
    const at = input.indexOf("@", position);
    if (at < 0) break;
    position = at + 1;
    const typeMatch = /^([A-Za-z]+)\s*([{(])/.exec(
      input.slice(position, position + 40),
    );
    if (!typeMatch) continue;
    const type = typeMatch[1].toLowerCase();
    position += typeMatch[0].length;
    const close = typeMatch[2] === "{" ? "}" : ")";
    try {
      if (type === "comment" || type === "preamble") {
        readUntilBalanced(typeMatch[2], close);
        continue;
      }
      if (type === "string") {
        skipSpace();
        const name = /^[^\s=]+/.exec(input.slice(position))?.[0] ?? "";
        position += name.length;
        skipSpace();
        if (input[position] === "=") position += 1;
        macros[name.toLowerCase()] = readValue();
        skipSpace();
        if (input[position] === close) position += 1;
        continue;
      }
      skipSpace();
      const key = /^[^\s,]*/.exec(input.slice(position))?.[0] ?? "";
      position += key.length;
      const fields: Record<string, string> = {};
      for (;;) {
        skipSpace();
        if (input[position] === ",") position += 1;
        skipSpace();
        if (input[position] === close || position >= input.length) {
          position += 1;
          break;
        }
        const name = /^[A-Za-z][\w:.+-]*/.exec(input.slice(position))?.[0];
        if (!name) throw new Error("Expected a field name.");
        position += name.length;
        skipSpace();
        if (input[position] !== "=") throw new Error("Expected =.");
        position += 1;
        fields[name.toLowerCase()] = readValue();
      }
      entries.push({ type, key: key.trim(), fields });
    } catch {
      // A broken entry: read on from just after its "@", so the next
      // entry is found even when the broken one swallowed it.
      position = at + 1;
    }
  }
  return entries;
}

const importTypes: Record<string, ItemType> = {
  article: "article-journal",
  inproceedings: "paper-conference",
  conference: "paper-conference",
  proceedings: "book",
  book: "book",
  mvbook: "book",
  booklet: "book",
  inbook: "chapter",
  incollection: "chapter",
  phdthesis: "thesis",
  mastersthesis: "thesis",
  thesis: "thesis",
  techreport: "report",
  report: "report",
  online: "webpage",
  electronic: "webpage",
  www: "webpage",
  dataset: "dataset",
  unpublished: "manuscript",
  misc: "other",
};

function bibNames(value: string | undefined, role: Creator["role"]): Creator[] {
  if (!value) return [];
  // Split on " and " outside braces.
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  const words = value.split(/(\s+and\s+|[{}])/i);
  for (const word of words) {
    if (word === "{") depth += 1;
    if (word === "}") depth -= 1;
    if (depth === 0 && /^\s+and\s+$/i.test(word)) {
      parts.push(current);
      current = "";
    } else current += word;
  }
  parts.push(current);
  return parts
    .map((part) => part.trim())
    .filter((part) => part && part.toLowerCase() !== "others")
    .map((part) =>
      /^\{[^{}]*\}$/.test(part)
        ? { role, family: "", given: "", literal: latexToText(part) }
        : parseName(latexToText(part), role),
    );
}

export function draftFromBibEntry(entry: BibEntry): ItemDraft {
  const field = (...names: string[]) => {
    for (const name of names) {
      const value = entry.fields[name];
      if (value) return latexToText(value);
    }
    return "";
  };
  let type = importTypes[entry.type] ?? "other";
  const eprintType = field("eprinttype", "archiveprefix").toLowerCase();
  const arxiv = eprintType === "arxiv" ? cleanArxiv(`arXiv:${field("eprint")}`) : "";
  if (arxiv && (type === "other" || type === "webpage")) type = "preprint";

  const year = field("year");
  const month = field("month");
  const date =
    normalizeDate(field("date")) ||
    normalizeDate(
      month && year
        ? `${year}-${/^\d+$/.test(month) ? month : String(months.indexOf(month.slice(0, 3).toLowerCase()) + 1)}`
        : year,
    );

  return {
    type,
    title: field("title"),
    creators: [
      ...bibNames(entry.fields.author, "author"),
      ...bibNames(entry.fields.editor, "editor"),
      ...bibNames(entry.fields.translator, "translator"),
    ],
    date,
    containerTitle: field(
      "journaltitle",
      "journal",
      "booktitle",
      "maintitle",
      "series",
    ),
    volume: field("volume"),
    issue: field("number", "issue"),
    pages: normalizePages(field("pages")),
    publisher: field("publisher", "school", "institution", "organization"),
    place: field("location", "address"),
    edition: field("edition"),
    doi: cleanDoi(field("doi")),
    isbn: cleanIsbn(field("isbn")),
    issn: field("issn"),
    arxiv,
    pmid: field("pmid"),
    url: field("url"),
    abstract: field("abstract"),
    language: field("langid", "language"),
    note: field("note", "annote"),
    tags: field("keywords")
      .split(/[,;]/)
      .map((tag) => tag.trim())
      .filter(Boolean),
    citationKey: entry.key.replace(/[^\w:.\-+/]/g, ""),
    source: "BibTeX",
  };
}
