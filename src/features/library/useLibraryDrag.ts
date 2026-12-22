/*
 * Moving things around the library: items and folders dragged onto a folder,
 * "My library", "Unfiled" or the trash. Every move can be undone.
 */
import { useRef, useState, type DragEvent, type HTMLAttributes } from "react";
import type { ItemMove, LibrarySnapshot } from "../../../electron/library/types";
import { isPastedReference } from "./citeFromLibrary";
import { descendants, folderDragType, itemsDragType, type View } from "./view";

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
}: {
  snapshot: LibrarySnapshot | null;
  view: View;
  run: (work: Promise<unknown>) => void;
  report: Report;
  /** A link or DOI dropped from another app. */
  onAdd: (text: string, folderId: string | null) => void;
}) {
  const [over, setOver] = useState<string | null>(null);
  // The folder being dragged: its data cannot be read until it is dropped.
  const folderRef = useRef<string | null>(null);
  const items = snapshot?.items ?? [];
  const collections = snapshot?.collections ?? [];
  const nameOf = (id: string) =>
    collections.find((folder) => folder.id === id)?.name ?? "the folder";
  const library = () => window.latexdo.library;

  /** Puts items back in the folders they are in now. */
  const restoreFolders = (ids: string[]): Undo => {
    const before = items
      .filter((item) => ids.includes(item.id))
      .flatMap((item): ItemMove[] =>
        item.collections.length
          ? item.collections.map((to) => ({ ids: [item.id], to }))
          : [{ ids: [item.id], to: null }],
      );
    return () => library().fileItems(before, "all");
  };

  const moveItems = (ids: string[], to: string | null, copy = false) => {
    if (!ids.length) return;
    const undo = restoreFolders(ids);
    const what = `${ids.length} ${ids.length === 1 ? "item" : "items"}`;
    // Out of the open folder; from the whole library, only into the new one.
    const from =
      to === null ? "all" : !copy && view.kind === "collection" ? view.id : null;
    const work = async () => {
      if (view.kind === "trash") await library().trash(ids, false);
      await library().fileItems([{ ids, to }], from);
      report(
        to === null
          ? `Took ${what} out of all folders.`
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

  const moveFolder = (id: string, parentId: string | null) => {
    const before = collections.find((folder) => folder.id === id)?.parentId ?? null;
    if (before === parentId) return;
    run(
      library()
        .moveCollection(id, parentId)
        .then(() =>
          report(
            `Moved ${nameOf(id)} ${parentId ? `into ${nameOf(parentId)}` : "to the top level"}.`,
            () => library().moveCollection(id, before),
          ),
        ),
    );
  };

  const accepts = (target: View, event: DragEvent): boolean => {
    const types = [...event.dataTransfer.types];
    if (types.includes(folderDragType)) {
      const dragged = folderRef.current;
      if (target.kind === "all") return true;
      return (
        target.kind === "collection" &&
        !(dragged && descendants(collections, dragged).has(target.id))
      );
    }
    if (types.includes(itemsDragType)) {
      if (target.kind === "all") return view.kind === "trash";
      return target.kind !== "trash" || view.kind !== "trash";
    }
    return (
      target.kind !== "trash" &&
      (types.includes("text/uri-list") || types.includes("text/plain"))
    );
  };

  const drop = (target: View, event: DragEvent) => {
    const folderId = target.kind === "collection" ? target.id : null;
    const data = event.dataTransfer;
    const folder = data.getData(folderDragType);
    if (folder) return moveFolder(folder, folderId);
    const dragged = data.getData(itemsDragType);
    if (dragged) {
      const ids = JSON.parse(dragged) as string[];
      if (target.kind === "trash") trashItems(ids);
      else if (target.kind === "all")
        run(
          library()
            .trash(ids, false)
            .then(() => report("Restored from the trash.")),
        );
      else moveItems(ids, folderId, copying(event));
      return;
    }
    const text = (data.getData("text/uri-list") || data.getData("text/plain")).trim();
    if (isPastedReference(text)) onAdd(text, folderId);
    else report("Drop a DOI or a link to an article to add it.");
  };

  return {
    moveItems,
    trashItems,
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
          if (!accepts(target, event)) return;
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
          if (!accepts(target, event)) return;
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
