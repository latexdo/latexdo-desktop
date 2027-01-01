import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ExtensionRun, PaperExtension } from "../../../electron/extensions";
import { ExtensionPage, type ExtensionPageHost } from "./ExtensionPage";
import { ExtensionsSettings } from "./ExtensionsSettings";
import { useExtensions } from "./useExtensions";

const extension: PaperExtension = {
  id: "my-tool",
  name: "My Tool",
  description: "Does one thing.",
  author: "ada",
  iconSvg: "<path/>",
  options: [
    { id: "deep", label: "Look deeper", type: "switch" },
    { id: "word", label: "Word", type: "text", value: "TODO" },
    { id: "best", label: "Best", type: "choice", choices: ["Highest", "Lowest"] },
    { id: "data", label: "Data", type: "file", accept: [".csv"] },
  ],
};
const other = {
  ...extension,
  id: "other",
  name: "Other",
  description: "Else.",
  options: [],
};
const answer: ExtensionRun = {
  summary: "One change.",
  notes: [{ path: "main.tex", line: 3, text: "Check this." }],
  changes: [{ path: "main.tex", before: "a\nb", after: "a\nc" }],
  leftOut: ["old.tex"],
  saveName: "paper.zip",
  canApply: true,
};
const api = {
  fetchExtensions: vi.fn(),
  listExtensionFiles: vi.fn(),
  runExtension: vi.fn(),
  applyExtensionEdits: vi.fn(),
  saveExtensionDownload: vi.fn(),
};
const makeHost = (): ExtensionPageHost => ({
  projectId: "p",
  mainFile: "main.tex",
  saveAll: vi.fn().mockResolvedValue(undefined),
  openPlace: vi.fn(),
  onApplied: vi.fn().mockResolvedValue(undefined),
});

beforeEach(() => {
  localStorage.clear();
  vi.resetAllMocks();
  api.fetchExtensions.mockResolvedValue([extension, other]);
  api.listExtensionFiles.mockResolvedValue(["main.tex", "data/r.csv"]);
  api.runExtension.mockResolvedValue(answer);
  api.applyExtensionEdits.mockResolvedValue(["main.tex"]);
  api.saveExtensionDownload.mockResolvedValue("/tmp/paper.zip");
  window.latexdo = api as unknown as typeof window.latexdo;
});

describe("the list of extensions", () => {
  function List({ onOpen = vi.fn(), onOpenExternal = vi.fn() }) {
    const extensions = useExtensions(vi.fn());
    return <ExtensionsSettings {...{ extensions, onOpen, onOpenExternal }} />;
  }

  it("installs, opens, finds and removes", async () => {
    const onOpen = vi.fn();
    render(<List onOpen={onOpen} />);
    fireEvent.click(await screen.findByRole("button", { name: "Install My Tool" }));
    fireEvent.click(screen.getByRole("button", { name: "Open My Tool" }));
    expect(onOpen).toHaveBeenCalledWith(extension);
    fireEvent.change(screen.getByLabelText("Search extensions"), {
      target: { value: "else" },
    });
    expect(screen.queryByText("My Tool")).toBeNull();
    fireEvent.change(screen.getByLabelText("Search extensions"), {
      target: { value: "" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Remove My Tool" }));
    expect(screen.getByRole("button", { name: "Install My Tool" })).toBeVisible();
  });

  it("remembers what is installed", async () => {
    const first = renderHook(() => useExtensions(vi.fn()));
    await waitFor(() => expect(first.result.current.all).toHaveLength(2));
    act(() => first.result.current.install(other));
    first.unmount();
    const second = renderHook(() => useExtensions(vi.fn()));
    await waitFor(() => expect(second.result.current.installed).toEqual([other]));
  });

  it("says so when it cannot be loaded", async () => {
    api.fetchExtensions.mockRejectedValue(new Error("offline"));
    render(<List />);
    expect(await screen.findByRole("alert")).toHaveTextContent("internet connection");
  });
});

describe("the page of an extension", () => {
  it("runs on the saved files with the chosen options, then changes the paper", async () => {
    const host = makeHost();
    render(<ExtensionPage extension={extension} host={host} />);
    await screen.findByRole("option", { name: "data/r.csv" });
    fireEvent.click(screen.getByLabelText("Look deeper"));
    fireEvent.change(screen.getByLabelText("Best"), { target: { value: "Lowest" } });
    fireEvent.click(screen.getByRole("button", { name: "Run" }));
    expect(await screen.findByText("One change.")).toBeVisible();
    expect(host.saveAll).toHaveBeenCalledTimes(1);
    expect(api.runExtension).toHaveBeenCalledWith("p", "my-tool", "main.tex", {
      deep: true,
      word: "TODO",
      best: "Lowest",
      data: "data/r.csv",
    });
    expect(screen.getByText("- b", { exact: false })).toBeVisible();
    expect(screen.getByText("+ c", { exact: false })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "main.tex, line 3" }));
    expect(host.openPlace).toHaveBeenCalledWith("main.tex", 3);

    fireEvent.click(screen.getByRole("button", { name: "Save paper.zip" }));
    expect(await screen.findByText("Saved.")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Change my paper" }));
    expect(await screen.findByText("Your paper is changed.")).toBeVisible();
    expect(host.onApplied).toHaveBeenCalledWith(["main.tex"]);
  });

  it("explains what went wrong", async () => {
    api.runExtension.mockRejectedValue(
      new Error(
        "Error invoking remote method 'extensions:run': Error: It took too long.",
      ),
    );
    render(<ExtensionPage extension={other} host={makeHost()} />);
    fireEvent.click(screen.getByRole("button", { name: "Run" }));
    expect((await screen.findByRole("alert")).textContent).toBe("It took too long.");
  });

  it("forgets the answer when another paper is opened", async () => {
    const { rerender } = render(<ExtensionPage extension={other} host={makeHost()} />);
    fireEvent.click(screen.getByRole("button", { name: "Run" }));
    await screen.findByText("One change.");
    rerender(
      <ExtensionPage extension={other} host={{ ...makeHost(), projectId: "q" }} />,
    );
    expect(screen.queryByText("One change.")).toBeNull();
    rerender(<ExtensionPage extension={other} host={null} />);
    expect(screen.getByText("Open a paper first.")).toBeVisible();
  });
});
