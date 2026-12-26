import type { LatexDoResearchSpace, ReviewChat, RebuttalItem } from "../../types";
import { normalizeRelativePath } from "./projectUtils";

/**
 * LatexDo keeps its own files in a project's `.latexdo` folder. A Research Space
 * has no folder of its own: every path starts with the name of one of its
 * folders, so these files live in the main paper's folder, where opening that
 * paper alone finds them too.
 */
const spaces = new Map<string, LatexDoResearchSpace>();

export function rememberResearchSpace(
  projectId: string,
  space: LatexDoResearchSpace | null | undefined,
): void {
  if (space) spaces.set(projectId, space);
  else spaces.delete(projectId);
}

/** The folder of a Research Space holding its data; "" in an ordinary project. */
export function projectDataFolder(projectId: string, besideFile?: string): string {
  const folders = spaces.get(projectId)?.folders ?? [];
  const first = besideFile && normalizeRelativePath(besideFile).split("/")[0];
  const folder =
    folders.find((item) => item.name === first) ??
    folders.find((item) => item.kind === "paper") ??
    folders[0];
  return folder?.name ?? "";
}

/** Where a LatexDo file goes, next to `besideFile` when one is given. */
export function projectDataPath(
  projectId: string,
  relativePath: string,
  besideFile?: string,
): string {
  const folder = projectDataFolder(projectId, besideFile);
  const path = normalizeRelativePath(relativePath).replace(/^\/+/, "");
  return folder ? `${folder}/${path}` : path;
}

type ReviewPaths = { chats?: ReviewChat[] | null; items?: RebuttalItem[] | null };

function mapReviewPaths<T extends ReviewPaths>(
  data: T,
  change: (path: string) => string,
): T {
  const map = <I extends { filePath?: string }>(list: I[] | null | undefined) =>
    Array.isArray(list)
      ? list.map((item) =>
          item?.filePath ? { ...item, filePath: change(item.filePath) } : item,
        )
      : list;
  return {
    ...data,
    ...("chats" in data ? { chats: map(data.chats) } : {}),
    ...("items" in data ? { items: map(data.items) } : {}),
  };
}

/**
 * Review files name paths from the paper's folder, so they mean the same with
 * the paper opened alone. Another folder of the space is "../Name/file.tex".
 */
export function reviewPathsForDisk<T extends ReviewPaths>(folder: string, data: T): T {
  if (!folder) return data;
  return mapReviewPaths(data, (path) => {
    const normalized = normalizeRelativePath(path);
    return normalized.startsWith(`${folder}/`)
      ? normalized.slice(folder.length + 1)
      : `../${normalized}`;
  });
}

export function reviewPathsFromDisk<T extends ReviewPaths>(folder: string, data: T): T {
  if (!folder) return data;
  return mapReviewPaths(data, (path) =>
    path.startsWith("../") ? path.slice(3) : `${folder}/${path}`,
  );
}
