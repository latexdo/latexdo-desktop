// What lets a paper's readers reuse it: its PDF carries the linked results and
// the address of the code. LatexDo switches this on when results are recorded,
// except for papers under double-blind review, where it would name the authors.

import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { runGitText } from "./git.js";

const maxFiles = 400;
const maxDepth = 3;
const maxTexBytes = 2 * 1024 * 1024;

/** Code hosts people publish on. Others may be internal, so they are never added. */
const publicHosts = new Set([
  "github.com",
  "gitlab.com",
  "bitbucket.org",
  "codeberg.org",
  "huggingface.co",
]);

/** Whether this LaTeX says its authors are hidden. Errs on the side of yes. */
export function isAnonymousLatex(source: string): boolean {
  const text = source.replace(/(?<!\\)((?:\\\\)*)%.*$/gm, "$1");
  const packages = [
    ...text.matchAll(
      /\\(documentclass|usepackage|RequirePackage)\s*(?:\[([^\]]*)\])?\s*\{([^}]*)\}/g,
    ),
  ];
  for (const [, command, options = "", name = ""] of packages) {
    if (/\banon(?:ymous)?\b|blind/i.test(options)) return true;
    // As a class option "review" is often only line spacing.
    if (command !== "documentclass" && /\b(?:review|submission)\b/.test(options)) {
      return true;
    }
    // These styles hide the authors unless told otherwise.
    if (
      /\b(?:neurips|nips|icml)_?\d{4}\b/.test(name) &&
      !/\b(?:final|accepted|preprint)\b/.test(options)
    ) {
      return true;
    }
    if (/\biclr\d{4}/.test(name) && !/\\iclrfinalcopy\b/.test(text)) return true;
  }
  return /\\(?:\w*author\w*|name)\b[^\\]{0,200}\banonym/i.test(text);
}

async function texFiles(folder: string, depth = 0): Promise<string[]> {
  const entries = await readdir(folder, { withFileTypes: true }).catch(() => []);
  const files: string[] = [];
  for (const entry of entries) {
    if (files.length >= maxFiles) break;
    if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
    const target = path.join(folder, entry.name);
    if (entry.isDirectory() && depth < maxDepth) {
      files.push(...(await texFiles(target, depth + 1)));
    } else if (entry.isFile() && /\.(?:tex|ltx)$/i.test(entry.name)) {
      files.push(target);
    }
  }
  return files.slice(0, maxFiles);
}

/** The first file that hides the authors, relative to the paper folder. */
export async function anonymousFile(projectPath: string): Promise<string | undefined> {
  for (const file of await texFiles(projectPath)) {
    const info = await stat(file).catch(() => null);
    if (!info || info.size > maxTexBytes) continue;
    const source = await readFile(file, "utf8").catch(() => "");
    if (isAnonymousLatex(source)) {
      return path.relative(projectPath, file).split(path.sep).join("/");
    }
  }
  return undefined;
}

/** A Git remote as the https address readers can use, without any password. */
export function publicRepositoryUrl(remote: string): string | undefined {
  const scp = /^[\w.-]+@([\w.-]+):(?!\/)(.+)$/.exec(remote.trim());
  let url: URL;
  try {
    url = new URL(scp ? `https://${scp[1]}/${scp[2]}` : remote.trim());
  } catch {
    return undefined;
  }
  if (!["https:", "ssh:"].includes(url.protocol) || !publicHosts.has(url.hostname)) {
    return undefined;
  }
  return `https://${url.hostname}${url.pathname}`;
}

/**
 * Makes the paper reusable, unless its authors decided already or it is
 * anonymous. The choice is written into the file, where they can change it.
 */
export async function applyReuseDefaults(
  projectPath: string,
  document: Record<string, unknown>,
): Promise<void> {
  if (document.embed !== undefined && document.embed !== true) return;
  if (await anonymousFile(projectPath)) return;
  document.embed = true;
  if (document.repository !== undefined) return;
  const remote = await runGitText(projectPath, ["remote", "get-url", "origin"]).catch(
    () => "",
  );
  const repository = publicRepositoryUrl(remote);
  if (repository) document.repository = repository;
}
