/*
 * References with what belongs to them, in a new folder: one file for all of
 * them, a file for each paper, or a folder for each paper. Nothing that is
 * already there is written over.
 */
import { constants } from "node:fs";
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { safeFileName } from "./store.js";
import type { ExportFolderOptions, ExportFolderResult, Item } from "./types.js";

export interface ExportFolderContent {
  references: (ids: string[]) => string;
  comments: (id: string) => string;
  /** The PDFs of a paper that are on this computer. */
  pdfs: (item: Item) => string[];
  /** Of the file with the references: "bib". */
  extension: string;
}

/** A new folder with this name, or with a number when the name is taken. */
async function newFolder(parent: string, name: string): Promise<string> {
  for (let number = 1; ; number += 1) {
    const folder = path.join(parent, number === 1 ? name : `${name} ${number}`);
    try {
      await mkdir(folder);
      return folder;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST" || number > 999)
        throw error;
    }
  }
}

export async function exportToFolder(
  items: Item[],
  { layout, pdfs, comments }: ExportFolderOptions,
  content: ExportFolderContent,
  parent: string,
  name: string,
): Promise<ExportFolderResult> {
  if (!items.length) throw new Error("There are no papers to export.");
  const base = safeFileName(name || "References");
  const folder = await newFolder(parent, base);
  const write = (file: string, text: string) =>
    writeFile(file, text, { encoding: "utf8", flag: "wx" });
  const taken = new Set([base.toLowerCase()]);
  let withoutPdf = 0;
  for (const item of items) {
    const key = safeFileName(item.citationKey || item.id);
    let own = key;
    // Two libraries may use the same key, and some disks ignore capitals.
    for (let number = 2; taken.has(own.toLowerCase()); number += 1)
      own = `${key}-${number}`;
    taken.add(own.toLowerCase());
    const place = layout === "folders" ? path.join(folder, own) : folder;
    if (layout === "folders") await mkdir(place);
    if (layout !== "merged")
      await write(
        path.join(place, `${own}.${content.extension}`),
        content.references([item.id]),
      );
    if (pdfs) {
      let copied = 0;
      for (const file of content.pdfs(item)) {
        const to = path.join(place, `${own}${copied ? `-${copied + 1}` : ""}.pdf`);
        try {
          await copyFile(file, to, constants.COPYFILE_EXCL);
          copied += 1;
        } catch (error) {
          // The file was moved or deleted outside LatexDo: the others still go.
          if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        }
      }
      if (!copied) withoutPdf += 1;
    }
    if (comments && item.annotations.length)
      await write(path.join(place, `${own}-comments.md`), content.comments(item.id));
  }
  if (layout === "merged")
    await write(
      path.join(folder, `${base}.${content.extension}`),
      content.references(items.map(({ id }) => id)),
    );
  return { folder, withoutPdf };
}
