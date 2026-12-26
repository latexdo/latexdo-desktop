import {
  analyzeCitationLibrary,
  isBibFile,
  isTexFile,
  type CitationProjectFile,
} from "../../latex/citationAnalysis";
import { bibBlocks } from "./mergeBibliographies";

/** An entry without its closing brace runs into the next ones, which may be used. */
const swallowsEntry = (text: string) =>
  /\n[ \t]*@\s*[a-z]+\s*[({]\s*[^,\s{}]+\s*,/i.test(text);

export function removeUnusedBibliography(files: CitationProjectFile[]) {
  const analysis = analyzeCitationLibrary(files);
  const keep = new Set(analysis.citedKeys);
  for (const file of files) {
    if (isTexFile(file.path)) {
      // A key that appears anywhere is kept, whatever command it is in and
      // even in a comment: a wrong deletion costs more than a spare entry.
      for (const word of file.content.split(/[\s{}[\],%()#\\~"&$]+/)) keep.add(word);
      // Multi-cite commands and custom citation macros may have additional
      // braced arguments that the citation index does not yet recognize.
      // Retain matching keys in any braced argument rather than delete a use.
      for (const match of file.content.matchAll(/\{([^{}]*)\}/g)) {
        for (const key of match[1].split(",")) keep.add(key.trim());
      }
      for (const match of file.content.matchAll(/\\nocite\s*\{([^}]+)\}/g)) {
        for (const key of match[1].split(",").map((key) => key.trim())) {
          if (key === "*") return [];
          keep.add(key);
        }
      }
    } else if (isBibFile(file.path)) {
      // Preserve dependency entries, including parents of uncited records.
      // Conservative retention is preferable to breaking BibTeX inheritance.
      for (const match of file.content.matchAll(
        /\b(?:crossref|xref|xdata|entryset)\s*=\s*[{"]([^}"]+)[}"]/gi,
      )) {
        for (const key of match[1].split(",")) keep.add(key.trim());
      }
    }
  }
  return files
    .filter((file) => isBibFile(file.path))
    .flatMap((file) => {
      const removals = bibBlocks(file.content).filter(
        (block) => block.key && !keep.has(block.key) && !swallowsEntry(block.text),
      );
      let content = file.content;
      for (const block of [...removals].reverse())
        content = content.slice(0, block.start) + content.slice(block.end);
      return removals.length
        ? [{ path: file.path, content, removed: removals.map((block) => block.key!) }]
        : [];
    });
}
