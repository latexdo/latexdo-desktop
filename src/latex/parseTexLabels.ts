import { readGroup, visibleCode } from "../checks/paperView";
import type { LabelEntry } from "./latexIndex";

type LabelKind = LabelEntry["kind"];

function inferLabelKind(key: string): LabelKind {
  if (key.startsWith("fig:")) return "figure";
  if (key.startsWith("tab:")) return "table";
  if (key.startsWith("eq:")) return "equation";
  if (key.startsWith("sec:")) return "section";
  if (key.startsWith("subsec:")) return "subsection";
  if (key.startsWith("thm:")) return "theorem";
  return "unknown";
}

function environmentKind(name: string): LabelKind {
  if (/figure/i.test(name)) return "figure";
  if (/^longtable\*?$|table/i.test(name)) return "table";
  if (/^(?:equation|align|alignat|flalign|gather|multline|eqnarray)\*?$/.test(name))
    return "equation";
  return name === "theorem" ? "theorem" : "unknown";
}

interface OpenFloat {
  kind: LabelKind;
  name: string;
  caption?: string;
  labels: LabelEntry[];
}

const tokenPattern =
  /\\(begin|end|label|caption|section|subsection|subsubsection|lstinputlisting)\b\*?/g;

/** Listings are blanked, but their options can hold a label: move those outside. */
function listingOptionsFirst(content: string): string {
  let result = "";
  let done = 0;
  for (const match of content.matchAll(/\\begin\s*\{lstlisting\}/g)) {
    const option = readGroup(content, match.index + match[0].length, "[");
    if (!option || match.index < done) continue;
    result += `${content.slice(done, match.index)}\\lstinputlisting[${content.slice(option.start, option.end)}]${match[0]}`;
    done = option.next;
  }
  return result + content.slice(done);
}

/** Labels with the caption of their own float and the section they are in. */
export function parseTexLabels(content: string, sourceFile: string): LabelEntry[] {
  const code = visibleCode(listingOptionsFirst(content));
  const labels: LabelEntry[] = [];
  const open: OpenFloat[] = [];
  let title: string | undefined;
  let line = 1;
  let counted = 0;
  const lineAt = (index: number) => {
    for (; counted < index; counted += 1) if (code[counted] === "\n") line += 1;
    return line;
  };
  const add = (key: string, index: number, caption?: string) => {
    const float = [...open].reverse().find((entry) => entry.kind !== "unknown");
    const label: LabelEntry = {
      key,
      kind: float?.kind ?? inferLabelKind(key),
      caption: caption ?? float?.caption,
      title,
      line: lineAt(index),
      sourceFile,
    };
    labels.push(label);
    float?.labels.push(label);
  };

  for (const match of code.matchAll(tokenPattern)) {
    const command = match[1]!;
    const at = match.index + match[0].length;
    const option = readGroup(code, at, "[");
    if (command === "lstinputlisting") {
      const options = option ? code.slice(option.start, option.end) : "";
      const key = /(?:^|,)\s*label\s*=\s*\{?([^{},\]]+)/.exec(options)?.[1]?.trim();
      const caption = /(?:^|,)\s*caption\s*=\s*(?:\{([^{}]*)\}|([^{},]+))/.exec(
        options,
      );
      if (key) add(key, match.index, (caption?.[1] ?? caption?.[2])?.trim());
      continue;
    }
    const group = readGroup(code, option?.next ?? at);
    if (!group) continue;
    const text = code.slice(group.start, group.end).replace(/\s+/g, " ").trim();
    if (command === "begin") {
      open.push({ kind: environmentKind(text), name: text, labels: [] });
    } else if (command === "end") {
      const index = open.map((entry) => entry.name).lastIndexOf(text);
      if (index >= 0) open.splice(index);
    } else if (command === "label") {
      if (text && !text.includes("#")) add(text, match.index);
    } else if (command === "caption") {
      const float = [...open].reverse().find((entry) => entry.kind !== "unknown");
      if (!float) continue;
      const caption = text.replace(/\\label\s*\{[^{}]*\}/g, "").trim();
      float.caption = caption;
      // A label may come before its caption.
      for (const label of float.labels) label.caption ??= caption;
    } else {
      title = text;
    }
  }
  return labels;
}
