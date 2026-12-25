import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DeveloperState } from "../../../electron/developerMode";
import { DeveloperMode, DeveloperModeSettingsRow } from "./DeveloperMode";

const off: DeveloperState = {
  enabled: false,
  borders: false,
  network: "normal",
  recording: false,
};
const changed = new Set<(state: DeveloperState) => void>();
let open: (what: "consent" | "panel") => void;
const api = {
  runtime: "desktop",
  getDeveloperState: vi.fn(),
  setDeveloperMode: vi.fn(),
  getDeveloperReport: vi.fn(),
  getDeveloperProblems: vi.fn(),
  openDeveloperProblemIssue: vi.fn(),
  getDeveloperCompiles: vi.fn(),
  onDeveloperChanged: (listener: (state: DeveloperState) => void) => {
    changed.add(listener);
    return () => changed.delete(listener);
  },
  onDeveloperOpen: (listener: typeof open) => {
    open = listener;
    return vi.fn();
  },
};
const tell = (state: DeveloperState) =>
  act(() => changed.forEach((listener) => listener(state)));
const original = window.latexdo;

beforeEach(() => {
  vi.clearAllMocks();
  window.latexdo = api as never;
  api.getDeveloperState.mockResolvedValue(off);
  api.setDeveloperMode.mockImplementation(async (enabled: boolean) => {
    tell({ ...off, enabled });
    return { ...off, enabled };
  });
  api.getDeveloperReport.mockResolvedValue({
    memory: 321,
    processor: 7,
    changes: { problems: 0, compiles: 0 },
    requests: [
      { id: 1, name: "file:read", at: 0, ms: 2.34, ok: true },
      { id: 2, name: "latex:compile", at: 0, ms: 2300, ok: true },
      { id: 3, name: "git:status", at: 0, ms: 40, ok: false },
    ],
  });
});
afterEach(() => {
  window.latexdo = original;
});

const show = async () => {
  const view = render(
    <>
      <DeveloperModeSettingsRow />
      <DeveloperMode />
    </>,
  );
  await screen.findByRole("checkbox", { name: /Developer Mode/ });
  return view;
};

describe("Developer Mode in the window", () => {
  it("turns on only after the person says they understand", async () => {
    await show();
    fireEvent.click(screen.getByRole("checkbox", { name: /Developer Mode/ }));
    const sheet = screen.getByRole("dialog", { name: "Turn on Developer Mode?" });
    expect(api.setDeveloperMode).not.toHaveBeenCalled();
    const turnOn = within(sheet).getByRole("button", {
      name: "Turn On Developer Mode",
    });
    expect(turnOn).toBeDisabled();
    expect(within(sheet).getByRole("button", { name: "Not Now" })).toHaveFocus();
    fireEvent.click(within(sheet).getByRole("checkbox"));
    fireEvent.click(turnOn);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(api.setDeveloperMode).toHaveBeenCalledWith(true);
    const row = screen.getByRole("checkbox", { name: /Developer Mode/ });
    expect(row).toBeChecked();
    fireEvent.click(row);
    await waitFor(() => expect(row).not.toBeChecked());
    expect(api.setDeveloperMode).toHaveBeenLastCalledWith(false);
  });

  it("changes nothing when declined, and stays open when it fails", async () => {
    await show();
    act(() => open("consent"));
    fireEvent.click(screen.getByRole("button", { name: "Not Now" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(api.setDeveloperMode).not.toHaveBeenCalled();
    act(() => open("consent"));
    api.setDeveloperMode.mockRejectedValueOnce(new Error("disk full"));
    fireEvent.click(screen.getByRole("checkbox", { name: /I understand/ }));
    const turnOn = screen.getByRole("button", { name: "Turn On Developer Mode" });
    fireEvent.click(turnOn);
    await waitFor(() => expect(turnOn).toBeEnabled());
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("shows what the app does, filtered, and goes away with the mode", async () => {
    await show();
    act(() => open("panel"));
    expect(screen.queryByLabelText("Developer panel")).not.toBeInTheDocument();
    tell({ ...off, enabled: true, borders: true, network: "slow", recording: true });
    act(() => open("panel"));
    const panel = screen.getByLabelText("Developer panel");
    expect(await within(panel).findByText("321 MB")).toBeInTheDocument();
    expect(panel).toHaveTextContent("Slow internet");
    expect(panel).toHaveTextContent("Recording");
    expect(document.documentElement).toHaveAttribute("data-developer-borders");
    const names = () =>
      within(panel)
        .getAllByRole("listitem")
        .map((item) => item.textContent);
    expect(names()).toEqual([
      "git:statusfailed, 40 ms",
      "latex:compile2.3 s",
      "file:read2.3 ms",
    ]);
    fireEvent.click(within(panel).getByRole("button", { name: "Slow" }));
    expect(names()).toEqual(["latex:compile2.3 s"]);
    fireEvent.click(within(panel).getByRole("button", { name: "Failed" }));
    expect(names()).toEqual(["git:statusfailed, 40 ms"]);
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    fireEvent.click(within(panel).getByRole("button", { name: "Copy" }));
    expect(await within(panel).findByText("Copied")).toBeInTheDocument();
    expect(writeText.mock.calls[0]![0]).toMatch(
      /Memory: 321 MB[\s\S]*git:status {2}40 ms {2}failed/,
    );
    vi.unstubAllGlobals();
    fireEvent.click(within(panel).getByRole("button", { name: "Pause" }));
    expect(within(panel).getByRole("button", { name: "Continue" })).toBeVisible();
    tell(off);
    expect(panel).not.toBeInTheDocument();
    expect(document.documentElement).not.toHaveAttribute("data-developer-borders");
  });

  const openPanel = async () => {
    await show();
    tell({ ...off, enabled: true });
    act(() => open("panel"));
    return within(screen.getByLabelText("Developer panel"));
  };

  it("lists the crashes and opens a report for one", async () => {
    api.openDeveloperProblemIssue.mockResolvedValue(undefined);
    api.getDeveloperProblems.mockResolvedValue([
      {
        id: "abc",
        title: "LatexDo closed unexpectedly",
        type: "crash",
        where: "app",
        count: 3,
        firstAt: "2026-12-20T10:00:00.000Z",
        lastAt: "2026-12-24T10:00:00.000Z",
        versions: ["2.0.0"],
        stack: "at save (main.js)",
      },
    ]);
    const panel = await openPanel();
    fireEvent.click(panel.getByRole("button", { name: "Problems" }));
    fireEvent.click(await panel.findByText("LatexDo closed unexpectedly"));
    expect(panel.getByText(/Crash, 3 times/)).toBeInTheDocument();
    expect(panel.getByText("at save (main.js)")).toBeInTheDocument();
    fireEvent.click(panel.getByText("Report on GitHub…"));
    expect(api.openDeveloperProblemIssue).toHaveBeenCalledWith("abc");
  });

  it("says so when nothing was recorded", async () => {
    api.getDeveloperProblems.mockResolvedValue([]);
    const panel = await openPanel();
    fireEvent.click(panel.getByRole("button", { name: "Problems" }));
    expect(await panel.findByText("No crashes or errors recorded.")).toBeVisible();
  });

  it("shows where a compile's time went, and earlier ones", async () => {
    const compile = {
      id: 2,
      at: 0,
      file: "main.tex",
      ok: true,
      ms: 2300,
      passes: [
        { tool: "pdflatex", ms: 900 },
        { tool: "pdflatex", ms: 800, reason: "References changed" },
      ],
      engine: "pdfTeX 1.40.26",
      documentClass: null,
      packages: [{ name: "amsmath", date: "2023-05-13", version: "2.17o" }],
      pages: 12,
      bytes: 44989,
      overfull: 4,
      unresolved: 1,
    };
    api.getDeveloperCompiles.mockResolvedValue([
      compile,
      { ...compile, id: 1, ok: false, ms: 400, pages: null, packages: [] },
    ]);
    const panel = await openPanel();
    fireEvent.click(panel.getByRole("button", { name: "Compile" }));
    expect(await panel.findByText("12 (45 KB)")).toBeInTheDocument();
    expect(panel.getByText("References changed")).toBeInTheDocument();
    expect(panel.getByText("2.17o")).toBeInTheDocument();
    fireEvent.click(panel.getByRole("button", { name: /failed, 400 ms/ }));
    expect(panel.getByText("Failed after")).toBeInTheDocument();
    expect(panel.queryByText("1 package")).not.toBeInTheDocument();
  });

  it("does not exist in the browser", () => {
    window.latexdo = { ...api, runtime: "browser" } as never;
    render(<DeveloperModeSettingsRow />);
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(api.getDeveloperState).not.toHaveBeenCalled();
  });
});
