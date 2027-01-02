import { readingInstructions } from "../context/ResearchContextService";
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
const text = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock("../../paperAgents/pdfText", () => ({ readPdfText: text.read }));
vi.mock("../../ai/useAiAgent", () => ({ useAiAgent: () => agent.state }));
vi.mock("./pdfOutline", () => ({
  loadPdfOutline: async () => [],
  openPdf: async () => {
    throw new Error("no PDF");
  },
}));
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
  it("explains it with one more click", async () => {
    open();
    fireEvent.click((await select()).getByRole("button", { name: "Ask AI" }));
    expect(agent.state.send).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Explain this" }));
    expect(agent.state.send).toHaveBeenCalledWith(
      expect.stringContaining("Attention is all you need."),
      {
        displayText: "Explain this",
        reading: readingInstructions,
      },
    );
    expect(screen.getByRole("tab", { name: /Ask AI/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("sends a typed question, with Enter too, and empties the box", async () => {
    open();
    fireEvent.click((await select()).getByRole("button", { name: "Ask AI" }));
    const box = screen.getByLabelText("Your question");
    fireEvent.change(box, { target: { value: "  Is it proven? " } });
    const ask = document.querySelector<HTMLElement>(".research-question-box button")!;
    fireEvent.click(ask);
    expect(agent.state.send.mock.lastCall![1]).toEqual({
      displayText: "Is it proven?",
      reading: readingInstructions,
    });
    expect(box).toHaveValue("");
    expect(ask).toBeDisabled();
    fireEvent.change(box, { target: { value: "And why?" } });
    fireEvent.keyDown(box, { key: "Enter", shiftKey: true });
    expect(agent.state.send).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(box, { key: "Enter" });
    expect(agent.state.send.mock.lastCall![1]).toEqual({
      displayText: "And why?",
      reading: readingInstructions,
    });
  });

  it("goes back to the passage from its chip and an answer, and forgets it", async () => {
    agent.state.messages = [
      { id: "1", role: "user", text: "Why?" },
      { id: "2", role: "assistant", text: "", pending: true },
    ];
    open();
    fireEvent.click((await select()).getByRole("button", { name: "Ask AI" }));
    fireEvent.click(document.querySelector(".research-context-main")!);
    fireEvent.click(screen.getByRole("button", { name: "p. 1" }));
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
    fireEvent.click((await select()).getByRole("button", { name: "Ask AI" }));
    expect(screen.queryByRole("button", { name: "Explain this" }) !== null).toBe(ready);
    expect(screen.queryByText("Ask the AI about this paper") === null).toBe(ready);
  });
});

describe("asking about the whole paper", () => {
  const askTab = () => {
    fireEvent.click(top("Notes and review, 0 notes"));
    fireEvent.click(screen.getByRole("tab", { name: /Ask AI/ }));
  };

  it("answers from its text, and leads to the pages it names", async () => {
    text.read.mockResolvedValue({ pages: ["We listen.", "It rose to 74%."] });
    agent.state.messages = [];
    const view = open();
    askTab();
    fireEvent.click(screen.getByRole("button", { name: "How was it tested?" }));
    await waitFor(() => expect(agent.state.send).toHaveBeenCalledOnce());
    const [asked, options] = agent.state.send.mock.lastCall!;
    expect(asked).toBe("How was it tested?");
    expect(options.reading).toContain("[Page 2]\nIt rose to 74%.");
    view.unmount();
    agent.state.messages = [
      { id: "1", role: "assistant", text: "By listening (p. 1)." },
    ];
    open();
    askTab();
    document.querySelector<HTMLElement>(".pdf-page")!.scrollIntoView = scrolled;
    fireEvent.click(screen.getByRole("button", { name: "p. 1" }));
    expect(scrolled).toHaveBeenCalledOnce();
  });

  it("gives the question back when the paper cannot be read", async () => {
    text.read.mockResolvedValue({ pages: [""] });
    open();
    askTab();
    const box = screen.getByLabelText("Your question");
    fireEvent.change(box, { target: { value: "Why?" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(await screen.findByRole("alert")).toHaveTextContent(/may be a scan/);
    expect(box).toHaveValue("Why?");
    expect(agent.state.send).not.toHaveBeenCalled();
  });
});

describe("marking a passage", () => {
  it("writes a note beside the words, which can be cancelled", async () => {
    open();
    fireEvent.click((await select()).getByRole("button", { name: "Note" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("form")).toBeNull();
    fireEvent.click((await select()).getByRole("button", { name: "Note" }));
    fireEvent.change(screen.getByLabelText("Your comment"), {
      target: { value: "Prove it" },
    });
    fireEvent.keyDown(screen.getByLabelText("Your comment"), {
      key: "Enter",
      metaKey: true,
    });
    expect(screen.queryByRole("form")).toBeNull();
    // Reading goes on: the notes wait behind their button.
    expect(document.querySelector(".research-assistant")).not.toBeVisible();
    fireEvent.click(top("Notes and review, 1 note"));
    expect(screen.getByText("Prove it")).toBeVisible();
  });

  it("goes to an annotation from the list, and deletes it for good", async () => {
    const { unmount } = open();
    fireEvent.click((await select()).getByRole("button", { name: "Highlight" }));
    fireEvent.click(top("Notes and review, 1 note"));
    fireEvent.click(document.querySelector(".research-annotation-body")!);
    expect(scrolled).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Delete annotation" }));
    expect(screen.getByText("Select text to write a note")).toBeVisible();
    unmount();
    open();
    fireEvent.click(top("Notes and review, 0 notes"));
    expect(screen.getByText("Select text to write a note")).toBeVisible();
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
    await select();
    // Pressing a button must not start a new selection underneath.
    const outside = vi.fn();
    document.addEventListener("mousedown", outside);
    fireEvent.mouseDown(screen.getByRole("toolbar"));
    fireEvent.mouseUp(screen.getByRole("toolbar"));
    expect(screen.getByRole("toolbar")).toBeVisible();
    document.removeEventListener("mousedown", outside);
    fireEvent.keyUp(screen.getByTestId("text"), { key: "Escape" });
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
  const value = () =>
    Number.parseInt(document.querySelector(".reader-zoom-value")!.textContent!, 10);

  it("glides to the next step, adds up quick presses and stays within limits", async () => {
    open();
    const press = (name: string) =>
      fireEvent.click(screen.getByRole("button", { name }));
    press("Zoom in");
    press("Zoom in");
    await waitFor(() => expect(value()).toBe(120));
    for (let i = 0; i < 60; i += 1) press("Zoom out");
    await waitFor(() => expect(value()).toBe(30));
  });

  it("follows a pinch, or Ctrl and the wheel, but not scrolling", async () => {
    open();
    const surface = document.querySelector(".research-pdf-scroll")!;
    // fireEvent answers false when the page was kept from scrolling.
    expect(fireEvent.wheel(surface, { ctrlKey: true, deltaY: -4 })).toBe(false);
    expect(fireEvent.wheel(surface, { ctrlKey: true, deltaY: -4 })).toBe(false);
    await waitFor(() => expect(value()).toBe(108));
    expect(fireEvent.wheel(surface, { deltaY: -40 })).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(value()).toBe(108);
  });
});
