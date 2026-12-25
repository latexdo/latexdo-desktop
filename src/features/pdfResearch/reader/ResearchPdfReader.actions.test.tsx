import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defaultAiConfig, type AiConfig } from "../../ai/aiConfig";
import type { AgentContext } from "../../ai/aiTools";
import type { ResearchDocument } from "../domain/ResearchDocument";
import { ResearchPdfReader } from "./ResearchPdfReader";

const agent = vi.hoisted(() => ({
  state: {
    messages: [] as unknown[],
    isRunning: false,
    status: "",
    send: vi.fn(),
    abort: vi.fn(),
    reset: vi.fn(),
  },
}));
vi.mock("../../ai/useAiAgent", () => ({ useAiAgent: () => agent.state }));
vi.mock("./pdfOutline", () => ({ loadPdfOutline: async () => [] }));
vi.mock("../../../PdfPreview", () => ({
  default: () => (
    <div className="pdf-page" data-page-number="1">
      <span data-testid="text">Attention is all you need.</span>
    </div>
  ),
}));

const paper: ResearchDocument = {
  id: "pdf:p:/paper.pdf",
  projectId: "p",
  name: "paper.pdf",
  source: { type: "project-file", fileId: "/paper.pdf", relativePath: "paper.pdf" },
  metadata: { title: "Attention Paper" },
  processing: { status: "rendering" },
  permissions: { canAnnotate: true, canExport: true },
};
const cloud: AiConfig = {
  ...defaultAiConfig,
  provider: "cloud",
  cloud: { ...defaultAiConfig.cloud, credentialConfigured: true },
};
const scrolled = vi.fn();

function open(config: AiConfig = cloud, isDesktop = true) {
  return render(
    <ResearchPdfReader
      document={paper}
      data={new Uint8Array([1])}
      scale={100}
      config={config}
      agentContext={{} as AgentContext}
      isDesktop={isDesktop}
      onOpenSettings={vi.fn()}
    />,
  );
}
/** Selects the passage as a person would; returns the toolbar that appears. */
async function select(overrides: object = {}, from?: Node) {
  const page = document.querySelector<HTMLElement>(".pdf-page")!;
  page.scrollIntoView = scrolled;
  page.getBoundingClientRect = () => new DOMRect(0, 0, 612, 792);
  const node = from ?? screen.getByTestId("text").firstChild!;
  const range = document.createRange();
  range.selectNodeContents(node);
  range.getClientRects = () =>
    [new DOMRect(120, 64, 200, 16)] as unknown as DOMRectList;
  vi.spyOn(window, "getSelection").mockReturnValue({
    rangeCount: 1,
    isCollapsed: false,
    getRangeAt: () => range,
    toString: () => "Attention is all you need.",
    removeAllRanges: vi.fn(),
    ...overrides,
  } as unknown as Selection);
  fireEvent.mouseUp(screen.getByTestId("text"));
  await new Promise((resolve) => setTimeout(resolve, 5));
  return waitFor(() => within(screen.getByRole("toolbar")));
}
const top = (name: string) =>
  within(screen.getByLabelText("Review tools")).getByRole("button", { name });

beforeEach(() => {
  vi.restoreAllMocks();
  scrolled.mockReset();
  window.localStorage.clear();
  Object.assign(agent.state, { messages: [], isRunning: false, status: "" });
  for (const key of ["send", "abort", "reset"] as const) agent.state[key] = vi.fn();
});

describe("asking about a passage", () => {
  it("explains it from the toolbar", async () => {
    open();
    fireEvent.click((await select()).getByRole("button", { name: "Explain" }));
    expect(agent.state.send).toHaveBeenCalledWith(
      expect.stringContaining("Attention is all you need."),
      { displayText: "Explain this passage" },
    );
    expect(screen.getByRole("tab", { name: /Ask AI/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("sends a typed question, or a default one, and empties the box", async () => {
    open();
    fireEvent.click((await select()).getByRole("button", { name: "Ask" }));
    const box = screen.getByPlaceholderText("Ask about this passage...");
    fireEvent.change(box, { target: { value: "  Is it proven? " } });
    const ask = document.querySelector<HTMLElement>(".research-question-box button")!;
    fireEvent.click(ask);
    expect(agent.state.send.mock.lastCall![1]).toEqual({
      displayText: "Is it proven?",
    });
    expect(box).toHaveValue("");
    fireEvent.click(ask);
    expect(agent.state.send.mock.lastCall![1]).toEqual({
      displayText: "Why does this matter?",
    });
  });

  it("goes back to the passage from its chip and an answer, and forgets it", async () => {
    agent.state.messages = [
      { id: "1", role: "user", text: "Why?" },
      { id: "2", role: "assistant", text: "", pending: true },
    ];
    open();
    fireEvent.click((await select()).getByRole("button", { name: "Ask" }));
    fireEvent.click(document.querySelector(".research-context-main")!);
    fireEvent.click(screen.getByRole("button", { name: "SOURCE_1 · p.1" }));
    expect(scrolled).toHaveBeenCalledTimes(2);
    expect(screen.getByText("…")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Remove PDF context" }));
    expect(document.querySelector(".research-context-chip")).toBeNull();
  });

  it.each([
    ["nothing chosen", { ...cloud, provider: "off" }, true, false],
    [
      "no key",
      { ...cloud, cloud: { ...cloud.cloud, credentialConfigured: false } },
      true,
      false,
    ],
    [
      "a local model that is missing",
      { ...cloud, provider: "local", modelDownloaded: false },
      true,
      false,
    ],
    [
      "a local model",
      { ...cloud, provider: "local", modelDownloaded: true },
      true,
      true,
    ],
    [
      "a local model in a browser",
      { ...cloud, provider: "local", modelDownloaded: true },
      false,
      false,
    ],
    ["Ollama", { ...cloud, provider: "ollama" }, true, true],
  ])("with %s", async (_name, config, isDesktop, ready) => {
    open(config as AiConfig, isDesktop);
    fireEvent.click((await select()).getByRole("button", { name: "Explain" }));
    expect(agent.state.send).toHaveBeenCalledTimes(ready ? 1 : 0);
    expect(screen.queryByText("The AI assistant is not set up yet.") === null).toBe(
      ready,
    );
  });
});

describe("marking a passage", () => {
  it("highlights and starts notes from the header; a note can be cancelled", async () => {
    open();
    await select();
    fireEvent.click(top("Highlight"));
    expect(screen.getByText(/Highlight · p\.1/)).toBeVisible();
    await select();
    fireEvent.click(top("Note"));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByText(/Note on p\.1/)).toBeNull();
    expect(screen.getAllByRole("article")).toHaveLength(1);
  });

  it("goes to an annotation from the list, and deletes it for good", async () => {
    const { unmount } = open();
    fireEvent.click((await select()).getByRole("button", { name: "Highlight" }));
    fireEvent.click(document.querySelector(".research-annotation-body")!);
    expect(scrolled).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Delete annotation" }));
    expect(screen.getByText(/^Select text in the paper/)).toBeVisible();
    unmount();
    open();
    expect(screen.getByText(/^Select text in the paper/)).toBeVisible();
  });
});

describe("the selection toolbar", () => {
  it("copies the passage with its source, and closes", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    open();
    fireEvent.click((await select()).getByRole("button", { name: "Copy" }));
    expect(writeText).toHaveBeenCalledWith(
      '"Attention is all you need."\n— Attention Paper, p. 1',
    );
    expect(screen.queryByRole("toolbar")).toBeNull();
    const toolbar = await select();
    // Pressing a button must not start a new selection underneath.
    const outside = vi.fn();
    document.addEventListener("mousedown", outside);
    fireEvent.mouseDown(screen.getByRole("toolbar"));
    fireEvent.mouseUp(screen.getByRole("toolbar"));
    expect(screen.getByRole("toolbar")).toBeVisible();
    document.removeEventListener("mousedown", outside);
    fireEvent.click(toolbar.getByRole("button", { name: "Close selection toolbar" }));
    expect(screen.queryByRole("toolbar")).toBeNull();
  });

  it("stays away without selected text in this PDF", async () => {
    open();
    const elsewhere = document.createElement("p");
    elsewhere.textContent = "Another window";
    document.body.append(elsewhere);
    vi.spyOn(window, "setTimeout").mockImplementation(((run: () => void) => {
      run();
      return 0;
    }) as unknown as typeof setTimeout);
    const attempt = (selection: unknown) => {
      vi.spyOn(window, "getSelection").mockReturnValue(selection as Selection);
      fireEvent.mouseUp(screen.getByTestId("text"));
      expect(screen.queryByRole("toolbar")).toBeNull();
    };
    const range = document.createRange();
    range.selectNodeContents(elsewhere);
    const base = { rangeCount: 1, isCollapsed: false, getRangeAt: () => range };
    attempt(null);
    attempt({ ...base, isCollapsed: true, toString: () => "" });
    attempt({ ...base, toString: () => "   " });
    attempt({ ...base, toString: () => "Another window" });
    elsewhere.remove();
  });
});

describe("the size of the paper", () => {
  it("zooms with the buttons and stays within limits", () => {
    open();
    const value = () => document.querySelector(".reader-zoom-value")!.textContent;
    const start = Number.parseInt(value()!, 10);
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(value()).toBe(`${start + 10}%`);
    for (let i = 0; i < 60; i += 1)
      fireEvent.click(screen.getByRole("button", { name: "Zoom out" }));
    expect(value()).toBe("30%");
  });

  it("zooms with a pinch or Ctrl and the wheel, inside the paper", () => {
    open();
    const value = () => document.querySelector(".reader-zoom-value")!.textContent;
    const start = Number.parseInt(value()!, 10);
    const surface = document.querySelector(".research-pdf-scroll")!;
    fireEvent.wheel(surface, { ctrlKey: true, deltaY: -40 });
    expect(value()).toBe(`${start + 10}%`);
    fireEvent.wheel(surface, { deltaY: -40 });
    expect(value()).toBe(`${start + 10}%`);
  });
});
