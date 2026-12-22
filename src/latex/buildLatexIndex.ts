import type { LatexIndex } from "./latexIndex";
import { citationKeysInText, isBibFile, isTexFile } from "./citationAnalysis";
import { parseBibFile } from "./parseBib";
import { parseTexLabels } from "./parseTexLabels";

export type ProjectFile = {
  path: string;
  content: string;
};

export function buildLatexIndex(files: ProjectFile[]): LatexIndex {
  const citations = files
    .filter((file) => isBibFile(file.path))
    .flatMap((file) => parseBibFile(file.content, file.path));
  const labels = files
    .filter((file) => isTexFile(file.path))
    .flatMap((file) => parseTexLabels(file.content, file.path));
  const citedKeys = [
    ...new Set(
      files
        .filter((file) => isTexFile(file.path))
        .flatMap((file) => citationKeysInText(file.content)),
    ),
  ];
  return {
    citations,
    citedKeys,
    labels,
  };
}
