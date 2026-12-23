// Named versions of a paper ("submitted", "after rebuttal"): annotated Git tags
// with notes, so any Git tool and GitHub show them too.

import { writeFile } from "node:fs/promises";
import { getGitRepositoryContext, runGitBuffer, runGitText } from "./git.js";
import { assertCommit } from "./gitActions.js";

export interface PaperVersion {
  name: string;
  /** The commit it names, not the tag object. */
  commit: string;
  title: string;
  notes: string;
  createdAt: string;
  author: string;
}

const field = "\x1f";
const end = "\x1e";

export function parseVersions(output: string): PaperVersion[] {
  return output.split(end).flatMap((part) => {
    const [name, object, peeled, type, createdAt, author, title, notes] = part
      .replace(/^\n/, "")
      .split(field);
    // A tag can also name a file or a folder; those are not versions.
    const commit = type === "commit" ? object : peeled;
    if (!name || !commit) return [];
    const annotated = type === "tag";
    return [
      {
        name,
        commit,
        title: title ?? "",
        notes: annotated ? (notes ?? "").trim() : "",
        createdAt: createdAt ?? "",
        author: author ?? "",
      },
    ];
  });
}

export async function listPaperVersions(projectPath: string): Promise<PaperVersion[]> {
  const { repositoryRoot } = await getGitRepositoryContext(projectPath);
  return parseVersions(
    await runGitText(repositoryRoot, [
      "for-each-ref",
      "--sort=-creatordate",
      "--count=200",
      `--format=${["%(refname:strip=2)", "%(objectname)", "%(*objectname)", "%(objecttype)", "%(creatordate:iso-strict)", "%(creator)", "%(contents:subject)", "%(contents:body)"].join("%1f")}%1e`,
      "refs/tags",
    ]),
  ).map((version) => ({
    ...version,
    author: version.author.replace(/\s*<[^>]*>.*$/, ""),
  }));
}

/** The paper's folder as it was in that commit, as a .zip file. */
export async function exportPaperVersion(
  projectPath: string,
  commit: string,
  target: string,
): Promise<void> {
  const { repositoryRoot, projectPrefix } = await getGitRepositoryContext(projectPath);
  const tree = `${assertCommit(commit)}${projectPrefix ? `:${projectPrefix}` : ""}`;
  const archive = await runGitBuffer(
    repositoryRoot,
    ["archive", "--format=zip", tree],
    { maxBytes: 512 * 1024 * 1024 },
  );
  await writeFile(target, archive);
}
