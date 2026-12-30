/*
 * The window's side of the reference library. Every input is checked here: the
 * window is untrusted input like any other. The library is read the first time
 * it is asked for, so a damaged file never keeps LatexDo from starting.
 */
import { readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import type { OpenDialogOptions, SaveDialogOptions } from "electron";
import { ipcMain } from "../trustedIpc.js";
import { Http, webUrl, type Fetch } from "./http.js";
import { Library } from "./library.js";
import { SettingsStore } from "./settings.js";
import { LibraryStore, safeFileName } from "./store.js";
import {
  creatorRoles,
  editableFields,
  sourceKinds,
  type CommentFormat,
  type Creator,
  type ExportFormat,
  type ExportLayout,
  type ItemChanges,
  type LibrarySettingsState,
  type PdfFacts,
  type SourceKind,
} from "./types.js";

export const libraryChangedChannel = "library:changed";

export interface LibraryIpcDeps {
  /** A folder of its own: library.json, settings.json and storage/. */
  directory: string;
  appVersion: string;
  documentsPath: () => string;
  /** Null when the person cancels. */
  chooseFiles: (options: OpenDialogOptions) => Promise<string[] | null>;
  chooseSaveFile: (options: SaveDialogOptions) => Promise<string | null>;
  openExternal: (url: string) => Promise<void>;
  /** Resolves to an error message, or "" (Electron's shell.openPath). */
  openPath: (file: string) => Promise<string>;
  showInFolder: (file: string) => void;
  onChange: () => void;
  fetch?: Fetch;
}

const maxImportBytes = 50 * 1024 * 1024;

function invalid(channel: string): never {
  throw new Error(`Invalid IPC input for ${channel}.`);
}

function id(channel: string, value: unknown): string {
  if (typeof value !== "string" || !/^[A-Z0-9]{8}$/.test(value)) invalid(channel);
  return value;
}

function ids(channel: string, value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 100_000) invalid(channel);
  return value.map((entry) => id(channel, entry));
}

function optionalId(channel: string, value: unknown): string | null {
  return value === null || value === undefined ? null : id(channel, value);
}

/** The library something goes to; the main one when none is named. */
function libraryOf(channel: string, value: unknown): string | undefined {
  return optionalId(channel, value) ?? undefined;
}

function record(channel: string, value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid(channel);
  return value as Record<string, unknown>;
}

function files(channel: string, value: unknown, max: number): string[] {
  if (!Array.isArray(value) || value.length > max) invalid(channel);
  return value.map((entry) => {
    const file = shortText(channel, entry, 4096);
    return path.isAbsolute(file) ? file : invalid(channel);
  });
}

function commentFormat(channel: string, value: unknown): CommentFormat {
  return value === "markdown" || value === "text" ? value : invalid(channel);
}

function shortText(channel: string, value: unknown, max: number): string {
  if (typeof value !== "string" || value.length > max) invalid(channel);
  return value;
}

const exportExtensions: Record<ExportFormat, string> = {
  bibtex: "bib",
  biblatex: "bib",
  "csl-json": "json",
  ris: "ris",
};

const exportLayouts: readonly ExportLayout[] = ["merged", "files", "folders"];

function exportFormat(channel: string, value: unknown): ExportFormat {
  if (typeof value !== "string" || !Object.hasOwn(exportExtensions, value))
    invalid(channel);
  return value as ExportFormat;
}

function textList(channel: string, value: unknown): string[] {
  if (
    !Array.isArray(value) ||
    value.length > 500 ||
    value.some((entry) => typeof entry !== "string" || entry.length > 200)
  )
    invalid(channel);
  return value as string[];
}

function itemChanges(channel: string, value: unknown): ItemChanges {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid(channel);
  const record = value as Record<string, unknown>;
  const changes: ItemChanges = {};
  for (const field of editableFields) {
    if (record[field] === undefined) continue;
    (changes as Record<string, string>)[field] = shortText(
      channel,
      record[field],
      20_000,
    );
  }
  if (record.creators !== undefined) {
    if (!Array.isArray(record.creators) || record.creators.length > 1000)
      invalid(channel);
    changes.creators = record.creators.map((entry): Creator => {
      if (!entry || typeof entry !== "object") invalid(channel);
      const creator = entry as Record<string, unknown>;
      if (!creatorRoles.includes(creator.role as Creator["role"])) invalid(channel);
      return {
        role: creator.role as Creator["role"],
        family: typeof creator.family === "string" ? creator.family : "",
        given: typeof creator.given === "string" ? creator.given : "",
        ...(typeof creator.literal === "string" && creator.literal
          ? { literal: creator.literal }
          : {}),
      };
    });
  }
  if (record.tags !== undefined) changes.tags = textList(channel, record.tags);
  if (record.collections !== undefined)
    changes.collections = textList(channel, record.collections);
  return changes;
}

export function registerLibraryIpc(deps: LibraryIpcDeps): void {
  const settings = new SettingsStore(deps.directory);
  const store = new LibraryStore({
    directory: deps.directory,
    citationKeyPattern: () => settings.current.citationKeyPattern,
  });
  store.onChange(deps.onChange);
  const library = new Library({
    store,
    // A plain product name: no personal details travel with requests.
    http: new Http({
      userAgent: `LatexDo/${deps.appVersion} (+https://latexdo.org)`,
      fetch: deps.fetch,
    }),
    settings: () => settings.current,
  });

  let loading: Promise<void> | null = null;
  const ready = () => {
    loading ??= settings
      .load()
      .then(() => store.load())
      .catch((error: unknown) => {
        // Nothing is written over a library that could not be read; the next
        // request tries again.
        loading = null;
        throw error;
      });
    return loading;
  };
  const handle = (channel: string, run: (...args: unknown[]) => unknown) => {
    ipcMain.handle(channel, async (_event, ...args: unknown[]) => {
      await ready();
      return run(...args);
    });
  };
  const save = async (title: string, text: string, extension: string, name: string) => {
    const file = await deps.chooseSaveFile({
      title,
      defaultPath: path.join(
        deps.documentsPath(),
        safeFileName(`${name || "references"}.${extension}`),
      ),
      filters: [{ name: extension.toUpperCase(), extensions: [extension] }],
    });
    if (file) await writeFile(file, text, "utf8");
    return file;
  };
  const settingsState = (): LibrarySettingsState => ({
    settings: settings.current,
    storagePath: store.storagePath,
    libraryPath: store.libraryPath,
  });

  handle("library:snapshot", () => store.snapshot());
  handle("library:add", (text, collection, target) =>
    library.add(
      shortText("library:add", text, 100_000),
      optionalId("library:add", collection),
      // The PDF search asks several sites and can take many seconds; its link
      // appears on the item when it is found.
      false,
      libraryOf("library:add", target),
    ),
  );
  handle("library:authors-find", (name) =>
    library.sources.authors(shortText("library:authors-find", name, 200)),
  );
  handle("library:source-list", (text, kind, target) => {
    const channel = "library:source-list";
    if (!sourceKinds.includes(kind as SourceKind)) invalid(channel);
    return library.sources.list(
      shortText(channel, text, 2000),
      kind as SourceKind,
      libraryOf(channel, target),
    );
  });
  handle("library:source-add", (listing, indexes, collection, target) => {
    const channel = "library:source-add";
    if (
      !Array.isArray(indexes) ||
      indexes.length > 10_000 ||
      !indexes.every((index) => Number.isInteger(index) && index >= 0)
    )
      invalid(channel);
    return library.sources.add(
      id(channel, listing),
      indexes as number[],
      optionalId(channel, collection),
      libraryOf(channel, target),
    );
  });
  handle("library:create", async (collection, target) => {
    const item = await store.add(
      { title: "Untitled", type: "article-journal", source: "manual" },
      optionalId("library:create", collection),
      libraryOf("library:create", target),
    );
    return item.id;
  });
  handle("library:update", (item, changes) =>
    store.update(id("library:update", item), itemChanges("library:update", changes)),
  );
  handle("library:regenerate-key", (item) =>
    store.regenerateCitationKey(id("library:regenerate-key", item)),
  );
  handle("library:trash", (items, deleted) =>
    store.setDeleted(ids("library:trash", items), deleted !== false),
  );
  handle("library:empty-trash", (items) =>
    store.emptyTrash(items === null ? undefined : ids("library:empty-trash", items)),
  );

  handle("library:library-create", (name) =>
    store.createLibrary(shortText("library:library-create", name, 200)),
  );
  handle("library:library-rename", (target, name) =>
    store.renameLibrary(
      id("library:library-rename", target),
      shortText("library:library-rename", name, 200),
    ),
  );
  handle("library:library-delete", (target) =>
    store.deleteLibrary(id("library:library-delete", target)),
  );
  handle("library:items-merge", (keep, items) =>
    store.mergeItems(
      id("library:items-merge", keep),
      ids("library:items-merge", items),
    ),
  );

  handle("library:reading-save", (item, attachment, reading) => {
    const channel = "library:reading-save";
    const { page, offset, pages, seen, body } = record(channel, reading);
    // The store checks every number.
    return store.saveReading(id(channel, item), id(channel, attachment), {
      page: page as number,
      offset: offset as number,
      pages: pages as number,
      seen: seen as number[],
      body: body as number | undefined,
    });
  });
  handle("library:finished", (items, finished) =>
    store.setFinished(ids("library:finished", items), finished === true),
  );
  handle("library:annotation-save", (item, annotation) =>
    store.saveAnnotation(
      id("library:annotation-save", item),
      record("library:annotation-save", annotation),
    ),
  );
  handle("library:annotation-delete", (item, annotation) =>
    store.deleteAnnotation(
      id("library:annotation-delete", item),
      id("library:annotation-delete", annotation),
    ),
  );
  handle("library:comments-text", (items, format) =>
    library.exportComments(
      ids("library:comments-text", items),
      commentFormat("library:comments-text", format),
    ),
  );
  handle("library:comments-file", async (items, format, name) => {
    const channel = "library:comments-file";
    const chosen = commentFormat(channel, format);
    const text = library.exportComments(ids(channel, items), chosen);
    const extension = chosen === "markdown" ? "md" : "txt";
    return save("Export comments", text, extension, shortText(channel, name, 300));
  });

  handle("library:collection-create", (name, parent, target) =>
    store.createCollection(
      shortText("library:collection-create", name, 200),
      optionalId("library:collection-create", parent),
      libraryOf("library:collection-create", target),
    ),
  );
  handle("library:collection-rename", (collection, name) =>
    store.renameCollection(
      id("library:collection-rename", collection),
      shortText("library:collection-rename", name, 200),
    ),
  );
  handle("library:collection-delete", (collection) =>
    store.deleteCollection(id("library:collection-delete", collection)),
  );
  handle("library:collection-add", (items, collection) =>
    store.addToCollection(
      ids("library:collection-add", items),
      id("library:collection-add", collection),
    ),
  );
  handle("library:collection-remove", (items, collection) =>
    store.removeFromCollection(
      ids("library:collection-remove", items),
      id("library:collection-remove", collection),
    ),
  );

  handle("library:collection-move", (collection, parent, target) =>
    store.moveCollection(
      id("library:collection-move", collection),
      optionalId("library:collection-move", parent),
      libraryOf("library:collection-move", target),
    ),
  );
  handle("library:items-file", (moves, from) => {
    const channel = "library:items-file";
    if (!Array.isArray(moves) || moves.length > 10_000) invalid(channel);
    return store.fileItems(
      moves.map((move: unknown) => {
        const { ids: items, to, libraryId } = record(channel, move);
        return {
          ids: ids(channel, items),
          to: optionalId(channel, to),
          libraryId: libraryOf(channel, libraryId),
        };
      }),
      from === "all" ? from : optionalId(channel, from),
    );
  });

  handle("library:pdf-find", (item) => library.findPdf(id("library:pdf-find", item)));
  handle("library:pdf-keep", (item, attachment) =>
    library.keepCopy(id("library:pdf-keep", item), id("library:pdf-keep", attachment)),
  );
  handle("library:pdf-link", (item, url) =>
    library.addLink(
      id("library:pdf-link", item),
      shortText("library:pdf-link", url, 4096),
    ),
  );
  handle("library:pdf-read", (item, attachment) =>
    library.readPdf(id("library:pdf-read", item), id("library:pdf-read", attachment)),
  );
  handle("library:pdf-match", (item, facts) => {
    const channel = "library:pdf-match";
    const { titles, text } = record(channel, facts);
    return library.matchOnline(id(channel, item), {
      titles: textList(channel, titles),
      text: shortText(channel, text, 20_000),
    } satisfies PdfFacts);
  });
  handle("library:pdf-write-info", (item, attachment) =>
    library.writePdfInfo(
      id("library:pdf-write-info", item),
      id("library:pdf-write-info", attachment),
    ),
  );
  handle("library:pdf-import", async (paths, collection, target) => {
    const channel = "library:pdf-import";
    const place = optionalId(channel, collection);
    const into = libraryOf(channel, target);
    const chosen =
      paths === null || paths === undefined
        ? await deps.chooseFiles({
            title: "Add PDFs to your library",
            properties: ["openFile", "multiSelections"],
            filters: [{ name: "PDF", extensions: ["pdf"] }],
          })
        : files(channel, paths, 500);
    return library.importPdfs(chosen ?? [], place, into);
  });
  // Files come from the system's file dialog, or from a drop (the preload
  // reads the dropped file's path).
  handle("library:pdf-attach", async (item, kind, paths) => {
    const channel = "library:pdf-attach";
    const target = id(channel, item);
    if (kind !== "stored" && kind !== "file") invalid(channel);
    let chosen: string[];
    if (paths === null || paths === undefined) {
      chosen =
        (await deps.chooseFiles({
          title:
            kind === "stored"
              ? "Add a copy of a PDF to your library"
              : "Link to a PDF on this computer",
          properties: ["openFile", "multiSelections"],
          filters: [
            { name: "PDF", extensions: ["pdf"] },
            { name: "All files", extensions: ["*"] },
          ],
        })) ?? [];
    } else {
      chosen = files(channel, paths, 50);
    }
    for (const file of chosen) await store.addFile(target, file, kind);
    return chosen.length;
  });
  handle("library:pdf-remove", (item, attachment) =>
    store.removeAttachment(
      id("library:pdf-remove", item),
      id("library:pdf-remove", attachment),
    ),
  );
  handle("library:pdf-open", async (item, attachmentId) => {
    const itemId = id("library:pdf-open", item);
    const attachment = store.attachment(itemId, id("library:pdf-open", attachmentId));
    if (!attachment) throw new Error("That attachment is gone.");
    if (attachment.kind === "link") {
      const url = webUrl(attachment.url);
      if (!url) throw new Error("That link cannot be opened.");
      await deps.openExternal(url);
      return;
    }
    const file = store.filePath(itemId, attachment.id);
    if (!file) throw new Error("That file cannot be opened.");
    if (!(await stat(file).catch(() => null)))
      throw new Error(`The file is missing: ${file}`);
    const failure = await deps.openPath(file);
    if (failure) throw new Error(failure);
  });
  handle("library:pdf-reveal", (item, attachment) => {
    const file = store.filePath(
      id("library:pdf-reveal", item),
      id("library:pdf-reveal", attachment),
    );
    if (file) deps.showInFolder(file);
  });

  handle("library:export-text", (items, format) =>
    library.export(
      items === null ? null : ids("library:export-text", items),
      exportFormat("library:export-text", format),
    ),
  );
  handle("library:export-file", async (items, format, name) => {
    const chosen = exportFormat("library:export-file", format);
    const text = library.export(
      items === null ? null : ids("library:export-file", items),
      chosen,
    );
    return save(
      "Export references",
      text,
      exportExtensions[chosen],
      name === undefined ? "references" : shortText("library:export-file", name, 300),
    );
  });
  handle("library:export-folder", async (items, options, name) => {
    const channel = "library:export-folder";
    const wanted = ids(channel, items);
    const { format, layout, pdfs, comments } = record(channel, options);
    const chosen = exportFormat(channel, format);
    if (!exportLayouts.includes(layout as ExportLayout)) invalid(channel);
    const folderName = shortText(channel, name, 300);
    const places = await deps.chooseFiles({
      title: "Export to a new folder in",
      buttonLabel: "Export here",
      defaultPath: deps.documentsPath(),
      properties: ["openDirectory", "createDirectory"],
    });
    if (!places?.[0]) return null;
    const done = await library.exportFolder(
      wanted,
      {
        format: chosen,
        layout: layout as ExportLayout,
        pdfs: pdfs === true,
        comments: comments === true,
      },
      exportExtensions[chosen],
      places[0],
      folderName,
    );
    deps.showInFolder(done.folder);
    return done;
  });
  handle("library:import-file", async (collection, into) => {
    const target = optionalId("library:import-file", collection);
    const destination = libraryOf("library:import-file", into);
    const files = await deps.chooseFiles({
      title: "Import references",
      properties: ["openFile"],
      filters: [
        {
          name: "BibTeX, CSL-JSON or a LatexDo library",
          extensions: ["bib", "bibtex", "json"],
        },
      ],
    });
    if (!files?.[0]) return null;
    if ((await stat(files[0])).size > maxImportBytes)
      throw new Error("That file is larger than 50 MB.");
    return library.import(await readFile(files[0], "utf8"), target, destination);
  });
  handle("library:import-text", (text, collection, target) =>
    library.import(
      shortText("library:import-text", text, maxImportBytes),
      optionalId("library:import-text", collection),
      libraryOf("library:import-text", target),
    ),
  );

  handle("library:settings-get", settingsState);
  handle("library:settings-save", async (value) => {
    await settings.save(value);
    return settingsState();
  });
  handle("library:open-folder", async () => {
    const failure = await deps.openPath(deps.directory);
    if (failure) throw new Error(failure);
  });
}
