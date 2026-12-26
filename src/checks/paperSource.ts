// Builds the text the paper checks run on: the root file with every
// \input/\include expanded and LaTeX comments removed, plus a line map so each
// finding points back at the file and line it came from.

export interface PaperLineOrigin {
  file: string;
  line: number;
}

export interface PaperSource {
  text: string;
  origins: PaperLineOrigin[];
}

const includePattern =
  /\\(?:input|include|subfile|InputIfFileExists)\s*\{([^}]+)\}|\\input\s+([^\s{}\\]+)|\\(?:sub)?(?:import|inputfrom|includefrom)\*?\s*\{([^}]*)\}\s*\{([^}]+)\}/g;
const maxIncludedFiles = 400;

/**
 * Removes `%` comments while keeping every line in place. `\%` is a percent
 * sign, and so is a bare % inside an address: \url{https://a.org/b%20c}.
 */
export function stripLatexComment(line: string): string {
  if (!line.includes("%")) return line;
  for (let index = 0; index < line.length; index += 1) {
    if (line[index] === "\\") {
      const address = /^\\(?:url|href|path)\s*\{[^{}\s]*\}/.exec(line.slice(index));
      index += address ? address[0].length - 1 : 1;
      continue;
    }
    if (line[index] === "%") return line.slice(0, index);
  }
  return line;
}

export function stripLatexComments(text: string): string {
  return text.split("\n").map(stripLatexComment).join("\n");
}

function normalizePath(path: string): string {
  const parts: string[] = [];
  for (const part of path.replace(/\\/g, "/").split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  return parts.join("/");
}

const folderOf = (file: string) => file.replace(/[^/]*$/, "");

/**
 * Where an included file can be: next to the root file, as TeX looks it up; in
 * the project folder; or next to the file that includes it (subfiles, import).
 */
function includeTargets(raw: string, root: string, from: string): string[] {
  const name = raw.trim().replace(/^"|"$/g, "");
  const paths = [folderOf(root), "", folderOf(from)].map((folder) =>
    normalizePath(folder + name),
  );
  return [
    ...new Set(
      paths.flatMap((path) =>
        /\.(?:tex|ltx|tikz|pgf|txt)$/i.test(path) ? [path] : [`${path}.tex`, path],
      ),
    ),
  ].filter((path) => /\.(?:tex|ltx|tikz|pgf|txt)$/i.test(path) || /\.\w+$/.test(path));
}

export async function loadPaperSource(
  rootFile: string,
  readFile: (relativePath: string) => Promise<string | null>,
): Promise<PaperSource> {
  const text: string[] = [];
  const origins: PaperLineOrigin[] = [];
  const visited = new Set<string>();
  const root = normalizePath(rootFile);

  const visit = async (file: string, content: string) => {
    visited.add(file);
    const lines = content.split("\n");
    for (let index = 0; index < lines.length; index += 1) {
      const line = stripLatexComment(lines[index]!.replace(/\r$/, ""));
      text.push(line);
      origins.push({ file, line: index + 1 });
      for (const match of line.matchAll(includePattern)) {
        const name = match[1] ?? match[2] ?? `${match[3]}/${match[4]}`;
        // Inside a macro definition: \input{#1} names no file.
        if (name.includes("#")) continue;
        const targets = includeTargets(name, root, file);
        if (targets.some((target) => visited.has(target))) continue;
        for (const target of targets) {
          if (visited.size >= maxIncludedFiles) break;
          const child = await readFile(target);
          if (child === null) continue;
          await visit(target, child);
          break;
        }
      }
    }
  };

  const rootContent = await readFile(root);
  if (rootContent !== null) await visit(root, rootContent);
  return { text: text.join("\n"), origins };
}

/** Maps a 1-based line in the expanded paper back to its source file. */
export function paperLineOrigin(
  source: PaperSource,
  line: number,
): PaperLineOrigin | null {
  return source.origins[Math.max(0, line - 1)] ?? null;
}
