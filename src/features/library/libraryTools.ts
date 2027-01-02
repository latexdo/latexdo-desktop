/*
 * What the AI assistant can do in the person's reference library: look around,
 * search for papers online, add them, and keep everything in folders. Folders
 * are named by path ("Thesis/Methods"), items by citation key.
 *
 * Adding never touches what is there, so it does not ask first. Everything that
 * changes existing items or folders shows its plan for approval, and nothing
 * here deletes for good: items only ever go to the library's trash.
 */
import type {
  AddOutcome,
  Collection,
  Item,
  ItemMove,
} from "../../../electron/library/types";
import { mainLibraryId, sourceKinds } from "../../../electron/library/types";
import type { LatexDoApi } from "../../../electron/preload.cjs";
import type { ToolResult, ToolSchema } from "../ai/aiTypes";
import type { ScholarlyPaper } from "../scholarly/scholarlyTypes";
import { cleanDoi } from "../../../electron/library/identifiers";
import { normalizedTitle } from "../../../electron/library/text";
import { creatorSummary, folderPath, progressOf, visibleItems, year } from "./view";

export interface LibraryAccess {
  api: Pick<
    LatexDoApi["library"],
    | "snapshot"
    | "add"
    | "listSource"
    | "addFromSource"
    | "update"
    | "trash"
    | "createLibrary"
    | "createCollection"
    | "renameCollection"
    | "moveCollection"
    | "deleteCollection"
    | "fileItems"
  >;
  searchOnline: (query: string) => Promise<ScholarlyPaper[]>;
  /** Writes items to the open paper's .bib; null when no paper is open. */
  addToPaper: ((items: Item[]) => Promise<string[] | null>) | null;
}

/** "1-3, 7" or "all" → places in a list. */
function pickNumbers(value: string, count: number): number[] {
  if (/^all$/i.test(value)) return Array.from({ length: count }, (_, index) => index);
  const picked = new Set<number>();
  for (const part of value.split(/[,\s]+(?![-–])/).filter(Boolean)) {
    const range = /^(\d+)(?:\s*[-–]\s*(\d+))?$/.exec(part);
    if (!range) throw new Error(`Write numbers as "1-12, 15" or "all". Got: ${part}`);
    const last = Math.min(Number(range[2] ?? range[1]), count);
    for (let number = Math.max(1, Number(range[1])); number <= last; number += 1)
      picked.add(number - 1);
  }
  if (!picked.size) throw new Error(`Choose numbers from 1 to ${count}.`);
  return [...picked];
}

const pageSize = 60;
const libraryParam = {
  type: "string",
  description:
    "Which of the user's libraries, by name. Leave out for the main one. list_library names them.",
} as const;
const keysParam = {
  type: "string",
  description: "Citation keys from list_library, separated by commas.",
} as const;

export const libraryToolSchemas: ToolSchema[] = [
  {
    name: "list_library",
    description:
      "Look into the user's personal reference library (shared by all their projects, separate from the paper's .bib): its folders (shown to the user as collections) and its items with their citation keys, tags and reading progress. Filter with query and folder. Shows 60 items at a time; use offset for more.",
    params: {
      query: {
        type: "string",
        description:
          "Words that must appear in the title, authors, tags, year or note.",
      },
      folder: {
        type: "string",
        description: 'Folder path such as "Thesis/Methods", or "Unfiled".',
      },
      reading: {
        type: "string",
        description:
          'Only items by reading progress: "reading" is started but not finished.',
        enum: ["to-read", "reading", "read"],
      },
      offset: { type: "integer", description: "Item offset, starting at 0." },
      library: libraryParam,
    },
    required: [],
  },
  {
    name: "find_papers",
    description:
      "Search Crossref and OpenAlex online for published papers on a topic, title or author. Returns real papers with their DOI and whether the library already has them. Use this to find papers; never invent a DOI.",
    params: {
      query: { type: "string", description: "Topic, title words or author." },
    },
    required: ["query"],
  },
  {
    name: "add_to_library",
    description:
      "Save papers in the user's library by DOI, arXiv ID, ISBN, PubMed ID or link; the details are looked up. Use only identifiers from find_papers or from the user. At most 50 at once.",
    params: {
      references: {
        type: "string",
        description: "Identifiers or links, one per line.",
      },
      folder: {
        type: "string",
        description: "Folder path to put them in; it is created when missing.",
      },
      library: libraryParam,
    },
    required: ["references"],
  },
  {
    name: "import_papers_from_source",
    description:
      "List all papers of an author (by name), an ORCID record, an arXiv author, topic or category, a HAL author page, a public Zotero group or a .bib link, and save them in the user's library. First call it without numbers to see the numbered list, then again with the numbers to save.",
    params: {
      source: {
        type: "string",
        description:
          "Author name (kind author; when several people have that name the answer lists them with a code to use instead), ORCID iD, topic words, arXiv query such as cat:cs.SE, or web address.",
      },
      kind: {
        type: "string",
        description: "What source is.",
        enum: [...sourceKinds],
      },
      numbers: {
        type: "string",
        description: 'Which papers to save, such as "1-12, 15", or "all".',
      },
      folder: {
        type: "string",
        description: "Folder path to put them in; it is created when missing.",
      },
      library: libraryParam,
    },
    required: ["source", "kind"],
  },
  {
    name: "create_library",
    description:
      "Create another library, separate from the user's others, with its own folders and trash. Use folders to sort within one library.",
    params: { name: { type: "string", description: "The library's name." } },
    required: ["name"],
  },
  {
    name: "create_library_folders",
    description:
      "Create folders inside a library. Existing ones are left as they are. When the user asks for a new library, use create_library instead.",
    params: {
      paths: {
        type: "string",
        description:
          'Folder paths, one per line. "Thesis/Methods" makes Methods inside Thesis.',
      },
      library: libraryParam,
    },
    required: ["paths"],
  },
  {
    name: "organize_library",
    description:
      "Sort library items into folders, many at once. Read the items with list_library first. Missing folders are created. Items leave the folders they were in unless keep_existing is true.",
    params: {
      plan: {
        type: "string",
        description:
          'One line per folder: "Folder/Subfolder: key1, key2". Use "Unfiled: key" to take items out of all folders.',
      },
      keep_existing: {
        type: "boolean",
        description: "Keep the items in their present folders as well.",
      },
      library: {
        type: "string",
        description:
          "The library the folders are in, by name; items of another library move there, and it is created when missing. Leave out for the main one.",
      },
    },
    required: ["plan"],
  },
  {
    name: "move_library_folder",
    description:
      "Rename a library folder or move it, with everything inside, to a new path.",
    params: {
      path: { type: "string", description: "The folder's present path." },
      new_path: {
        type: "string",
        description: 'Its new full path, for example "Archive/Old thesis".',
      },
      library: libraryParam,
    },
    required: ["path", "new_path"],
  },
  {
    name: "delete_library_folder",
    description:
      "Delete a library folder. Its items stay in the library and its subfolders move up a level.",
    params: {
      path: { type: "string", description: "The folder's path." },
      library: libraryParam,
    },
    required: ["path"],
  },
  {
    name: "edit_library_items",
    description: "Add or remove tags on library items, or add a line to their notes.",
    params: {
      keys: keysParam,
      add_tags: { type: "string", description: "Tags to add, separated by commas." },
      remove_tags: {
        type: "string",
        description: "Tags to remove, separated by commas.",
      },
      note: { type: "string", description: "Text added at the end of the note." },
    },
    required: ["keys"],
  },
  {
    name: "trash_library_items",
    description:
      "Move library items to the library's trash, where they can be restored.",
    params: { keys: keysParam },
    required: ["keys"],
  },
  {
    name: "add_library_items_to_paper",
    description:
      "Write library items to the open paper's .bib file and return the keys to cite them with. Then insert the citation with the paper's own citation command.",
    params: { keys: keysParam },
    required: ["keys"],
  },
];

const names = new Set(libraryToolSchemas.map((tool) => tool.name));
export const isLibraryTool = (name: string) => names.has(name);
/** Library tools that only read. */
export const isReadingLibraryTool = (name: string) =>
  name === "list_library" || name === "find_papers";

const normal = (path: string) =>
  path
    .split("/")
    .map((part) => part.trim())
    .filter(Boolean)
    .join("/")
    .toLowerCase();

const list = (value: unknown, separator: RegExp): string[] =>
  Array.isArray(value)
    ? [...new Set(value.flatMap((entry) => list(entry, separator)))]
    : typeof value === "string"
      ? [
          ...new Set(
            value
              .split(separator)
              .map((entry) => entry.trim())
              .filter(Boolean),
          ),
        ]
      : [];

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

function exactFolder(folders: Collection[], path: string): Collection | undefined {
  const wanted = normal(path);
  return folders.find((folder) => normal(folderPath(folders, folder.id)) === wanted);
}

/** By full path, or by its own name when only one folder has it. */
function requireFolder(folders: Collection[], path: string): Collection {
  const exact = exactFolder(folders, path);
  if (exact) return exact;
  const named = folders.filter((folder) => normal(folder.name) === normal(path));
  if (named.length === 1) return named[0];
  const known = folders.map((folder) => folderPath(folders, folder.id)).sort();
  throw new Error(
    `There is no folder "${path}". Folders: ${known.join(", ") || "none yet"}.`,
  );
}

function requireItems(items: Item[], keys: string[]): Item[] {
  if (!keys.length) throw new Error("Give at least one citation key.");
  const byKey = new Map(
    items.filter((item) => !item.deleted).map((item) => [item.citationKey, item]),
  );
  // A small model may write the title instead; only the whole title counts.
  const find = (key: string) => {
    const titled = [...byKey.values()].filter(
      (item) => normalizedTitle(item.title) === normalizedTitle(key),
    );
    return byKey.get(key) ?? (titled.length === 1 ? titled[0] : undefined);
  };
  const unknown = keys.filter((key) => !find(key));
  if (unknown.length) {
    const known = [...byKey.values()].slice(0, 30);
    throw new Error(
      `Not in the library: ${unknown.join(", ")}. Nothing was changed. ${
        known.length < byKey.size
          ? "Use the keys list_library returns, such as"
          : "Keys"
      }: ${known.map((item) => `${item.citationKey} (${item.title.slice(0, 80)})`).join("; ") || "none, the library is empty"}.`,
    );
  }
  return [...new Set(keys.map((key) => find(key)!))];
}

/**
 * An organize_library plan. Small models put it all on one line ("A: k1, k2,
 * B: k3"); it is read that way only when it makes no sense line by line.
 */
function readPlan(items: Item[], value: unknown): { path: string; items: Item[] }[] {
  const lines = list(value, /\r?\n/);
  const read = (steps: string[]) =>
    steps.map((line) => {
      const colon = line.indexOf(":");
      if (colon < 1)
        throw new Error(`Write each line as "Folder: key1, key2". Got: ${line}`);
      return {
        path: line.slice(0, colon).trim(),
        items: requireItems(items, list(line.slice(colon + 1), /,/)),
      };
    });
  try {
    return read(lines);
  } catch (error) {
    const steps: string[] = [];
    for (const part of lines.flatMap((line) => line.split(/[,;]/))) {
      if (part.includes(":") || !steps.length) steps.push(part.trim());
      else if (part.trim()) steps[steps.length - 1] += `, ${part.trim()}`;
    }
    if (steps.length <= lines.length) throw error;
    try {
      return read(steps);
    } catch {
      throw error;
    }
  }
}

const statuses = { "to-read": "new", reading: "reading", read: "finished" } as const;

const summaryItems = 40;

/**
 * The library in a few lines, for models on this computer: they are too small
 * to be relied on to list it first, and make up keys instead. Null when the
 * message is not about it.
 */
export async function librarySummaryFor(
  message: string,
  hasProject: boolean,
  library: LibraryAccess,
): Promise<string | null> {
  // With a project open, "paper" and "read" are mostly about the manuscript.
  const about = hasProject
    ? /\b(librar(?:y|ies)|collections?)\b/i
    : /\b(librar(?:y|ies)|collections?|folders?|papers?|articles?|surveys?|books?|references?|tags?|read(?:ing)?|trash|bin)\b/i;
  if (!about.test(message)) return null;
  const { items, collections, libraries } = await library.api.snapshot();
  const kept = items
    .filter((item) => !item.deleted)
    .sort((a, b) => b.addedAt.localeCompare(a.addedAt));
  const lines = kept.slice(0, summaryItems).map((item) => {
    const home = libraries.find((entry) => entry.id === item.libraryId);
    return [
      `${item.citationKey}: ${item.title.slice(0, 140)}`,
      [creatorSummary(item), year(item)].filter(Boolean).join(" "),
      libraries.length > 1 && home ? `library ${home.name}` : "",
      item.collections.map((id) => `folder ${folderPath(collections, id)}`).join(", "),
      item.tags.length ? `tags ${item.tags.slice(0, 8).join(", ")}` : "",
      readingSummary(item) ?? "not read yet",
    ]
      .filter(Boolean)
      .join(" | ");
  });
  return `<reference_library>
Libraries: ${libraries.map((entry) => `${entry.name}${entry.id === mainLibraryId ? " (main)" : ""}`).join(", ")}
Items as "citation key: title". Use these keys in the library tools.
${lines.join("\n") || "It is empty."}${
    kept.length > lines.length
      ? `\n… and ${kept.length - lines.length} more; use list_library for the rest.`
      : ""
  }
</reference_library>`;
}

/** The folder at a path, made with its parents when missing. */
async function ensureFolder(library: LibraryAccess, path: string, libraryId: string) {
  const collections = (await library.api.snapshot()).collections.filter(
    (folder) => folder.libraryId === libraryId,
  );
  const existing = exactFolder(collections, path);
  if (existing) return { id: existing.id, created: false };
  let parentId: string | null = null;
  const parts = path
    .split("/")
    .map((part) => part.trim())
    .filter(Boolean);
  if (!parts.length) throw new Error("A folder needs a name.");
  for (const [index, name] of parts.entries()) {
    const found = exactFolder(collections, parts.slice(0, index + 1).join("/"));
    parentId = found
      ? found.id
      : (await library.api.createCollection(name, parentId, libraryId)).id;
  }
  return { id: parentId!, created: true };
}

function readingSummary(item: Item): string | undefined {
  const { status, percent, page, pages } = progressOf(item);
  if (status === "new") return undefined;
  return status === "finished"
    ? "read"
    : `started, not finished: ${percent}% read, at page ${page} of ${pages}`;
}

const count = (value: number, noun: string) =>
  `${value} ${noun}${value === 1 ? "" : "s"}`;
const titles = (items: Item[]) =>
  items.map((item) => `${item.citationKey}: ${item.title}`).join("\n");

/**
 * Runs one library tool. `approve` shows what will change and resolves to
 * false when the person says no.
 */
export async function executeLibraryTool(
  name: string,
  args: Record<string, unknown>,
  library: LibraryAccess,
  approve: (title: string, plan: string) => Promise<boolean>,
): Promise<ToolResult> {
  const ok = (content: string): ToolResult => ({ ok: true, content });
  const declined = ok("The user declined this change. Nothing was changed.");
  const snapshot = await library.api.snapshot();
  const { items } = snapshot;
  const wanted = text(args.library);
  const chosenLibrary = wanted
    ? (snapshot.libraries.find(
        (entry) => entry.name.toLowerCase() === wanted.toLowerCase(),
      ) ??
      // What models call the main one, whatever its name is.
      (/^(?:the )?(?:main|default|my)(?: (?:main |reference )?library)?(?: \(.*\))?$/i.test(
        wanted,
      )
        ? snapshot.libraries.find((entry) => entry.id === mainLibraryId)
        : undefined))
    : snapshot.libraries.find((entry) => entry.id === mainLibraryId);
  // Moving items to a library that is not there yet makes it, once approved.
  const newLibrary = !chosenLibrary && name === "organize_library";
  if (!chosenLibrary && !newLibrary)
    throw new Error(
      `There is no library "${wanted}". Libraries: ${snapshot.libraries.map((entry) => entry.name).join(", ")}. To make a new one, call create_library first.`,
    );
  let libraryId = chosenLibrary?.id ?? "";
  const collections = snapshot.collections.filter(
    (folder) => folder.libraryId === libraryId,
  );

  switch (name) {
    case "list_library": {
      const folder = text(args.folder);
      const view =
        !folder ||
        (/^(?:my library|all(?: items| papers)?|\*|\/)$/i.test(folder) &&
          !exactFolder(collections, folder))
          ? ({ kind: "all", library: libraryId } as const)
          : /^unfiled$/i.test(folder) && !exactFolder(collections, folder)
            ? ({ kind: "unfiled", library: libraryId } as const)
            : ({
                kind: "collection",
                id: requireFolder(collections, folder).id,
              } as const);
      const found = visibleItems(
        items,
        collections,
        view,
        text(args.query),
        null,
        "added",
        statuses[args.reading as keyof typeof statuses] ?? null,
      );
      const offset =
        typeof args.offset === "number" && args.offset > 0
          ? Math.floor(args.offset)
          : 0;
      return ok(
        JSON.stringify({
          library: chosenLibrary!.name,
          otherLibraries:
            snapshot.libraries.length > 1
              ? snapshot.libraries
                  .filter((entry) => entry.id !== libraryId)
                  .map((entry) => entry.name)
              : undefined,
          folders: collections
            .map(({ id }) => ({
              path: folderPath(collections, id),
              items: visibleItems(
                items,
                collections,
                { kind: "collection", id },
                "",
                null,
                "added",
              ).length,
            }))
            .sort((a, b) => a.path.localeCompare(b.path)),
          totalItems: found.length,
          items: found.slice(offset, offset + pageSize).map((item) => ({
            key: item.citationKey,
            title: item.title,
            authors: creatorSummary(item),
            year: year(item),
            venue: item.containerTitle || undefined,
            doi: item.doi || undefined,
            folders: item.collections.map((id) => folderPath(collections, id)),
            tags: item.tags.length ? item.tags : undefined,
            note: item.note.slice(0, 200) || undefined,
            reading: readingSummary(item),
            comments: item.annotations.length || undefined,
          })),
          nextOffset: offset + pageSize < found.length ? offset + pageSize : null,
        }),
      );
    }

    case "find_papers": {
      const query = text(args.query).slice(0, 300);
      if (!query) throw new Error("Missing 'query'.");
      const papers = await library.searchOnline(query);
      if (!papers.length) return ok(`No paper was found for "${query}".`);
      const kept = items.filter((item) => !item.deleted);
      const byDoi = new Map(
        kept.filter((item) => item.doi).map((item) => [item.doi.toLowerCase(), item]),
      );
      const byTitle = new Map(kept.map((item) => [normalizedTitle(item.title), item]));
      return ok(
        JSON.stringify(
          papers.map((paper) => ({
            title: paper.title,
            authors: paper.authors.slice(0, 4),
            year: paper.year,
            venue: paper.venue,
            doi: paper.doi,
            url: paper.doi ? undefined : paper.url,
            citations: paper.citationCount,
            inLibrary: (
              byDoi.get(cleanDoi(paper.doi ?? "").toLowerCase()) ??
              byTitle.get(normalizedTitle(paper.title))
            )?.citationKey,
          })),
        ),
      );
    }

    case "add_to_library": {
      const references = text(args.references);
      if (!references) throw new Error("Missing 'references'.");
      const folder = text(args.folder);
      const outcomes = await library.api.add(references, null, libraryId);
      const ids = outcomes.flatMap(({ itemId }) => (itemId ? [itemId] : []));
      if (folder && ids.length) {
        const { id } = await ensureFolder(library, folder, libraryId);
        await library.api.fileItems([{ ids, to: id }], null);
      }
      const now = await library.api.snapshot();
      const line = (outcome: AddOutcome) => {
        const key = now.items.find((item) => item.id === outcome.itemId)?.citationKey;
        return outcome.status === "failed"
          ? `Not added: ${outcome.input}. ${outcome.error ?? ""}`.trim()
          : `${outcome.status === "added" ? "Added" : "Already in the library"}: ${key} (${outcome.title})`;
      };
      return {
        ok: ids.length > 0,
        content: [
          ...outcomes.map(line),
          ...(folder && ids.length ? [`In the folder ${folder}.`] : []),
        ].join("\n"),
      };
    }

    case "import_papers_from_source": {
      const source = text(args.source).slice(0, 2000);
      const kind = sourceKinds.find((entry) => entry === args.kind);
      if (!source || !kind) throw new Error("Missing 'source' or 'kind'.");
      const listing = await library.api.listSource(source, kind, libraryId);
      const numbers = text(args.numbers);
      if (!numbers) {
        const shown = listing.entries.slice(0, 200);
        return ok(
          [
            `${listing.name} (${listing.service}): ${listing.entries.length} of ${listing.total} papers.`,
            ...shown.map(
              (entry, index) =>
                `${index + 1}. ${entry.title} (${[entry.authors, entry.year].filter(Boolean).join(", ")})${entry.itemId ? " [in the library]" : ""}`,
            ),
            ...(shown.length < listing.entries.length
              ? [`…and more, up to number ${listing.entries.length}.`]
              : []),
            "Nothing is saved yet. Call again with numbers to save.",
          ].join("\n"),
        );
      }
      const indexes = pickNumbers(numbers, listing.entries.length);
      const folder = text(args.folder);
      const target = folder
        ? (await ensureFolder(library, folder, libraryId)).id
        : null;
      const result = await library.api.addFromSource(
        listing.id,
        indexes,
        target,
        libraryId,
      );
      return ok(
        `Added ${result.added} from ${listing.name}; ${result.duplicates} were already in the library.` +
          (folder ? ` In the folder ${folder}.` : ""),
      );
    }

    case "create_library": {
      const name = text(args.name);
      if (!name) throw new Error("Missing 'name'.");
      if (
        snapshot.libraries.some(
          (entry) => entry.name.toLowerCase() === name.toLowerCase(),
        )
      )
        return ok(`Already there: ${name}`);
      await library.api.createLibrary(name);
      return ok(`Created the library ${name}.`);
    }

    case "create_library_folders": {
      const paths = list(args.paths, /\r?\n/);
      if (!paths.length) throw new Error("Missing 'paths'.");
      const lines: string[] = [];
      for (const path of paths) {
        const { created } = await ensureFolder(library, path, libraryId);
        lines.push(`${created ? "Created" : "Already there"}: ${path}`);
      }
      return ok(lines.join("\n"));
    }

    case "organize_library": {
      const steps = readPlan(items, args.plan).map(({ path, items: own }) => ({
        path: /^unfiled$/i.test(path) && !exactFolder(collections, path) ? null : path,
        items: own,
      }));
      if (!steps.length) throw new Error("Missing 'plan'.");
      const keep = args.keep_existing === true;
      const plan = steps
        .map(({ path, items: own }) => {
          const heading =
            path === null
              ? "Out of all folders"
              : `${path}${exactFolder(collections, path) ? "" : " (new folder)"}`;
          return `${heading}\n${own.map((item) => `  ${item.title}`).join("\n")}`;
        })
        .join("\n");
      const total = new Set(steps.flatMap((step) => step.items)).size;
      if (
        !(await approve(
          newLibrary
            ? `Create the library ${wanted} and move ${count(total, "item")} there`
            : `${keep ? "Also file" : "Move"} ${count(total, "item")} in the library`,
          plan,
        ))
      )
        return declined;
      if (newLibrary) libraryId = (await library.api.createLibrary(wanted)).id;
      const moves: ItemMove[] = [];
      for (const { path, items: own } of steps)
        moves.push({
          ids: own.map((item) => item.id),
          to: path === null ? null : (await ensureFolder(library, path, libraryId)).id,
          // Leaving all folders is not leaving the library, unless one was named.
          ...(path === null && wanted ? { libraryId } : {}),
        });
      await library.api.fileItems(moves, keep ? null : "all");
      const planned = new Set(steps.flatMap((step) => step.items));
      const left = items.filter(
        (item) =>
          !item.deleted &&
          item.libraryId === libraryId &&
          !item.collections.length &&
          !planned.has(item),
      );
      return ok(
        `Done: ${count(total, "item")} filed. ${steps
          .map(({ path, items: own }) => `${path ?? "Unfiled"}: ${own.length}`)
          .join(", ")}.${
          left.length
            ? ` Still in no folder: ${left
                .slice(0, 30)
                .map((item) => item.citationKey)
                .join(", ")}${left.length > 30 ? ` and ${left.length - 30} more` : ""}.`
            : ""
        }`,
      );
    }

    case "move_library_folder": {
      const folder = requireFolder(collections, text(args.path));
      const from = folderPath(collections, folder.id);
      const parts = text(args.new_path)
        .split("/")
        .map((part) => part.trim())
        .filter(Boolean);
      const newName = parts.at(-1);
      if (!newName) throw new Error("Missing 'new_path'.");
      const to = parts.join("/");
      if (to === from)
        throw new Error(
          `${from} is already there, so nothing was moved. This tool moves folders; to move papers use organize_library.`,
        );
      const taken = exactFolder(collections, to);
      if (taken && taken.id !== folder.id)
        throw new Error(`There is already a folder ${to}.`);
      const parentPath = parts.slice(0, -1).join("/");
      if (`${normal(parentPath)}/`.startsWith(`${normal(from)}/`))
        throw new Error("A folder cannot be moved inside itself.");
      if (!(await approve("Move a library folder", `${from}\n→ ${to}`)))
        return declined;
      const parentId = parentPath
        ? (await ensureFolder(library, parentPath, libraryId)).id
        : null;
      if (parentId !== folder.parentId)
        await library.api.moveCollection(folder.id, parentId);
      if (newName !== folder.name)
        await library.api.renameCollection(folder.id, newName);
      return ok(`${from} is now ${to}.`);
    }

    case "delete_library_folder": {
      const folder = requireFolder(collections, text(args.path));
      const path = folderPath(collections, folder.id);
      if (
        !(await approve(
          "Delete a library folder",
          `${path}\nIts items stay in the library.`,
        ))
      )
        return declined;
      await library.api.deleteCollection(folder.id);
      return ok(`Deleted the folder ${path}. Its items are still in the library.`);
    }

    case "edit_library_items": {
      const chosen = requireItems(items, list(args.keys, /,/));
      const add = list(args.add_tags, /,/);
      const remove = new Set(
        list(args.remove_tags, /,/).map((tag) => tag.toLowerCase()),
      );
      const note = text(args.note);
      if (!add.length && !remove.size && !note)
        throw new Error("Give add_tags, remove_tags or note.");
      const plan = [
        add.length ? `Add tags: ${add.join(", ")}` : "",
        remove.size ? `Remove tags: ${[...remove].join(", ")}` : "",
        note ? `Add to the note: ${note}` : "",
        titles(chosen),
      ];
      if (
        !(await approve(
          `Edit ${count(chosen.length, "library item")}`,
          plan.filter(Boolean).join("\n"),
        ))
      )
        return declined;
      // As they are now: they may have been edited while this waited.
      const now = new Map(
        (await library.api.snapshot()).items.map((item) => [item.id, item]),
      );
      for (const { id } of chosen) {
        const item = now.get(id);
        if (!item) continue;
        await library.api.update(id, {
          tags: [
            ...new Set([
              ...item.tags.filter((tag) => !remove.has(tag.toLowerCase())),
              ...add,
            ]),
          ],
          ...(note ? { note: item.note ? `${item.note}\n${note}` : note } : {}),
        });
      }
      return ok(`Edited ${count(chosen.length, "item")}.`);
    }

    case "trash_library_items": {
      const chosen = requireItems(items, list(args.keys, /,/));
      if (
        !(await approve(
          `Move ${count(chosen.length, "library item")} to the trash`,
          titles(chosen),
        ))
      )
        return declined;
      await library.api.trash(chosen.map((item) => item.id));
      return ok(
        `Moved ${count(chosen.length, "item")} to the library's trash. They can be restored from there.`,
      );
    }

    case "add_library_items_to_paper": {
      const chosen = requireItems(items, list(args.keys, /,/));
      if (!library.addToPaper) throw new Error("No LatexDo project is open.");
      if (!(await approve("Add references to the paper's .bib", titles(chosen))))
        return declined;
      const keys = await library.addToPaper(chosen);
      if (!keys?.length)
        throw new Error("The references could not be added to this project.");
      return ok(
        `In the paper's bibliography. Cite with these keys: ${keys.join(", ")}`,
      );
    }

    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}
