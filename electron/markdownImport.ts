import { execFile } from "child_process";
import { access, readFile, writeFile } from "fs/promises";
import path from "path";
import { promisify } from "util";
import { adaptPandocLatex, textEncoding } from "./textEncoding.js";

const execFileAsync = promisify(execFile);

export interface MarkdownImportResult {
  sourcePath: string;
  relativePath: string;
  converter: "pandoc" | "built-in";
  warnings: string[];
}

async function pandocImport(sourcePath: string, texPath: string): Promise<void> {
  await execFileAsync("pandoc", [
    sourcePath,
    "--from=markdown",
    "--to=latex",
    "--standalone",
    "--wrap=none",
    `--resource-path=${path.dirname(sourcePath)}`,
    "--output",
    texPath,
  ]);
}

const latexCharacters: Record<string, string> = {
  "\\": "\\textbackslash{}",
  "{": "\\{",
  "}": "\\}",
  "#": "\\#",
  $: "\\$",
  "%": "\\%",
  "&": "\\&",
  _: "\\_",
  "~": "\\textasciitilde{}",
  "^": "\\textasciicircum{}",
};

function escapeLatex(value: string): string {
  return value.replace(/[\\{}#$%&_~^]/g, (character) => latexCharacters[character]);
}

function escapeUrl(value: string): string {
  return value.replace(/[\\{}%#&]/g, (character) =>
    /[%#&]/.test(character) ? latexCharacters[character] : "",
  );
}

/** Pictures LaTeX can place. Others, and files that are not there, stop a build. */
const usablePicture = /\.(?:png|jpe?g|pdf)$/i;

function picture(alt: string, target: string): string {
  const label = `\\emph{[Image: ${inlineFormatting(alt || path.basename(target))}]}`;
  if (/^[a-z][a-z\d+.-]*:/i.test(target)) {
    return `\\href{${escapeUrl(target)}}{${label}}`;
  }
  let file = target;
  try {
    file = decodeURIComponent(target);
  } catch {
    // A stray "%" in the name: use it as it is.
  }
  if (!usablePicture.test(file) || /[\\{}%#$^~]/.test(file)) {
    return label;
  }
  return `\\IfFileExists{${file}}{\\includegraphics[width=\\linewidth,height=0.8\\textheight,keepaspectratio]{${file}}}{${label}}`;
}

interface InlineRule {
  pattern: RegExp;
  render: (match: RegExpExecArray) => string;
}

/** The first rule that matches earliest wins; what no rule matches is plain text. */
const inlineRules: InlineRule[] = [
  { pattern: /\\([!-/:-@[-`{-~])/, render: (match) => escapeLatex(match[1]) },
  {
    pattern: /(`+)(?!`)(.+?)(?<!`)\1(?!`)/,
    render: (match) => `\\texttt{${escapeLatex(match[2].trim())}}`,
  },
  { pattern: /\$\$[^$]+\$\$/, render: (match) => `\\[${match[0].slice(2, -2)}\\]` },
  // "$5 and $6" is money: no space inside the signs and no digit after them.
  { pattern: /\$(?=\S)(?:\\.|[^$\\])*?(?<=\S)\$(?!\d)/, render: (match) => match[0] },
  { pattern: /<!--[\s\S]*?--!?>/, render: () => "" },
  { pattern: /<br\s*\/?>/i, render: () => "\\newline{}" },
  {
    pattern: /<((?:https?|mailto):[^\s<>]+)>/i,
    render: (match) => `\\href{${escapeUrl(match[1])}}{${escapeLatex(match[1])}}`,
  },
  {
    pattern:
      /!\[([^\]]*)\]\(\s*<?([^\s()<>]+(?:\([^\s()]*\)[^\s()<>]*)*)>?(?:\s+"[^"]*")?\s*\)/,
    render: (match) => picture(match[1], match[2]),
  },
  {
    pattern:
      /\[((?:[^[\]]|\[[^\]]*\])+)\]\(\s*<?([^\s()<>]+(?:\([^\s()]*\)[^\s()<>]*)*)>?(?:\s+"[^"]*")?\s*\)/,
    render: (match) => `\\href{${escapeUrl(match[2])}}{${inlineFormatting(match[1])}}`,
  },
  {
    pattern:
      /\*\*(?=\S)(.+?)(?<=\S)\*\*(?!\*)|(?<![\p{L}\p{N}_])__(?=\S)(.+?)(?<=\S)__(?![\p{L}\p{N}_])/u,
    render: (match) => `\\textbf{${inlineFormatting(match[1] ?? match[2])}}`,
  },
  {
    pattern:
      /\*(?=[^\s*])(.+?)(?<=[^\s*])\*(?!\*)|(?<![\p{L}\p{N}_])_(?=[^\s_])(.+?)(?<=[^\s_])_(?![\p{L}\p{N}_])/u,
    render: (match) => `\\textit{${inlineFormatting(match[1] ?? match[2])}}`,
  },
  {
    pattern: /~~(?=\S)(.+?)(?<=\S)~~/,
    render: (match) => `\\sout{${inlineFormatting(match[1])}}`,
  },
];

function inlineFormatting(text: string): string {
  let result = "";
  let rest = text;
  while (rest) {
    let first: { match: RegExpExecArray; rule: InlineRule } | null = null;
    for (const rule of inlineRules) {
      const match = rule.pattern.exec(rest);
      if (match && (!first || match.index < first.match.index)) {
        first = { match, rule };
      }
    }
    if (!first) {
      return result + escapeLatex(rest);
    }
    const { match, rule } = first;
    result += escapeLatex(rest.slice(0, match.index)) + rule.render(match);
    rest = rest.slice(match.index + match[0].length);
  }
  return result;
}

interface FrontMatter {
  fields: Map<string, string>;
  lines: string[];
}

/** Takes the settings block some editors write between two "---" at the top. */
function readFrontMatter(lines: string[]): FrontMatter {
  const fields = new Map<string, string>();
  const end = lines.findIndex(
    (line, index) => index > 0 && /^(?:---|\.\.\.)\s*$/.test(line),
  );
  if (!/^---\s*$/.test(lines[0] ?? "") || end < 0) {
    return { fields, lines };
  }
  const block = lines.slice(1, end);
  if (!block.some((line) => /^[\w-]+\s*:/.test(line)) || !block[0]?.trim()) {
    return { fields, lines };
  }
  for (const line of block) {
    const match = /^([\w-]+)\s*:\s*(.+)$/.exec(line);
    if (match) {
      fields.set(
        match[1].toLowerCase(),
        match[2].trim().replace(/^(["'])(.*)\1$/, "$2"),
      );
    }
  }
  return { fields, lines: lines.slice(end + 1) };
}

const listItem = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;
const horizontalRule = /^\s{0,3}(?:(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,})$/;
const tableDivider = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;

function indentOf(line: string): number {
  return (/^\s*/.exec(line)?.[0] ?? "").replace(/\t/g, "    ").length;
}

function tableCells(line: string): string[] {
  const inner = line
    .trim()
    .replace(/^\|/, "")
    .replace(/(?<!\\)\|$/, "");
  return inner.split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, "|"));
}

function renderTable(header: string, divider: string, rows: string[]): string[] {
  const alignment = tableCells(divider).map((cell) =>
    /^:.*:$/.test(cell) ? "c" : /:$/.test(cell) ? "r" : "l",
  );
  const width = Math.max(alignment.length, tableCells(header).length);
  // LaTeX takes "[" after a row end for an optional argument.
  const render = (line: string) =>
    `${Array.from({ length: width }, (_, index) => {
      const cell = inlineFormatting(tableCells(line)[index] ?? "");
      return index === 0 && cell.startsWith("[") ? `{}${cell}` : cell;
    }).join(" & ")} \\\\`;
  return [
    "\\begin{center}",
    `\\begin{tabular}{${alignment.join("").padEnd(width, "l")}}`,
    "\\hline",
    render(header),
    "\\hline",
    ...rows.map(render),
    "\\hline",
    "\\end{tabular}",
    "\\end{center}",
    "",
  ];
}

const headings = [
  "\\section",
  "\\subsection",
  "\\subsubsection",
  "\\paragraph",
  "\\subparagraph",
  "\\textbf",
];

function renderBlocks(lines: string[], depth = 0): string[] {
  const output: string[] = [];
  let index = 0;

  const startsBlock = (line: string, next = ""): boolean =>
    !line.trim() ||
    /^\s{0,3}(?:```|~~~|#{1,6}\s|>)/.test(line) ||
    horizontalRule.test(line) ||
    listItem.test(line) ||
    (line.includes("|") && next.includes("-") && tableDivider.test(next));

  while (index < lines.length) {
    const line = lines[index];
    const next = lines[index + 1] ?? "";
    if (!line.trim()) {
      index += 1;
      continue;
    }

    // A comment that runs over several lines, blank ones included, is not text.
    if (/^\s{0,3}<!--/.test(line)) {
      const end = lines.findIndex((item, at) => at >= index && /--!?>/.test(item));
      if (end > index) {
        const rest = lines[end].replace(/^.*?--!?>/, "");
        lines = [...lines.slice(0, index), rest, ...lines.slice(end + 1)];
        continue;
      }
    }

    const fence = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
    if (fence) {
      const closing = new RegExp(`^\\s{0,3}${fence[1][0]}{${fence[1].length},}\\s*$`);
      output.push("\\begin{verbatim}");
      index += 1;
      while (index < lines.length && !closing.test(lines[index])) {
        output.push(lines[index].replace(/\\end\{verbatim\}/g, "\\end {verbatim}"));
        index += 1;
      }
      index += 1;
      output.push("\\end{verbatim}", "");
      continue;
    }

    const mathEnd =
      line.trim() === "$$"
        ? lines.findIndex((item, at) => at > index && item.trim() === "$$")
        : -1;
    if (mathEnd > index) {
      const body = lines.slice(index + 1, mathEnd).filter((item) => item.trim());
      output.push("\\[", ...body, "\\]", "");
      index = mathEnd + 1;
      continue;
    }

    const heading = /^\s{0,3}(#{1,6})\s+(.+?)(?:\s+#+)?\s*$/.exec(line);
    if (heading) {
      output.push(
        `${headings[heading[1].length - 1]}{${inlineFormatting(heading[2])}}`,
        "",
      );
      index += 1;
      continue;
    }

    if (horizontalRule.test(line)) {
      output.push("\\par\\noindent\\rule{\\linewidth}{0.4pt}", "");
      index += 1;
      continue;
    }

    if (/^\s{0,3}>/.test(line)) {
      const quoted: string[] = [];
      while (index < lines.length && lines[index].trim()) {
        if (!/^\s{0,3}>/.test(lines[index]) && startsBlock(lines[index])) break;
        quoted.push(lines[index].replace(/^\s{0,3}>\s?/, ""));
        index += 1;
      }
      output.push("\\begin{quote}", ...renderBlocks(quoted, depth), "\\end{quote}", "");
      continue;
    }

    if (line.includes("|") && next.includes("-") && tableDivider.test(next)) {
      const rows: string[] = [];
      let cursor = index + 2;
      while (cursor < lines.length && lines[cursor].includes("|")) {
        rows.push(lines[cursor]);
        cursor += 1;
      }
      output.push(...renderTable(line, next, rows));
      index = cursor;
      continue;
    }

    const item = listItem.exec(line);
    if (item) {
      const ordered = /\d/.test(item[2]);
      const base = indentOf(line);
      const items: string[][] = [];
      while (index < lines.length) {
        const current = lines[index];
        const match = listItem.exec(current);
        const indent = indentOf(current);
        if (match && indent <= base + 1 && !horizontalRule.test(current)) {
          if (/\d/.test(match[2]) !== ordered || indent < base - 1) break;
          items.push([match[3]]);
        } else if (!current.trim()) {
          // A blank line ends the list unless the next text still belongs to it.
          const after = lines.slice(index).find((value) => value.trim());
          if (after === undefined) break;
          const again = listItem.exec(after);
          const continues =
            indentOf(after) >= base + 2 ||
            (again &&
              /\d/.test(again[2]) === ordered &&
              Math.abs(indentOf(after) - base) <= 1);
          if (!continues) break;
          items[items.length - 1].push("");
        } else if (indent >= base + 2 || !startsBlock(current, lines[index + 1])) {
          const strip = Math.min(indent, base + (ordered ? item[2].length + 1 : 2));
          items[items.length - 1].push(current.replace(/\t/g, "    ").slice(strip));
        } else {
          break;
        }
        index += 1;
      }
      // LaTeX stops with an error at the fifth level of one kind of list.
      const flat = depth >= 4;
      const environment = ordered ? "enumerate" : "itemize";
      if (!flat) output.push(`\\begin{${environment}}`);
      for (const [first, ...rest] of items) {
        const task = /^\[([ xX])\]\s+(.*)$/.exec(first);
        const label = task ? (task[1] === " " ? "[$\\square$]" : "[$\\boxtimes$]") : "";
        const content = renderBlocks([task ? task[2] : first, ...rest], depth + 1);
        while (content.length && !content[content.length - 1]) content.pop();
        // Without the braces, text that starts with "[" would become the label.
        const guard = !label && content[0]?.startsWith("[") ? "{}" : "";
        output.push(`  \\item${label} ${guard}${content.shift() ?? ""}`, ...content);
      }
      if (!flat) output.push(`\\end{${environment}}`);
      output.push("");
      continue;
    }

    const paragraph: string[] = [];
    do {
      paragraph.push(lines[index]);
      index += 1;
    } while (index < lines.length && !startsBlock(lines[index], lines[index + 1]));
    const underline = paragraph.length > 1 && /^\s*=+\s*$/.test(paragraph.at(-1)!);
    if (underline) {
      const text = paragraph.slice(0, -1).join(" ").trim();
      output.push(`\\section{${inlineFormatting(text)}}`, "");
      continue;
    }
    const text = paragraph
      .map((value) =>
        value
          .trimStart()
          .replace(/ {2,}$/, "<br>")
          .trimEnd(),
      )
      .join("\n")
      .replace(/<br>$/, "");
    output.push(...inlineFormatting(text).split("\n"), "");
  }
  return output;
}

function builtInImport(markdown: string): { latex: string; warnings: string[] } {
  const { fields, lines } = readFrontMatter(
    markdown.replace(/^\ufeff/, "").split(/\r\n|\r|\n/),
  );
  const field = (name: string): string => inlineFormatting(fields.get(name) ?? "");
  const heading = [
    `\\title{${field("title") || "Converted from Markdown"}}`,
    ...(fields.has("author") ? [`\\author{${field("author")}}`] : []),
    `\\date{${field("date")}}`,
  ];
  const body = renderBlocks(lines);
  while (body.length && !body[body.length - 1]) body.pop();
  const encoding = textEncoding([...heading, ...body].join("\n"));
  const latex = [
    ...encoding.header,
    "\\documentclass{article}",
    ...encoding.preamble,
    "\\usepackage{hyperref}",
    "\\usepackage{graphicx}",
    "\\usepackage{amsmath}",
    "\\usepackage{amssymb}",
    "\\usepackage[normalem]{ulem}",
    "",
    ...heading,
    "",
    "\\begin{document}",
    ...encoding.bodyStart,
    "\\maketitle",
    "",
    ...body,
    "",
    ...encoding.bodyEnd,
    "\\end{document}",
    "",
  ].join("\n");
  return { latex, warnings: encoding.warnings };
}

/** Never replaces a paper that already has the name of the Markdown file. */
async function freeTexName(projectRoot: string, stem: string): Promise<string> {
  for (let index = 1; index < 10_000; index += 1) {
    const name = index === 1 ? `${stem}.tex` : `${stem}-${index}.tex`;
    try {
      await access(path.join(projectRoot, name));
    } catch {
      return name;
    }
  }
  throw new Error("Could not choose a file name for the Markdown import.");
}

export async function importMarkdown(
  projectRoot: string,
  sourcePath: string,
): Promise<MarkdownImportResult> {
  const stem = path.basename(sourcePath, path.extname(sourcePath));
  const relativePath = await freeTexName(projectRoot, stem);
  const texPath = path.join(projectRoot, relativePath);

  try {
    await pandocImport(sourcePath, texPath);
    const { latex, warnings } = adaptPandocLatex(await readFile(texPath, "utf-8"));
    await writeFile(texPath, latex, "utf-8");
    return { sourcePath, relativePath, converter: "pandoc", warnings };
  } catch {
    const { latex, warnings } = builtInImport(await readFile(sourcePath, "utf-8"));
    await writeFile(texPath, latex, "utf-8");
    return {
      sourcePath,
      relativePath,
      converter: "built-in",
      warnings: [
        "Pandoc not available. Using built-in Markdown converter.",
        ...warnings,
      ],
    };
  }
}
