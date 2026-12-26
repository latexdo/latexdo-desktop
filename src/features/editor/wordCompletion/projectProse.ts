// One reading of the project's text, shared by the word list and the grey
// suggestions, so each keystroke is read once.

import type * as Monaco from "monaco-editor";
import { ProseModel, proseTokens } from "./proseModel";

/** Characters before the cursor that say what the text is about. */
const nearbyChars = 2_500;

/** Environments that hold formulas, code or drawings. */
const nonProseEnvironment =
  /^(?:equation|align|alignat|gather|multline|eqnarray|math|displaymath|split|array|tabular|tabularx|tikzpicture|axis|verbatim|lstlisting|minted|algorithm|algorithmic|thebibliography|filecontents)\*?$/;

/** Where the preamble holds text: the cursor is in a title or the like. */
const preambleText = /\\(?:title|subtitle|abstract|keywords)\s*(?:\[[^\]]*\])?\{[^}]*$/;
const documentStart = /\\begin\s*\{document\}/;

/**
 * What the author wrote: without the preamble, whose package names and options
 * are not words to suggest, and without what follows the end of the document.
 */
function writtenText(source: string): string {
  const start = documentStart.exec(source);
  const body = start ? source.slice(start.index + start[0].length) : source;
  return body.replace(/\\end\s*\{document\}[^]*$/, "");
}

/**
 * The cursor is in the preamble, a formula, code, a table or a drawing. With
 * `tables`, a table counts as text: its cells hold words.
 */
export function insideNonProse(
  before: string,
  after = "",
  { tables = false }: { tables?: boolean } = {},
): boolean {
  if (documentStart.test(after)) return !(tables && preambleText.test(before));
  const open: string[] = [];
  const near = before.slice(-20_000).replace(/(^|[^\\])%.*$/gm, "$1");
  for (const [, kind, name] of near.matchAll(/\\(begin|end)\s*\{([^}]*)\}/g)) {
    if (kind === "begin") open.push(name);
    else if (open.at(-1) === name) open.pop();
  }
  if (
    open.some(
      (name) =>
        nonProseEnvironment.test(name) && !(tables && /^tabular[*x]?$/.test(name)),
    )
  )
    return true;
  const paragraph = near.split(/\n[ \t]*\n/).at(-1)!;
  return (
    paragraph.lastIndexOf("\\[") > paragraph.lastIndexOf("\\]") ||
    paragraph.lastIndexOf("\\(") > paragraph.lastIndexOf("\\)") ||
    (paragraph.replace(/\\\$/g, "").match(/\$\$?/g)?.length ?? 0) % 2 === 1
  );
}

export interface ProsePlace {
  model: ProseModel;
  /** The letters of the word before the cursor. */
  typed: string;
  /** The words before that one. */
  before: string[];
  /** The next word starts a sentence. */
  startsSentence: boolean;
}

export class ProjectProse {
  private readonly model = new ProseModel();
  private getOtherTexts: () => readonly string[] = () => [];
  private last: {
    key: string;
    text: Monaco.editor.ITextModel;
    place: ProsePlace;
  } | null = null;

  /** Where the text of the project's other files comes from. */
  setOtherTexts(getOtherTexts: () => readonly string[]): void {
    this.getOtherTexts = getOtherTexts;
    this.last = null;
  }

  /** Reads what changed and describes the cursor's place. */
  at(text: Monaco.editor.ITextModel, position: Monaco.IPosition): ProsePlace {
    const offset = text.getOffsetAt(position);
    const key = `${text.getVersionId()}:${offset}`;
    if (this.last?.text === text && this.last.key === key) return this.last.place;
    const source = text.getValue();
    const typed = /[\p{L}\p{M}]*$/u.exec(
      source.slice(Math.max(0, offset - 80), offset),
    )![0];
    const before = source.slice(0, offset - typed.length);
    const after = source.slice(offset).replace(/^[\p{L}\p{M}]+/u, "");
    const inPreamble = documentStart.test(after);
    this.model.update([
      inPreamble ? "" : writtenText(before),
      writtenText(after),
      ...this.getOtherTexts().map(writtenText),
    ]);
    const near = before.slice(-nearbyChars);
    const place: ProsePlace = {
      model: this.model,
      typed,
      // Never start in the middle of a word or command.
      before: proseTokens(
        near.length < before.length ? near.slice(near.search(/\s/) + 1) : near,
      ),
      startsSentence: /(?:^|[.!?]\s+|\n[ \t]*\n\s*|\\item\s+|\{)$/.test(near),
    };
    this.last = { key, text, place };
    return place;
  }
}

/** The open project's text. */
export const projectProse = new ProjectProse();
