import type React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ProjectSearchPanel } from "./ProjectSearchPanel";
import type { ProjectSearchFile } from "../search/projectSearch";

function installClipboardMock() {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: {
      writeText,
    },
  });
  return { writeText };
}

const files: ProjectSearchFile[] = [
  {
    path: "main.tex",
    content: "\\section{Intro}\nAlpha beta alpha.\nMethod uses \\cite{smith20}.",
  },
  {
    path: "chapters/method.tex",
    content: "The Alpha method is precise.\nalphabet soup is not a whole word.",
  },
  {
    path: "references.bib",
    content: "@article{smith20,\n  title={Alpha Paper}\n}",
  },
];

const find = (value: string) =>
  fireEvent.change(screen.getByRole("textbox", { name: "Find" }), {
    target: { value },
  });
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const openOptions = () => fireEvent.click(button("Search options"));

function renderPanel(
  props: Partial<React.ComponentProps<typeof ProjectSearchPanel>> = {},
) {
  const onOpenMatch = vi.fn();
  const onClose = vi.fn();
  render(
    <ProjectSearchPanel
      files={files}
      onOpenMatch={onOpenMatch}
      onClose={onClose}
      {...props}
    />,
  );
  return { onOpenMatch, onClose };
}

describe("ProjectSearchPanel", () => {
  beforeEach(() => {
    installClipboardMock();
  });

  it("shows one line to type in until something is found", async () => {
    renderPanel();
    expect(screen.getByRole("textbox", { name: "Find" })).toHaveFocus();
    expect(screen.getAllByRole("button")).toHaveLength(2);
    expect(screen.queryByRole("switch")).toBeNull();
    expect(document.querySelector(".project-search-results")).toBeNull();
    find("zzz-none");
    expect(await screen.findByText("No results")).toBeVisible();
    expect(document.querySelector(".project-search-results")).toBeNull();
  });

  it("searches project files and opens an exact match", async () => {
    const { onOpenMatch } = renderPanel();
    find("cite");
    expect(await screen.findByText("0 of 1")).toBeVisible();
    fireEvent.click(button(/Method uses/));
    expect(onOpenMatch).toHaveBeenCalledWith(
      expect.objectContaining({ path: "main.tex", line: 3, column: 14 }),
    );
    expect(screen.getByText("1 of 1")).toBeVisible();
  });

  it("finds whole words, in the chosen files, in the right case", async () => {
    renderPanel();
    openOptions();
    find("Alpha");
    expect(await screen.findByText("0 of 5")).toBeVisible();
    fireEvent.click(screen.getByRole("switch", { name: "Whole words" }));
    expect(await screen.findByText("0 of 4")).toBeVisible();
    fireEvent.click(screen.getByRole("switch", { name: "Match case" }));
    expect(await screen.findByText("0 of 3")).toBeVisible();
    fireEvent.change(screen.getByRole("textbox", { name: "Leave out" }), {
      target: { value: "*.bib" },
    });
    expect(await screen.findByText("0 of 2")).toBeVisible();
    fireEvent.change(screen.getByRole("textbox", { name: "Only in" }), {
      target: { value: "chapters/**/*.tex" },
    });
    expect(await screen.findByText("0 of 1")).toBeVisible();
    expect(screen.getByRole("heading", { name: /method\.tex/ })).toBeVisible();
    expect(screen.queryByRole("heading", { name: /main\.tex/ })).toBeNull();

    // Closed, the button still says that something is set.
    openOptions();
    expect(screen.queryByRole("switch")).toBeNull();
    expect(button("Search options")).toHaveClass("changed");
  });

  it("asks for no files when only one is searched", async () => {
    renderPanel({ files: [files[0]], singleFile: true });
    openOptions();
    expect(screen.queryByRole("textbox", { name: "Only in" })).toBeNull();
    find("alpha");
    expect(await screen.findByText("0 of 2")).toBeVisible();
    expect(screen.queryByRole("heading")).toBeNull();
  });

  it("says what is wrong with a pattern", async () => {
    renderPanel();
    openOptions();
    fireEvent.click(screen.getByRole("switch", { name: "Regular expression" }));
    find("(");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /Invalid regular expression/i,
    );
    expect(screen.queryByText("No results")).toBeNull();
  });

  it("steps through matches with the keyboard and the arrows, and closes", async () => {
    const { onOpenMatch, onClose } = renderPanel({
      initialQuery: "alpha",
      activePath: "main.tex",
    });
    const input = screen.getByRole("textbox", { name: "Find" });
    expect(await screen.findByText("0 of 5")).toBeVisible();
    fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
    expect(onOpenMatch).toHaveBeenLastCalledWith(
      expect.objectContaining({ path: "references.bib" }),
    );
    expect(screen.getByText("5 of 5")).toBeVisible();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(screen.getByText("1 of 5")).toBeVisible();
    expect(document.querySelector(".project-search-match.current")).toHaveClass(
      "active-file",
    );
    fireEvent.click(button("Previous result"));
    expect(screen.getByText("5 of 5")).toBeVisible();
    fireEvent.click(button("Next result"));
    expect(screen.getByText("1 of 5")).toBeVisible();

    fireEvent.keyDown(input, { key: "a" });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: "Escape" });
    fireEvent.click(button("Close find"));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("starts at the first match on Enter and does nothing without matches", async () => {
    const { onOpenMatch } = renderPanel({ initialQuery: "zzz-none" });
    const input = screen.getByRole("textbox", { name: "Find" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onOpenMatch).not.toHaveBeenCalled();
    find("precise");
    expect(await screen.findByText("0 of 1")).toBeVisible();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onOpenMatch).toHaveBeenCalledWith(
      expect.objectContaining({ path: "chapters/method.tex" }),
    );
  });

  it("shows the lines around, and that there are more results", async () => {
    renderPanel({
      files: [
        { path: "big.tex", content: Array.from({ length: 120 }, () => "x").join("\n") },
        { path: "ctx.tex", content: "first\n\nhit here\n\nlast" },
      ],
    });
    openOptions();
    fireEvent.change(screen.getByRole("combobox", { name: "Most results" }), {
      target: { value: "100" },
    });
    find("hit");
    expect(await screen.findByText("0 of 1")).toBeVisible();
    const around = () =>
      [...document.querySelectorAll(".project-search-context-line")].map(
        (node) => node.textContent,
      );
    expect(around()).toEqual([]);
    fireEvent.change(screen.getByRole("combobox", { name: "Lines around" }), {
      target: { value: "1" },
    });
    expect(around()).toEqual(["2 ", "4 "]);
    find("x");
    expect(await screen.findByText("0 of 100+")).toBeVisible();
  });

  it("shows the error passed by the caller and a scanning state", () => {
    const { container } = render(
      <ProjectSearchPanel
        files={files}
        onOpenMatch={vi.fn()}
        onClose={vi.fn()}
        loading
      />,
    );
    find("alpha");
    expect(container).toHaveTextContent("Searching…");
    cleanup();
    renderPanel({ error: "Disk gone" });
    expect(screen.getByRole("alert")).toHaveTextContent("Disk gone");
  });

  it("copies the results, and says so for a moment", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { writeText } = installClipboardMock();
      renderPanel({ initialQuery: "cite" });
      openOptions();
      fireEvent.click(await screen.findByRole("button", { name: "Copy results" }));
      expect(await screen.findByText("Copied")).toBeVisible();
      expect(writeText).toHaveBeenCalledWith(
        "main.tex:3:14: Method uses \\cite{smith20}.",
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1600);
      });
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: undefined,
      });
      fireEvent.click(button("Copy results"));
      await vi.advanceTimersByTimeAsync(10);
      expect(screen.queryByText("Copied")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
