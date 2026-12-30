import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { sanitizeItem } from "../../../electron/library/store";
import type { Item, LibrarySnapshot } from "../../../electron/library/types";
import type { CitationEntry } from "../../latex/latexIndex";
import {
  buildKnowledgeGraph,
  defaultKnowledgeGraphParams,
} from "../graph/knowledgeGraph";
import { requestAuthorPapers } from "./authorRequest";
import { takeLibraryRequest } from "./libraryRequest";
import { ProjectGraph } from "./ProjectGraph";
import { ReferenceLibrary } from "./ReferenceLibrary";

const item = (id: string, title: string): Item =>
  sanitizeItem({ id, title, citationKey: title.toLowerCase(), date: "2020" })!;

let snapshot: LibrarySnapshot;
let changed: () => void;
const library = {
  snapshot: vi.fn(),
  onChanged: vi.fn((callback: () => void) => {
    changed = callback;
    return () => undefined;
  }),
  add: vi.fn(),
  importText: vi.fn(),
  trash: vi.fn(),
  findAuthors: vi.fn(),
  listSource: vi.fn(),
  createCollection: vi.fn(),
  addFromSource: vi.fn(),
};

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  snapshot = {
    libraries: [{ id: "MAIN2222", name: "My library" }],
    items: [item("AAAA2222", "Alpha"), item("BBBB3333", "Beta")],
    collections: [],
    storagePath: "/library/storage",
  };
  library.snapshot.mockImplementation(async () => snapshot);
  library.add.mockResolvedValue([
    { input: "DOI 10.1234/x", status: "added", itemId: "AAAA2222" },
  ]);
  window.latexdo = { library } as unknown as typeof window.latexdo;
});

const paste = (target: Element | Window, text: string) =>
  act(async () => {
    fireEvent.paste(target, { clipboardData: { getData: () => text } });
  });

describe("ReferenceLibrary", () => {
  it("adds a DOI pasted anywhere on the page, only while it is shown", async () => {
    const { rerender } = render(<ReferenceLibrary active={false} />);
    await screen.findByText("Alpha");
    await paste(document.body, "10.1234/x");
    expect(library.add).not.toHaveBeenCalled();
    rerender(<ReferenceLibrary active />);
    await paste(document.body, "just some words");
    await paste(screen.getByRole("searchbox"), "10.1234/x");
    expect(library.add).not.toHaveBeenCalled();
    await paste(document.body, "10.1234/x");
    expect(library.add).toHaveBeenCalledWith("10.1234/x", null, "MAIN2222");
    expect(screen.getByLabelText("Results of the last add")).toHaveTextContent("Added");
  });

  it("cites the chosen references in the paper", async () => {
    const onCite = vi.fn().mockResolvedValue(undefined);
    render(<ReferenceLibrary active onCite={onCite} />);
    fireEvent.click(await screen.findByText("Alpha"));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Cite in paper" }));
    });
    expect(onCite).toHaveBeenLastCalledWith([snapshot.items[0]]);
    fireEvent.click(screen.getByText("Beta"), { metaKey: true });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Cite in paper" }));
    });
    expect(onCite.mock.lastCall?.[0]).toHaveLength(2);
  });

  it("offers citing and the project's references only with a project", async () => {
    render(<ReferenceLibrary active />);
    fireEvent.click(await screen.findByText("Alpha"));
    expect(screen.queryByRole("button", { name: "Cite in paper" })).toBeNull();
    expect(screen.queryByRole("button", { name: /this project's/ })).toBeNull();
  });

  it("saves the project's references in the library", async () => {
    library.importText.mockResolvedValue({ added: 2, duplicates: 1, failed: 0 });
    render(<ReferenceLibrary active projectBibliography="@article{a, title={A}}" />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /this project's/ }));
    });
    expect(library.importText).toHaveBeenCalledWith(
      "@article{a, title={A}}",
      null,
      "MAIN2222",
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      "Imported 2 items, 1 already in the library.",
    );
  });

  it("follows changes and shows why the library cannot be read", async () => {
    render(<ReferenceLibrary active />);
    await screen.findByText("Alpha");
    snapshot = { ...snapshot, items: [item("CCCC4444", "Gamma")] };
    act(() => changed());
    expect(await screen.findByText("Gamma")).toBeVisible();
    library.snapshot.mockRejectedValue(
      new Error("Error invoking remote method 'library:snapshot': Error: Damaged."),
    );
    act(() => changed());
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("Damaged."),
    );
  });
});

describe("from a name to a knowledge graph", () => {
  const paper = (id: string, title: string, authors: string[], folder?: string) =>
    sanitizeItem({
      id,
      title,
      citationKey: title.toLowerCase(),
      date: "2020",
      creators: authors.map((family) => ({ role: "author", family, given: "Ada" })),
      collections: folder ? [folder] : [],
    })!;
  const click = async (name: string | RegExp) => {
    fireEvent.click(screen.getByRole("button", { name }));
    await act(async () => undefined);
  };
  const nodes = () =>
    [...document.querySelectorAll(".kg-node")].map((node) =>
      node.getAttribute("aria-label"),
    );

  it("finds the author's papers, saves them and draws how they connect", async () => {
    library.findAuthors.mockResolvedValue({
      matches: [
        {
          id: "A1111",
          orcid: "",
          name: "Ada Doe",
          institution: "",
          topics: [],
          papers: 2,
        },
      ],
      more: false,
      partial: false,
    });
    library.listSource.mockResolvedValue({
      id: "LLLL2222",
      name: "Ada Doe",
      service: "OpenAlex",
      total: 2,
      entries: ["Gamma", "Delta"].map((title) => ({
        title,
        authors: "Doe",
        year: "2020",
        venue: "",
        itemId: null,
      })),
    });
    library.createCollection.mockResolvedValue({ id: "FFFF2222" });
    library.addFromSource.mockImplementation(async () => {
      snapshot = {
        ...snapshot,
        collections: [
          { id: "FFFF2222", name: "Ada Doe", libraryId: "MAIN2222", parentId: null },
        ],
        items: [
          ...snapshot.items,
          paper("CCCC4444", "Gamma", ["Doe", "Roe"], "FFFF2222"),
          paper("DDDD5555", "Delta", ["Doe", "Roe"], "FFFF2222"),
        ],
      };
      changed();
      return { added: 2, duplicates: 0, failed: 0 };
    });

    // Asked for in the account window, before the library was ever opened.
    requestAuthorPapers("Ada Doe");
    render(<ReferenceLibrary active ownName="Ada Doe" />);
    await screen.findByText("Gamma");
    expect(library.findAuthors).toHaveBeenCalledExactlyOnceWith("Ada Doe");
    await click("Add 2 papers");

    expect(await screen.findByRole("heading", { name: "Ada Doe" })).toBeVisible();
    await waitFor(() => expect(nodes()).toHaveLength(2));
    expect(nodes()).toEqual(expect.arrayContaining(["Gamma", "Delta"]));
    expect(document.querySelectorAll(".kg-edge")).toHaveLength(1);

    await click("Go to My library");
    await waitFor(() => expect(nodes()).toHaveLength(4));

    // The graph follows the library by itself.
    snapshot = { ...snapshot, items: snapshot.items.slice(1) };
    act(() => changed());
    await waitFor(() => expect(nodes()).toHaveLength(3));
  });

  it("cites from the graph and offers the search when there is nothing", async () => {
    const onCite = vi.fn().mockResolvedValue(undefined);
    render(<ReferenceLibrary active onCite={onCite} />);
    await screen.findByText("Alpha");
    await click("Graph");
    fireEvent.pointerDown(await screen.findByRole("button", { name: "Alpha" }));
    await click(/Insert citation/);
    expect(onCite).toHaveBeenCalledWith([snapshot.items[0]]);

    snapshot = { ...snapshot, items: [] };
    act(() => changed());
    await screen.findByText("No papers here yet");
    await click("Find my papers");
    expect(screen.getByLabelText("Author's name")).toBeVisible();
  });
});

describe("the library, its graph and the graph of the paper", () => {
  const click = async (name: string | RegExp) => {
    fireEvent.click(screen.getByRole("button", { name }));
    await act(async () => undefined);
  };
  const pick = async (name: string) => {
    fireEvent.pointerDown(await screen.findByRole("button", { name }));
    await act(async () => undefined);
  };
  const chosen = () =>
    [...document.querySelectorAll('.reflib-item-row[aria-selected="true"]')].map(
      (row) => row.textContent,
    );

  it("goes from a paper in the list to the graph and back", async () => {
    render(<ReferenceLibrary active />);
    fireEvent.click(await screen.findByText("Beta"));
    await click("Show in graph");
    expect(screen.getByRole("heading", { name: "Beta" })).toBeVisible();
    // The same place in the sidebar, whichever way it is looked at.
    expect(document.querySelector('[aria-current="page"]')).toHaveTextContent(
      "My library",
    );
    await pick("Alpha");
    await click("Show in list");
    await waitFor(() => expect(chosen()).toHaveLength(1));
    expect(chosen()[0]).toContain("Alpha");
  });

  it("keeps the same bar from the list to the graph and back", async () => {
    render(<ReferenceLibrary active />);
    await screen.findByText("Beta");
    const bar = () => {
      const looks = screen.getByRole("group", { name: "Show as" });
      return {
        names: within(looks)
          .getAllByRole("button")
          .map((button) => button.textContent!.trim()),
        shown: within(looks).getByRole("button", { pressed: true }).textContent!.trim(),
        title: screen.getByRole("heading", { name: "My library" }).parentElement!
          .textContent,
      };
    };
    const names = ["List", "Graph", "Discover"];
    expect(bar()).toEqual({ names, shown: "List", title: "My library2 items" });
    await click("Graph");
    expect(bar()).toEqual({ names, shown: "Graph", title: "My library2 items" });
    await click("List");
    expect(bar().shown).toBe("List");
    await click("Discover");
    expect(bar()).toEqual({ names, shown: "Discover", title: "My library2 items" });
    // The next start must not search online by itself.
    expect(localStorage.getItem("latexdo.library.last-view")).not.toContain("discover");
  });

  const entry = (key: string, title: string, more = {}): CitationEntry => ({
    key,
    title,
    type: "article",
    year: "2020",
    sourceFile: "a.bib",
    ...more,
  });
  const showPaper = (entries: CitationEntry[], onOpenLibrary?: () => void) => {
    const onOpenExternal = vi.fn();
    render(
      <ProjectGraph
        graph={buildKnowledgeGraph(entries, [], defaultKnowledgeGraphParams)}
        params={defaultKnowledgeGraphParams}
        onParamsChange={vi.fn()}
        entriesByKey={new Map(entries.map((item) => [item.key, item]))}
        onOpenExternal={onOpenExternal}
        onOpenLibrary={onOpenLibrary}
      />,
    );
    return onOpenExternal;
  };

  it("opens the PDF of a cited paper from the library, whatever its key there", async () => {
    snapshot.items = [
      sanitizeItem({
        id: "AAAA2222",
        title: "A paper about coffee",
        citationKey: "other",
        date: "2020",
        attachments: [
          {
            id: "PPPP2222",
            kind: "file",
            path: "/a.pdf",
            title: "a",
            contentType: "application/pdf",
            source: "user",
            addedAt: "2020-01-01T00:00:00Z",
          },
        ],
      })!,
    ];
    const onOpenLibrary = vi.fn();
    showPaper([entry("coffee", "A Paper about Coffee")], onOpenLibrary);
    await act(async () => undefined);
    await pick("A Paper about Coffee");
    expect(screen.getByText("In your library")).toBeVisible();
    await click("Read PDF");
    expect(onOpenLibrary).toHaveBeenCalledOnce();
    expect(takeLibraryRequest()).toEqual({ show: "pdf", id: "AAAA2222" });
    await click("Show in library");
    expect(takeLibraryRequest()).toEqual({ show: "item", id: "AAAA2222" });
  });

  it("opens a paper on the web and saves it, by identifier or as it is", async () => {
    const arxiv = entry("vas", "Attention is all you need", {
      journal: "arXiv preprint arXiv:1706.03762",
    });
    const plain = entry("old", "An old report about nothing");
    const onOpenExternal = showPaper([arxiv, plain], vi.fn());
    await act(async () => undefined);
    await pick("Attention is all you need");
    await click("PDF on the web");
    await click("Web page");
    expect(onOpenExternal.mock.calls.flat()).toEqual([
      "https://arxiv.org/pdf/1706.03762",
      "https://arxiv.org/abs/1706.03762",
    ]);
    await click("Save to library");
    expect(library.add).toHaveBeenCalledWith("arXiv:1706.03762", null);
    expect(library.importText).not.toHaveBeenCalled();

    await pick("An old report about nothing");
    await click("Find on the web");
    expect(onOpenExternal.mock.lastCall![0]).toContain("scholar?q=An%20old%20report");
    library.importText.mockResolvedValue({ added: 0, duplicates: 0, failed: 1 });
    await click("Save to library");
    expect(library.importText.mock.lastCall![0]).toContain(
      "title = {An old report about nothing}",
    );
    expect(screen.getByRole("alert")).toHaveTextContent("could not be saved");
  });

  it("stays on its own where there is no library", async () => {
    showPaper([entry("coffee", "A Paper about Coffee")]);
    await pick("A Paper about Coffee");
    expect(library.snapshot).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: /library/i })).toBeNull();
  });
});
