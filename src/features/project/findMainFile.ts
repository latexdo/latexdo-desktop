import type { ProjectEntry } from "../../types";

/** The file the paper is compiled from. */
export async function findMainFile(
  projectId: string,
  files: ProjectEntry[],
): Promise<ProjectEntry | undefined> {
  const tex = files.filter(
    (entry) => entry.type === "file" && /\.tex$/i.test(entry.name),
  );
  const main = tex.find((entry) => entry.relativePath === "main.tex");
  if (main) return main;
  const depth = (entry: ProjectEntry) => entry.relativePath.split(/[\\/]/).length;
  // Folders are listed first, so a chapter would otherwise win over thesis.tex.
  const candidates = [...tex].sort((a, b) => depth(a) - depth(b)).slice(0, 60);
  let part: ProjectEntry | undefined;
  for (const entry of candidates) {
    const source = await window.latexdo
      .readFile(projectId, entry.relativePath)
      .catch(() => "");
    const found =
      /^[^%\n]*\\document(?:class|style)\s*(?:\[[^\]]*\])?\s*\{([^}]*)\}/m.exec(
        source ?? "",
      );
    if (!found) continue;
    // A chapter or figure that can also be compiled alone.
    if (!/^\s*(?:subfiles|standalone)\s*$/.test(found[1])) return entry;
    part ??= entry;
  }
  return part ?? candidates[0];
}
