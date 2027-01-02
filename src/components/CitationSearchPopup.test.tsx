import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { sanitizeItem } from "../../electron/library/store";
import type { CitationEntry } from "../latex/latexIndex";
import { CitationSearchPopup } from "./CitationSearchPopup";

const entries: CitationEntry[] = [
  {
    key: "lovelace1843",
    type: "article",
    title: "Notes on the Analytical Engine",
    author: "Ada Lovelace",
    year: "1843",
    sourceFile: "references.bib",
  },
  {
    key: "turing1950",
    type: "article",
    title: "Computing Machinery and Intelligence",
    author: "Alan Turing",
    year: "1950",
    journal: "Mind",
    sourceFile: "references.bib",
  },
];

function renderPopup(
  overrides: Partial<Parameters<typeof CitationSearchPopup>[0]> = {},
) {
  const props = {
    anchor: { left: 100, top: 200, bottom: 218 },
    entries,
    citedKeys: new Set(["turing1950"]),
    focusRequest: 0,
    shortcutLabel: "Ctrl+Alt+C",
    onFocusHandled: vi.fn(),
    onPick: vi.fn(),
    onDismiss: vi.fn(),
    onLeave: vi.fn(),
    ...overrides,
  };
  render(<CitationSearchPopup {...props} />);
  return props;
}

describe("CitationSearchPopup", () => {
  it("starts as a compact search bar showing the bibliography size", () => {
    renderPopup();
    expect(
      screen.getByPlaceholderText("Search 2 references by title, author, year…"),
    ).toBeVisible();
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("filters by title, author or year and inserts the chosen key", () => {
    const props = renderPopup();
    const input = screen.getByRole("combobox", { name: "Search bibliography" });
    fireEvent.focus(input);
    expect(screen.getAllByRole("option")).toHaveLength(2);
    expect(screen.getByText("cited")).toBeVisible();

    fireEvent.change(input, { target: { value: "machinery 1950" } });
    const options = screen.getAllByRole("option");
    expect(options).toHaveLength(1);
    expect(options[0]).toHaveTextContent("turing1950");

    fireEvent.keyDown(input, { key: "Enter" });
    expect(props.onPick).toHaveBeenCalledWith(entries[1]);
  });

  it("moves through results with the arrow keys and closes on Escape", () => {
    const props = renderPopup();
    const input = screen.getByRole("combobox", { name: "Search bibliography" });
    fireEvent.focus(input);
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(screen.getAllByRole("option")[1]).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(input, { key: "Escape" });
    expect(props.onDismiss).toHaveBeenCalled();
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("takes focus when the editor shortcut requests it", () => {
    const props = renderPopup({ focusRequest: 1 });
    expect(screen.getByRole("combobox", { name: "Search bibliography" })).toHaveFocus();
    expect(props.onFocusHandled).toHaveBeenCalled();
  });

  it("explains an empty result", () => {
    renderPopup();
    const input = screen.getByRole("combobox", { name: "Search bibliography" });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "zzzzqqqq" } });
    expect(screen.getByText(/No references match/)).toBeVisible();
  });

  it("opens on the recent references of this paper and the text already typed", () => {
    renderPopup({
      readContext: () => ({ recentKeys: ["lovelace1843"], sentence: "", query: "" }),
    });
    const input = screen.getByRole("combobox", { name: "Search bibliography" });
    fireEvent.focus(input);
    const options = screen.getAllByRole("option");
    expect(options[0]).toHaveTextContent("lovelace1843");
    expect(options[0]).toHaveTextContent("recent");
  });

  it("starts the search from the key fragment typed in \\cite{}", () => {
    renderPopup({
      readContext: () => ({ recentKeys: [], sentence: "", query: "tur" }),
    });
    const input = screen.getByRole("combobox", { name: "Search bibliography" });
    fireEvent.focus(input);
    expect(input).toHaveValue("tur");
    expect(screen.getAllByRole("option")).toHaveLength(1);
  });

  it("warns when a reference may not fit the sentence being written", () => {
    renderPopup({
      readContext: () => ({
        recentKeys: [],
        sentence:
          "Transformer attention scales quadratically with sequence length in language modelling benchmarks",
        query: "",
      }),
    });
    fireEvent.focus(screen.getByRole("combobox", { name: "Search bibliography" }));
    expect(screen.getByRole("status")).toHaveTextContent("May not fit here");
  });

  it("moves between lists with Tab and adds an online paper to the bibliography", async () => {
    vi.useFakeTimers();
    try {
      const paper = {
        provider: "Crossref" as const,
        title: "Attention Is All You Need",
        authors: ["Ashish Vaswani"],
        year: 2017,
        doi: "10.5555/attention",
      };
      const onSearchOnline = vi.fn().mockResolvedValue([paper]);
      const onAddOnline = vi.fn();
      renderPopup({ onSearchOnline, onAddOnline });
      const input = screen.getByRole("combobox", { name: "Search bibliography" });
      fireEvent.focus(input);
      expect(screen.getByRole("tab", { name: "This project" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      fireEvent.keyDown(input, { key: "Tab" });
      expect(screen.getByRole("tab", { name: "Recent" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      fireEvent.keyDown(input, { key: "Tab", shiftKey: true });
      fireEvent.keyDown(input, { key: "Tab", shiftKey: true });
      expect(screen.getByRole("tab", { name: "Online" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      fireEvent.change(input, { target: { value: "attention" } });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(500);
      });
      expect(onSearchOnline).toHaveBeenCalledWith("attention", expect.any(AbortSignal));
      expect(screen.getByRole("option")).toHaveTextContent("Crossref");
      expect(screen.getByRole("option")).toHaveTextContent("＋ new entry");
      await act(async () => {
        fireEvent.keyDown(input, { key: "Enter" });
      });
      expect(onAddOnline).toHaveBeenCalledWith(paper);
    } finally {
      vi.useRealTimers();
    }
  });

  it("cites the library copy when an online paper is already in the bibliography", async () => {
    vi.useFakeTimers();
    try {
      const props = renderPopup({
        onSearchOnline: vi.fn().mockResolvedValue([
          {
            provider: "OpenAlex",
            title: "Computing Machinery and Intelligence",
            authors: ["Alan Turing"],
            year: 1950,
          },
        ]),
        onAddOnline: vi.fn(),
      });
      const input = screen.getByRole("combobox", { name: "Search bibliography" });
      fireEvent.focus(input);
      fireEvent.keyDown(input, { key: "4", ctrlKey: true });
      fireEvent.change(input, { target: { value: "turing" } });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(500);
      });
      expect(screen.getByRole("option")).toHaveTextContent("in project");
      fireEvent.keyDown(input, { key: "Enter" });
      expect(props.onPick).toHaveBeenCalledWith(entries[1]);
      expect(props.onAddOnline).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("moves a page at a time, and back", () => {
    const many = Array.from({ length: 12 }, (_, index) => ({
      ...entries[0],
      key: `key${index}`,
    }));
    renderPopup({ entries: many });
    const input = screen.getByRole("combobox");
    fireEvent.focus(input);
    const active = () =>
      screen
        .getAllByRole("option")
        .findIndex((option) => option.getAttribute("aria-selected") === "true");
    fireEvent.keyDown(input, { key: "PageDown" });
    expect(active()).toBe(8);
    fireEvent.keyDown(input, { key: "ArrowUp" });
    expect(active()).toBe(7);
    fireEvent.keyDown(input, { key: "PageUp" });
    expect(active()).toBe(0);
  });

  describe("the person's own library", () => {
    const item = sanitizeItem({
      id: "ABCD2345",
      title: "Attention is all you need",
      creators: [{ role: "author", family: "Vaswani", given: "A." }],
      date: "2017",
      citationKey: "vaswani2017",
    })!;
    function openMine(overrides: Parameters<typeof renderPopup>[0] = {}) {
      const props = renderPopup({
        onLoadLibrary: vi.fn().mockResolvedValue([item]),
        onCiteLibrary: vi.fn().mockResolvedValue(null),
        onLookUp: vi.fn().mockResolvedValue(null),
        ...overrides,
      });
      const input = screen.getByRole("combobox");
      fireEvent.focus(input);
      fireEvent.click(screen.getByRole("tab", { name: "My library" }));
      return { props, input };
    }

    it("is not offered without a library", () => {
      renderPopup();
      fireEvent.focus(screen.getByRole("combobox"));
      expect(screen.queryByRole("tab", { name: "My library" })).toBeNull();
    });

    it("lists it after the existing lists and cites a reference", async () => {
      const { props, input } = openMine();
      expect(screen.getAllByRole("tab").at(-1)).toHaveTextContent("My library");
      expect(await screen.findByText("Attention is all you need")).toBeVisible();
      await act(async () => {
        fireEvent.keyDown(input, { key: "Enter" });
      });
      expect(props.onCiteLibrary).toHaveBeenCalledWith([item]);
      expect(screen.queryByRole("listbox")).toBeNull();
    });

    it("looks up a DOI pasted in the first list and shows what went wrong", async () => {
      const onLookUp = vi.fn().mockResolvedValue("No registry knows that DOI.");
      const { input } = openMine({ onLookUp });
      fireEvent.click(screen.getByRole("tab", { name: "This project" }));
      fireEvent.change(input, { target: { value: " 10.1234/nothing " } });
      expect(await screen.findByText("＋ look up")).toBeVisible();
      await act(async () => {
        fireEvent.keyDown(input, { key: "Enter" });
      });
      expect(onLookUp).toHaveBeenCalledWith("10.1234/nothing");
      expect(screen.getByText("No registry knows that DOI.")).toBeVisible();
    });

    it("says why the library cannot be read", async () => {
      openMine({ onLoadLibrary: vi.fn().mockRejectedValue(new Error("Damaged.")) });
      expect(await screen.findByText("Damaged.")).toBeVisible();
    });

    it("keeps the number shortcuts of the existing lists", () => {
      const { input } = openMine();
      const active = () => screen.getByRole("tab", { selected: true }).textContent;
      for (const [key, name] of [
        ["1", "This project"],
        ["2", "Recent"],
        ["4", "My library"],
      ]) {
        fireEvent.keyDown(input, { key, ctrlKey: true });
        expect(active()).toBe(name);
      }
    });

    it("cites with a click, and closes when focus leaves", async () => {
      const { props } = openMine();
      const option = await screen.findByRole("option");
      fireEvent.mouseMove(option);
      await act(async () => void fireEvent.click(option));
      expect(props.onCiteLibrary).toHaveBeenCalledWith([item]);
      const input = screen.getByRole("combobox");
      fireEvent.focus(input);
      fireEvent.blur(input, { relatedTarget: document.body });
      expect(props.onLeave).toHaveBeenCalled();
      expect(screen.queryByRole("listbox")).toBeNull();
    });

    it("does not offer to look up a plain search", () => {
      const { input } = openMine();
      fireEvent.change(input, { target: { value: "2017 transformers" } });
      expect(screen.queryByText("＋ look up")).toBeNull();
    });
  });
});
