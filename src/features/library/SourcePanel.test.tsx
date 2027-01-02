import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Collection, SourceListing } from "../../../electron/library/types";
import { SourcePanel, sourceOf } from "./SourcePanel";

const entry = (title: string, itemId: string | null = null) => ({
  title,
  authors: "Doe",
  year: "2024",
  venue: "Journal",
  itemId,
});
const listing: SourceListing = {
  id: "LLLL2222",
  name: "Ada Doe",
  service: "ORCID",
  total: 300,
  entries: [entry("On graphs"), entry("Here already", "AAAA2222"), entry("On trees")],
};
const library = {
  findAuthors: vi.fn(),
  listSource: vi.fn(),
  addFromSource: vi.fn(),
  createCollection: vi.fn(),
};
const onAdded = vi.fn();
const onClose = vi.fn();
const collections: Collection[] = [
  { id: "CCCC2222", name: "Thesis", libraryId: "MAIN2222", parentId: null },
];
const result = { added: 2, duplicates: 0, failed: 0 };

beforeEach(() => {
  vi.clearAllMocks();
  library.listSource.mockResolvedValue(listing);
  library.addFromSource.mockResolvedValue(result);
  library.createCollection.mockResolvedValue({ id: "NNNN2222" });
  window.latexdo = { library } as unknown as typeof window.latexdo;
});
afterEach(() => vi.unstubAllGlobals());

const open = (props: Partial<Parameters<typeof SourcePanel>[0]> = {}) =>
  render(
    <SourcePanel
      collections={collections}
      collectionId={null}
      libraryId="MAIN2222"
      onAdded={onAdded}
      onClose={onClose}
      {...props}
    />,
  );
const click = async (name: string | RegExp) => {
  fireEvent.click(screen.getByRole("button", { name }));
  await act(async () => undefined);
};
const look = async (field: RegExp, text: string) => {
  fireEvent.change(screen.getByLabelText(field), { target: { value: text } });
  await click("Show papers");
};

describe("getting papers from a source", () => {
  it("shows the papers first and adds the ticked ones to a new folder", async () => {
    open();
    await look(/ORCID iD/, " 0000-0002-1825-0097 ");
    expect(library.listSource).toHaveBeenCalledWith(
      "0000-0002-1825-0097",
      "orcid",
      "MAIN2222",
    );
    expect(screen.getByText(/3 of 300 papers · 1 already/)).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /Here already/ })).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: /On trees/ }));
    await click("Add 1 paper");
    expect(library.createCollection).toHaveBeenCalledWith("Ada Doe", null, "MAIN2222");
    expect(library.addFromSource).toHaveBeenCalledWith(
      "LLLL2222",
      [0],
      "NNNN2222",
      "MAIN2222",
    );
    expect(onAdded).toHaveBeenCalledWith(result, "NNNN2222", "orcid");
  });

  it("ticks only what the filter shows", async () => {
    open({ collectionId: "CCCC2222" });
    await click("arXiv author");
    await look(/full name/, "Ada Doe");
    expect(library.listSource).toHaveBeenCalledWith(
      "Ada Doe",
      "arxiv-author",
      "MAIN2222",
    );
    const everything = screen.getByRole("checkbox", { name: "All new papers" });
    expect(everything).toBeChecked();
    fireEvent.click(everything);
    expect(screen.getByRole("button", { name: "Add 0 papers" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Filter these papers"), {
      target: { value: "trees doe" },
    });
    fireEvent.click(screen.getByRole("checkbox", { name: "All that match" }));
    await click("Add 1 paper");
    expect(library.addFromSource).toHaveBeenCalledWith(
      "LLLL2222",
      [2],
      "CCCC2222",
      "MAIN2222",
    );
    expect(library.createCollection).not.toHaveBeenCalled();
  });

  it("uses a folder of the same name, or none", async () => {
    open({
      collections: [
        { id: "DDDD2222", name: "Ada Doe", libraryId: "MAIN2222", parentId: null },
      ],
    });
    await look(/ORCID iD/, "x");
    await click("Add 2 papers");
    expect(library.addFromSource).toHaveBeenLastCalledWith(
      "LLLL2222",
      [0, 2],
      "DDDD2222",
      "MAIN2222",
    );
    fireEvent.change(screen.getByLabelText("Put them in"), {
      target: { value: "library" },
    });
    await click("Add 2 papers");
    expect(library.addFromSource).toHaveBeenLastCalledWith(
      "LLLL2222",
      [0, 2],
      null,
      "MAIN2222",
    );
  });

  it("keeps what is typed and found in each place to itself", async () => {
    open();
    await look(/ORCID iD/, "0000-0002-1825-0097");
    await click("arXiv topic");
    const topic = screen.getByLabelText(/Words, or a category/);
    expect(topic).toHaveValue("");
    expect(topic).toHaveFocus();
    expect(screen.queryByRole("button", { name: /^Add/ })).toBeNull();
    fireEvent.change(topic, { target: { value: "graphs" } });
    await click("ORCID");
    // Back as it was left, without looking it up again.
    expect(screen.getByLabelText(/ORCID iD/)).toHaveValue("0000-0002-1825-0097");
    expect(screen.getByRole("button", { name: "Add 2 papers" })).toBeVisible();
    expect(library.listSource).toHaveBeenCalledOnce();
    await click("arXiv topic");
    expect(topic).toHaveValue("graphs");
  });

  it("fetches the person's own papers in one click, and shows what went wrong", async () => {
    library.listSource.mockRejectedValue(
      new Error("pub.orcid.org could not be reached."),
    );
    open({ ownOrcid: "0000-0002-1825-0097" });
    await click("My own papers");
    expect(library.listSource).toHaveBeenCalledWith(
      "0000-0002-1825-0097",
      "orcid",
      "MAIN2222",
    );
    await waitFor(() =>
      expect(screen.getByText(/could not be reached/)).toBeInTheDocument(),
    );
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
    library.listSource.mockResolvedValue(listing);
    await click("Show papers");
    await click("Close");
    expect(onClose).toHaveBeenCalled();
  });
});

describe("an author by name", () => {
  const ada = {
    id: "A1111",
    orcid: "0000-0002-1825-0097",
    name: "Ada Doe",
    institution: "Test University",
    topics: ["Graph Theory"],
    papers: 40,
  };
  const other = { ...ada, id: "A2222", orcid: "", institution: "Elsewhere", papers: 1 };
  const found = (...matches: unknown[]) => ({ matches, more: false, partial: false });
  const start = async (text = "Ada Doe") => {
    open({ initial: { text, kind: "author", search: true } });
    await act(async () => undefined);
  };

  it("goes straight to the papers when one person has that name", async () => {
    library.findAuthors.mockResolvedValue(found(ada));
    await start();
    expect(library.listSource).toHaveBeenCalledExactlyOnceWith(
      "A1111 0000-0002-1825-0097",
      "author",
      "MAIN2222",
    );
    await click("Add 2 papers");
    expect(onAdded).toHaveBeenCalledWith(result, "NNNN2222", "author");
  });

  it("asks which one, never guesses, and lets the person go back", async () => {
    library.findAuthors.mockResolvedValue(found(ada, other));
    await start();
    expect(library.listSource).not.toHaveBeenCalled();
    expect(screen.getByText(/2 people have this name/)).toBeVisible();
    await click(/Elsewhere · 1 paper/);
    expect(library.listSource).toHaveBeenLastCalledWith("A2222", "author", "MAIN2222");
    await click("Someone else with this name");
    await click(/Test University · 40 papers/);
    expect(library.listSource).toHaveBeenCalledTimes(2);
  });

  it("takes an ORCID iD without asking for a name", async () => {
    await start("0000-0002-1825-0097");
    expect(library.findAuthors).not.toHaveBeenCalled();
    expect(library.listSource).toHaveBeenCalledOnce();
  });

  it("says when nobody is found, or a service did not answer", async () => {
    library.findAuthors.mockResolvedValue(found());
    await start();
    expect(screen.getByText(/Nobody called Ada Doe/)).toBeVisible();
    library.findAuthors.mockResolvedValue({ ...found(), partial: true });
    await click("Show papers");
    expect(screen.getByText(/OpenAlex did not answer/)).toBeVisible();
  });

  it("says when the list is not complete", async () => {
    library.findAuthors.mockResolvedValue(found(ada));
    await start();
    const listing = await library.listSource.mock.results[0].value;
    const show = async (total: number) => {
      library.listSource.mockResolvedValueOnce({ ...listing, total });
      await click("Show papers");
    };
    await show(listing.entries.length);
    expect(screen.queryByText(/not complete/)).toBeNull();
    await show(900);
    expect(screen.getByText(/not complete/)).toBeVisible();
  });

  it("offers the name of the profile", async () => {
    library.findAuthors.mockResolvedValue(found(ada));
    open({ ownName: "Ada Doe", initial: { text: "", kind: "author" } });
    await click("My own papers");
    expect(library.findAuthors).toHaveBeenCalledWith("Ada Doe");
  });
});

describe("sourceOf", () => {
  it.each([
    ["0000-0002-1825-0097", "orcid"],
    ["https://orcid.org/0000-0002-1825-0097", "orcid"],
    ["https://arxiv.org/list/cs.CL/recent", "link"],
    ["https://cv.hal.science/ada-doe", "link"],
    ["https://www.zotero.org/groups/12/x", "link"],
    ["https://example.org/papers.bib", "link"],
    ["https://arxiv.org/abs/1706.03762", null],
    ["10.1234/x", null],
    ["0000-0002-1825-0097 and more", null],
  ])("tells a list from a paper: %s", (text, kind) => {
    expect(sourceOf(text)).toBe(kind);
  });
});
