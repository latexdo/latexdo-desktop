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
import { LibraryStore } from "./store.js";
import {
  creatorRoles,
  editableFields,
  sourceKinds,
  type Creator,
  type ExportFormat,
  type ItemChanges,
  type LibrarySettingsState,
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
  const settingsState = (): LibrarySettingsState => ({
    settings: settings.current,
    storagePath: store.storagePath,
    libraryPath: store.libraryPath,
  });

  handle("library:snapshot", () => store.snapshot());
  handle("library:add", (text, collection) =>
    library.add(
      shortText("library:add", text, 100_000),
      optionalId("library:add", collection),
      // The PDF search asks several sites and can take many seconds; its link
      // appears on the item when it is found.
      false,
    ),
  );
  handle("library:source-list", (text, kind) => {
    const channel = "library:source-list";
    if (!sourceKinds.includes(kind as SourceKind)) invalid(channel);
    return library.sources.list(shortText(channel, text, 2000), kind as SourceKind);
  });
  handle("library:source-add", (listing, indexes, collection) => {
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
    );
  });
  handle("library:create", async (collection) => {
    const item = await store.add(
      { title: "Untitled", type: "article-journal", source: "manual" },
      optionalId("library:create", collection),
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

  handle("library:collection-create", (name, parent) =>
    store.createCollection(
      shortText("library:collection-create", name, 200),
      optionalId("library:collection-create", parent),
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

  handle("library:collection-move", (collection, parent) =>
    store.moveCollection(
      id("library:collection-move", collection),
      optionalId("library:collection-move", parent),
    ),
  );
  handle("library:items-file", (moves, from) => {
    const channel = "library:items-file";
    if (!Array.isArray(moves) || moves.length > 10_000) invalid(channel);
    return store.fileItems(
      moves.map((move: unknown) => {
        if (!move || typeof move !== "object") invalid(channel);
        const { ids: items, to } = move as Record<string, unknown>;
        return { ids: ids(channel, items), to: optionalId(channel, to) };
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
  // Files come from the system's file dialog, or from a drop (the preload
  // reads the dropped file's path).
  handle("library:pdf-attach", async (item, kind, paths) => {
    const channel = "library:pdf-attach";
    const target = id(channel, item);
    if (kind !== "stored" && kind !== "file") invalid(channel);
    let files: string[];
    if (paths === null || paths === undefined) {
      files =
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
      if (!Array.isArray(paths) || paths.length > 50) invalid(channel);
      files = paths.map((entry) => {
        const file = shortText(channel, entry, 4096);
        return path.isAbsolute(file) ? file : invalid(channel);
      });
    }
    for (const file of files) await store.addFile(target, file, kind);
    return files.length;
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
  handle("library:export-file", async (items, format) => {
    const chosen = exportFormat("library:export-file", format);
    const text = library.export(
      items === null ? null : ids("library:export-file", items),
      chosen,
    );
    const extension = exportExtensions[chosen];
    const file = await deps.chooseSaveFile({
      title: "Export references",
      defaultPath: path.join(deps.documentsPath(), `references.${extension}`),
      filters: [{ name: extension.toUpperCase(), extensions: [extension] }],
    });
    if (file) await writeFile(file, text, "utf8");
    return file;
  });
  handle("library:import-file", async (collection) => {
    const target = optionalId("library:import-file", collection);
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
    return library.import(await readFile(files[0], "utf8"), target);
  });
  handle("library:import-text", (text, collection) =>
    library.import(
      shortText("library:import-text", text, maxImportBytes),
      optionalId("library:import-text", collection),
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
