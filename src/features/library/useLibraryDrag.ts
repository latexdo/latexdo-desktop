/*
 * Moving things around the library: items and folders dragged onto a folder,
 * "My library", "Unfiled" or the trash. Every move can be undone.
 */
import { useRef, useState, type DragEvent, type HTMLAttributes } from "react";
import type { ItemMove, LibrarySnapshot } from "../../../electron/library/types";
import { isPastedReference } from "./citeFromLibrary";
import {
  descendants,
  folderDragType,
  itemsDragType,
  viewLibrary,
  type View,
} from "./view";

export type Undo = () => Promise<unknown>;
export type Report = (message: string, undo?: Undo) => void;

/** Alt (Option) or Ctrl held: keep it where it is, too. */
const copying = (event: DragEvent) => event.altKey || event.ctrlKey;

export function useLibraryDrag({
  snapshot,
  view,
  run,
  report,
  onAdd,
  onFiles,
}: {
  snapshot: LibrarySnapshot | null;
  view: View;
  run: (work: Promise<unknown>) => void;
  report: Report;
  /** A link or DOI dropped from another app. */
  onAdd: (text: string, folderId: string | null, libraryId: string) => void;
  /** PDFs dropped from the computer. */
  onFiles: (files: File[], folderId: string | null, libraryId: string) => void;
}) {
  const [over, setOver] = useState<string | null>(null);
  // The folder being dragged: its data cannot be read until it is dropped.
  const folderRef = useRef<string | null>(null);
  const items = snapshot?.items ?? [];
  const collections = snapshot?.collections ?? [];
  const nameOf = (id: string) =>
    collections.find((folder) => folder.id === id)?.name ?? "the collection";
  const libraryName = (id: string) =>
    snapshot?.libraries.find((entry) => entry.id === id)?.name ?? "the library";
  const here = viewLibrary(view, collections);
  const library = () => window.latexdo.library;

  /** Puts items back in the folders they are in now. */
  const restoreFolders = (ids: string[]): Undo => {
    const before = items
      .filter((item) => ids.includes(item.id))
      .flatMap((item): ItemMove[] =>
        item.collections.length
          ? item.collections.map((to) => ({ ids: [item.id], to }))
          : [{ ids: [item.id], to: null, libraryId: item.libraryId }],
      );
    return () => library().fileItems(before, "all");
  };

  const moveItems = (
    ids: string[],
    to: string | null,
    copy = false,
    libraryId = to ? viewLibrary({ kind: "collection", id: to }, collections) : here,
  ) => {
    if (!ids.length) return;
    const crossing = libraryId !== here;
    const undo = restoreFolders(ids);
    const what = `${ids.length} ${ids.length === 1 ? "item" : "items"}`;
    // Out of the open folder; from the whole library, only into the new one.
    const from =
      to === null || crossing
        ? "all"
        : !copy && view.kind === "collection"
          ? view.id
          : null;
    const work = async () => {
      if (view.kind === "trash") await library().trash(ids, false);
      await library().fileItems([{ ids, to, libraryId }], from);
      report(
        crossing
          ? `Moved ${what} to ${[libraryName(libraryId), to && nameOf(to)].filter(Boolean).join(" / ")}.`
          : to === null
            ? `Took ${what} out of all collections.`
            : `${from ? "Moved" : "Added"} ${what} to ${nameOf(to)}.`,
        async () => {
          await undo();
          if (view.kind === "trash") await library().trash(ids);
        },
      );
    };
    run(work());
  };

  const trashItems = (ids: string[]) =>
    run(
      library()
        .trash(ids)
        .then(() =>
          report(
            `Moved ${ids.length} ${ids.length === 1 ? "item" : "items"} to the trash.`,
            () => library().trash(ids, false),
          ),
        ),
    );

  const moveFolder = (id: string, parentId: string | null, libraryId: string) => {
    const before = collections.find((folder) => folder.id === id);
    if (!before) return;
    const crossing = before.libraryId !== libraryId;
    if (before.parentId === parentId && !crossing) return;
    const inside = descendants(collections, id);
    const undoItems = restoreFolders(
      items
        .filter((item) => item.collections.some((entry) => inside.has(entry)))
        .map((item) => item.id),
    );
    run(
      library()
        .moveCollection(id, parentId, libraryId)
        .then(() =>
          report(
            `Moved ${nameOf(id)} ${
              parentId
                ? `into ${nameOf(parentId)}`
                : crossing
                  ? `to ${libraryName(libraryId)}`
                  : "to the top level"
            }.`,
            async () => {
              await library().moveCollection(id, before.parentId, before.libraryId);
              // Items also filed elsewhere had left those collections.
              if (crossing) await undoItems();
            },
          ),
        ),
    );
  };

  const accepts = (target: View, event: DragEvent, place: string): boolean => {
    const types = [...event.dataTransfer.types];
    // The page itself takes what comes from outside: files and links.
    if (
      place === "page" &&
      (types.includes(folderDragType) ||
        types.includes(itemsDragType) ||
        !(types.includes("Files") || types.includes("text/uri-list")))
    )
      return false;
    if (types.includes(folderDragType)) {
      const dragged = folderRef.current;
      if (target.kind === "all") return true;
      return (
        target.kind === "collection" &&
        !(dragged && descendants(collections, dragged).has(target.id))
      );
    }
    if (types.includes(itemsDragType)) {
      const same = viewLibrary(target, collections) === here;
      if (target.kind === "duplicates" || target.kind === "graph") return false;
      if (target.kind === "all") return view.kind === "trash" || !same;
      return target.kind !== "trash" || (view.kind !== "trash" && same);
    }
    return (
      target.kind !== "trash" &&
      target.kind !== "duplicates" &&
      target.kind !== "graph" &&
      (types.includes("Files") ||
        types.includes("text/uri-list") ||
        types.includes("text/plain"))
    );
  };

  const drop = (target: View, event: DragEvent) => {
    const folderId = target.kind === "collection" ? target.id : null;
    const libraryId = viewLibrary(target, collections);
    const data = event.dataTransfer;
    const folder = data.getData(folderDragType);
    if (folder) return moveFolder(folder, folderId, libraryId);
    const dragged = data.getData(itemsDragType);
    if (dragged) {
      const ids = JSON.parse(dragged) as string[];
      if (target.kind === "trash") trashItems(ids);
      else if (target.kind === "all" && libraryId === here)
        run(
          library()
            .trash(ids, false)
            .then(() => report("Restored from the trash.")),
        );
      else moveItems(ids, folderId, copying(event), libraryId);
      return;
    }
    const text = (data.getData("text/uri-list") || data.getData("text/plain")).trim();
    const pdfs = [...(data.files ?? [])].filter((file) => /\.pdf$/i.test(file.name));
    if (pdfs.length) onFiles(pdfs, folderId, libraryId);
    else if (isPastedReference(text)) onAdd(text, folderId, libraryId);
    else report("Drop PDFs, a DOI or a link to an article to add them.");
  };

  return {
    moveItems,
    trashItems,
    moveFolder,
    /** `place` tells apart two targets for the same folder. */
    target: (
      target: View,
      place = "side",
    ): HTMLAttributes<HTMLElement> & {
      "data-drop"?: true;
    } => {
      const key = `${place}:${target.kind}:${target.kind === "collection" ? target.id : ""}`;
      return {
        "data-drop": over === key || undefined,
        onDragOver: (event) => {
          if (!accepts(target, event, place)) return;
          event.preventDefault();
          event.stopPropagation();
          const internal = [...event.dataTransfer.types].some(
            (type) => type === itemsDragType || type === folderDragType,
          );
          event.dataTransfer.dropEffect = !internal || copying(event) ? "copy" : "move";
          if (over !== key) setOver(key);
        },
        onDragLeave: () => setOver((current) => (current === key ? null : current)),
        onDrop: (event) => {
          setOver(null);
          if (!accepts(target, event, place)) return;
          event.preventDefault();
          event.stopPropagation();
          drop(target, event);
        },
      };
    },
    folderSource: (id: string): HTMLAttributes<HTMLElement> => ({
      draggable: true,
      onDragStart: (event) => {
        folderRef.current = id;
        event.dataTransfer.setData(folderDragType, id);
        event.dataTransfer.effectAllowed = "move";
      },
      onDragEnd: () => {
        folderRef.current = null;
        setOver(null);
      },
    }),
  };
}

export type LibraryDrag = ReturnType<typeof useLibraryDrag>;
