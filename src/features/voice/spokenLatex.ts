import { spokenMath } from "./spokenMath";

/** What was said, as something to do with the paper. */
export type Spoken =
  | { do: "write"; text: string }
  | { do: "go"; to: string }
  | { do: "undo" | "stop" | "pdf" | "nothing" };

const commands: [RegExp, "undo" | "stop" | "pdf"][] = [
  [/^(undo|delete|scratch) that$/, "undo"],
  [/^stop listening$/, "stop"],
  [/^make (the |a )?pdf$/, "pdf"],
];

const special: Record<string, string> = {
  "\\": "\\textbackslash{}",
  "~": "\\textasciitilde{}",
  "^": "\\textasciicircum{}",
};

/** Said "50%": without the backslash, TeX would skip the rest of the line. */
const plain = (text: string) =>
  text.replace(/[\\~^%&#$_{}]/g, (sign) => special[sign] ?? `\\${sign}`);

/** "We take math x squared end math as…", with the formula as one. */
const withMath = (text: string) =>
  text
    .split(/(?<=^|\s)maths?[,:.]? (.+?)[,.]? end maths?(?=[\s.,;:!?]|$)/i)
    .map((part, index) => (index % 2 ? `$${spokenMath(part)}$` : plain(part)))
    .join("");

/**
 * Commands count only when nothing else is said with them, and "new
 * paragraph" only where a sentence begins: a paper may be about them.
 */
export function spokenLatex(heard: string): Spoken {
  // Silence comes back as [BLANK_AUDIO], (music) and the like.
  const text = heard
    .replace(/\[[^\]]*\]|^\s*\([^)]*\)\s*$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!/[\p{L}\p{N}]/u.test(text)) return { do: "nothing" };

  const bare = text.toLowerCase().replace(/[.,!?]+$/, "");
  const command = commands.find(([said]) => said.test(bare));
  if (command) return { do: command[1] };

  // "the end", or the name of a section.
  const going = /^go to (?:the )?(end|section .+)$/.exec(bare);
  if (going) return { do: "go", to: going[1]!.replace(/^section /, "") };

  const heading = /^new (sub)?section[,:.]? (.+?)[.,!]*$/i.exec(text);
  if (heading) {
    const name = heading[2]!;
    return {
      do: "write",
      text: `\n\n\\${heading[1] ? "sub" : ""}section{${plain(name[0]!.toUpperCase() + name.slice(1))}}\n\n`,
    };
  }
  const equation = /^new equation[,:.]? (.+)$/i.exec(text);
  if (equation)
    return {
      do: "write",
      text: `\n\\begin{equation}\n  ${spokenMath(equation[1]!)}\n\\end{equation}\n`,
    };
  // A whole sentence of it, but not one about it.
  const math = /^maths?[,:.]? (?!is |are |was |has |and |for |in |of )(.+)$/i.exec(
    text,
  );
  if (math && !/\bend maths?\b/i.test(text))
    return { do: "write", text: `$${spokenMath(math[1]!)}$` };
  return {
    do: "write",
    text: text
      .split(/(?<=^|[.!?] )new paragraph[.,:!]?(?: |$)/i)
      .map((part) => withMath(part.trim()))
      .join("\n\n"),
  };
}

const words = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** Where the text of the paper begins and ends; all of it, in a part of one. */
function body(text: string): [number, number] {
  const begin = /\\begin\{document\}/.exec(text);
  const from = begin ? begin.index + begin[0].length : 0;
  const end = text.indexOf("\\end{document}", from);
  return [from, end < 0 ? text.length : end];
}

/** The place that was asked for, or null when there is no such section. */
export function placeOf(text: string, to: string): number | null {
  const [from, end] = body(text);
  if (to === "end") return from + text.slice(from, end).trimEnd().length;
  for (const match of text.matchAll(/\\(?:sub)*section\*?\{([^}]*)\}/g))
    if (words(match[1]!) === words(to)) return match.index + match[0].length;
  return null;
}

/**
 * Outside its text, words would break the paper: a new one has the cursor
 * before its first line. They go to the end of the text instead.
 */
export function safePlace(text: string, start: number, end: number): [number, number] {
  const [from, to] = body(text);
  if (start >= from && end <= to) return [start, end];
  const last = placeOf(text, "end")!;
  return [last, last];
}

/** The same text, with the space it needs from what is around it. */
export function fitted(text: string, before: string, after: string): string {
  // Not on the line of a \section or \maketitle.
  if (/(^|\n)[ \t]*\\[a-zA-Z]+\*?(\{[^}\n]*\})?$/.test(before) && !/^\n/.test(text))
    text = `\n\n${text}`;
  const start = /^\n+/.exec(text)?.[0].length ?? 0;
  if (start) {
    // No more empty lines than there are already.
    const there = /\n*$/.exec(before)![0].length;
    text = (before ? "\n".repeat(Math.max(0, start - there)) : "") + text.slice(start);
  } else if (before && !/[\s([{~]$/.test(before)) text = ` ${text}`;
  return /^[\p{L}\p{N}\\]/u.test(after) && !/\s$/.test(text) ? `${text} ` : text;
}
