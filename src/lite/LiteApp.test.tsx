import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import LiteApp from "./LiteApp";
import { switchLite } from "./lite";

vi.mock("./lite", () => ({ switchLite: vi.fn() }));
vi.mock("./LitePdf", () => ({ LitePdf: () => <p>the page</p> }));

const entry = (relativePath: string) => ({
  name: relativePath,
  path: `/paper/${relativePath}`,
  relativePath,
  type: "file" as const,
});
let disk: Record<string, string>;
let menu: (command: string) => void;
let developer: (state: { enabled: boolean }) => void;
const latexdo = {
  reopenLastProject: vi.fn(async () => ({
    id: "p",
    rootPath: "/paper",
    name: "Paper",
  })),
  openProject: vi.fn(async () => null),
  listProject: vi.fn(async () => [
    entry("main.tex"),
    entry("refs.bib"),
    entry("a.png"),
  ]),
  readFile: vi.fn(async (_: string, path: string) => disk[path]),
  writeFile: vi.fn(async (_: string, path: string, text: string) => {
    disk[path] = text;
  }),
  compile: vi.fn(),
  cancelCompile: vi.fn(),
  readPdf: vi.fn(async () => new Uint8Array([1])),
  closeCancelled: vi.fn(async () => undefined),
  getDeveloperState: vi.fn(async () => ({ enabled: true })),
  onDeveloperChanged: vi.fn((heard) => {
    developer = heard;
    return () => undefined;
  }),
  onOpenProjectMenu: vi.fn(() => () => undefined),
  onMenuCommand: vi.fn((heard) => {
    menu = heard;
    return () => undefined;
  }),
};

beforeEach(() => {
  vi.clearAllMocks();
  disk = { "main.tex": "one\ntwo\nthree", "refs.bib": "@book{a}" };
  vi.stubGlobal("latexdo", latexdo);
});
afterEach(() => vi.unstubAllGlobals());

const write = async (text: string) => {
  const area = await screen.findByRole("textbox", { name: "main.tex" });
  fireEvent.input(area, { target: { value: text } });
};

it("opens the last paper, saves it, and makes the PDF", async () => {
  latexdo.compile.mockResolvedValue({
    ok: true,
    pdfPath: "main.pdf",
    durationMs: 1200,
    output: "",
    diagnostics: [],
  });
  render(<LiteApp />);
  await write("new words");
  expect(screen.queryByText("a.png")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Make PDF" }));
  expect(await screen.findByText("the page")).toBeVisible();
  expect(disk["main.tex"]).toBe("new words");
  expect(latexdo.compile).toHaveBeenCalledWith({
    projectId: "p",
    rootFile: "main.tex",
    engine: "pdflatex",
  });
  expect(screen.getByRole("status")).toHaveTextContent("PDF ready in 1.2 s");
});

it("saves before another file is shown, and never over someone else's change", async () => {
  render(<LiteApp />);
  await write("mine");
  disk["main.tex"] = "theirs";
  vi.stubGlobal(
    "confirm",
    vi.fn(() => false),
  );
  fireEvent.click(screen.getByRole("button", { name: "refs.bib" }));
  await waitFor(() =>
    expect(screen.getByRole("status")).toHaveTextContent("main.tex was not saved."),
  );
  expect(disk["main.tex"]).toBe("theirs");
  expect(screen.getByRole("textbox", { name: "main.tex" })).toHaveValue("mine");
  vi.stubGlobal(
    "confirm",
    vi.fn(() => true),
  );
  fireEvent.click(screen.getByRole("button", { name: "refs.bib" }));
  expect(await screen.findByRole("textbox", { name: "refs.bib" })).toHaveValue(
    "@book{a}",
  );
  expect(disk["main.tex"]).toBe("mine");
});

it("goes to the line of a problem", async () => {
  latexdo.compile.mockResolvedValue({
    ok: false,
    durationMs: 1,
    output: "",
    diagnostics: [
      { severity: "error", file: "main.tex", line: 2, column: 1, message: "Oops" },
    ],
  });
  render(<LiteApp />);
  const area = (await screen.findByRole("textbox")) as HTMLTextAreaElement;
  act(() => menu("build.compile"));
  fireEvent.click(await screen.findByRole("button", { name: /main.tex:2 Oops/ }));
  await waitFor(() => expect(area.selectionStart).toBe(4));
  expect(area.selectionEnd).toBe(7);
});

it("goes back to the full app, saved, when Developer Mode is turned off", async () => {
  render(<LiteApp />);
  await write("kept");
  act(() => developer({ enabled: false }));
  await waitFor(() => expect(switchLite).toHaveBeenCalledWith(false));
  expect(disk["main.tex"]).toBe("kept");
});
