import React from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defaultAiConfig, type AiConfig } from "../features/ai/aiConfig";
import type { AgentContext, EditProposal } from "../features/ai/aiTools";
import type { UiMessage } from "../features/ai/useAiAgent";
import { forgetWaiting, getWaiting } from "../features/waiting/waiting";
import type { AiSidebarApi } from "./AiSidebar";

const agentMock = vi.hoisted(() => ({
  state: {
    messages: [] as UiMessage[],
    isRunning: false,
    status: "",
    send: vi.fn(),
    abort: vi.fn(),
    reset: vi.fn(),
    pendingApproval: null as EditProposal | null,
    resolveApproval: vi.fn(),
    proposeEdit: vi.fn(),
  },
}));

vi.mock("../features/ai/useAiAgent", () => ({
  useAiAgent: vi.fn(() => agentMock.state),
}));

import { AiSidebar } from "./AiSidebar";

const ctx: AgentContext = {
  projectName: () => "Paper",
  activeFilePath: () => "main.tex",
  listFiles: vi.fn().mockResolvedValue(["main.tex"]),
  readFile: vi.fn().mockResolvedValue("\\section{Intro}"),
  writeFile: vi.fn().mockResolvedValue(undefined),
  documentText: () => "\\section{Intro}",
  selection: () => ({ text: "Intro", hasSelection: true }),
  applyEdit: vi.fn().mockResolvedValue(undefined),
  compile: vi.fn().mockResolvedValue({ ok: true, log: "", diagnostics: [] }),
  runChecks: vi.fn().mockResolvedValue("ok"),
  insertCitation: vi.fn().mockResolvedValue(
    JSON.stringify({
      recommendation: { key: "smith2026", citation: "\\citep{smith2026}" },
    }),
  ),
  recommendCitations: vi
    .fn()
    .mockResolvedValue(
      JSON.stringify({ recommendations: [{ key: "smith2026", score: 0.5 }] }),
    ),
  requestApproval: vi.fn().mockResolvedValue(true),
};

type AiConfigOverrides = Omit<Partial<AiConfig>, "cloud" | "profile"> & {
  cloud?: Partial<AiConfig["cloud"]>;
  profile?: Partial<AiConfig["profile"]>;
};

function makeConfig(overrides: AiConfigOverrides = {}): AiConfig {
  return {
    ...defaultAiConfig,
    ...overrides,
    cloud: {
      ...defaultAiConfig.cloud,
      ...overrides.cloud,
    },
    profile: {
      ...defaultAiConfig.profile,
      ...overrides.profile,
    },
  };
}

/** As a person does: `@`, then the name in the list. */
function chooseWithAt(name: string) {
  const box = document.querySelector("textarea")!;
  fireEvent.change(box, { target: { value: "@" } });
  fireEvent.mouseDown(screen.getByRole("option", { name: new RegExp(`^${name}`) }));
  expect(screen.getByRole("button", { name })).toBeVisible();
  expect(box).toHaveValue("");
}

function resetAgent(overrides: Partial<typeof agentMock.state> = {}) {
  agentMock.state.messages = [];
  agentMock.state.isRunning = false;
  agentMock.state.status = "";
  agentMock.state.send = vi.fn().mockResolvedValue(undefined);
  agentMock.state.abort = vi.fn();
  agentMock.state.reset = vi.fn();
  agentMock.state.pendingApproval = null;
  agentMock.state.resolveApproval = vi.fn();
  agentMock.state.proposeEdit = vi.fn().mockResolvedValue(true);
  Object.assign(agentMock.state, overrides);
}

function renderSidebar(config = makeConfig(), isDesktop = true) {
  const onOpenSettings = vi.fn();
  const onToggleExpanded = vi.fn();
  render(
    <AiSidebar
      config={config}
      ctx={ctx}
      isDesktop={isDesktop}
      expanded={false}
      onToggleExpanded={onToggleExpanded}
      onOpenSettings={onOpenSettings}
    />,
  );
  return { onOpenSettings, onToggleExpanded };
}

function renderSidebarWithApi(config = makeConfig()) {
  const apiRef: React.MutableRefObject<AiSidebarApi | null> = { current: null };
  render(
    <AiSidebar
      config={config}
      ctx={ctx}
      isDesktop={true}
      expanded={false}
      onToggleExpanded={vi.fn()}
      onOpenSettings={vi.fn()}
      apiRef={apiRef}
    />,
  );
  return apiRef;
}

function typeInAiInput(value: string) {
  const input = screen.getByPlaceholderText(/Ask the AI/i) as HTMLTextAreaElement;
  fireEvent.change(input, { target: { value } });
  input.setSelectionRange(value.length, value.length);
  fireEvent.select(input);
  return input;
}

describe("AiSidebar", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetAgent();
    vi.mocked(ctx.listFiles).mockResolvedValue(["main.tex"]);
    Object.defineProperty(HTMLElement.prototype, "scrollTo", {
      configurable: true,
      value: vi.fn(),
    });
    vi.stubGlobal("requestAnimationFrame", (cb: (time: number) => void) => {
      cb(0);
      return 1;
    });
  });

  it("shows the empty setup state for unconfigured providers", () => {
    const { onOpenSettings } = renderSidebar(
      makeConfig({ provider: "cloud", cloud: { credentialConfigured: false } }),
    );

    expect(screen.getAllByText("Cloud · claude-opus-5-5")[0]).toBeVisible();
    expect(screen.getByRole("heading", { name: "Add your API key" })).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: "Add the key" }));
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
  });

  it("keeps dictation and typing available, and explains a send without an AI", () => {
    const { onOpenSettings } = renderSidebar(
      makeConfig({ provider: "cloud", cloud: { credentialConfigured: false } }),
    );

    expect(screen.getByRole("button", { name: "Start voice dictation" })).toBeEnabled();
    const input = screen.getByPlaceholderText("Ask the AI anything");
    fireEvent.change(input, { target: { value: "Fix my abstract" } });
    fireEvent.keyDown(input, { key: "Enter" });

    // Nothing is sent and nothing is lost: the text stays, with the reason.
    expect(input).toHaveValue("Fix my abstract");
    expect(screen.getByRole("status")).toHaveTextContent(
      /^Your message is saved here\. .* needs a key from your account/,
    );
    fireEvent.click(
      within(screen.getByRole("status")).getByRole("button", {
        name: "Add the key",
      }),
    );
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText(/Your message is saved here/)).not.toBeInTheDocument();
  });

  it("says in one step what an assistant still needs", () => {
    renderSidebar(makeConfig({ provider: "off" }));
    expect(
      screen.getByRole("heading", { name: "Set up your assistant" }),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "Choose an assistant" })).toBeVisible();
    cleanup();
    renderSidebar(makeConfig({ provider: "local", modelDownloaded: false }));
    expect(screen.getByRole("heading", { name: "One download left" })).toBeVisible();
  });

  it("talks about the library until told to stop", () => {
    const base = makeConfig({ provider: "ollama", ollamaModel: "llama" });
    const apiRef = renderSidebarWithApi({
      ...base,
      access: { ...base.access, bibliography: false },
    });
    act(() => apiRef.current!.startAbout("library"));
    expect(screen.getByText("About: your reference library")).toBeVisible();
    expect(screen.getByText("What should I read next?")).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Allow it in AI settings" }),
    ).toBeVisible();
    const input = screen.getByPlaceholderText(/code completion/);
    fireEvent.change(input, { target: { value: "Find papers" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(agentMock.state.send).toHaveBeenCalledWith(
      "About my reference library: Find papers",
      { displayText: "Find papers" },
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Stop talking about the library" }),
    );
    expect(screen.queryByText("About: your reference library")).toBeNull();
  });

  it("researches a question online when asked, and shows only the question", () => {
    renderSidebar(
      makeConfig({ provider: "cloud", cloud: { credentialConfigured: true } }),
    );
    chooseWithAt("Research");
    const input = screen.getByPlaceholderText("Ask a research question…");
    fireEvent.change(input, { target: { value: "Does sleep help memory?" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(agentMock.state.send).toHaveBeenCalledWith(
      expect.stringMatching(/search_research[\s\S]*Does sleep help memory\?$/),
      {
        displayText: "Does sleep help memory?",
        question: "Does sleep help memory?",
      },
    );
  });

  it("does a deep research, and says how long it takes until it is ready", () => {
    forgetWaiting();
    const config = makeConfig({
      provider: "cloud",
      cloud: { credentialConfigured: true },
    });
    const sidebar = () => (
      <AiSidebar
        config={config}
        ctx={ctx}
        isDesktop
        expanded={false}
        onToggleExpanded={vi.fn()}
        onOpenSettings={vi.fn()}
      />
    );
    const { rerender } = render(sidebar());
    const ask = () => {
      chooseWithAt("Deep research");
      const input = screen.getByPlaceholderText("What should the report answer?");
      fireEvent.change(input, { target: { value: "Does sleep help?" } });
      fireEvent.keyDown(input, { key: "Enter" });
    };
    const run = (part: Partial<typeof agentMock.state>) => {
      Object.assign(agentMock.state, part);
      rerender(sidebar());
    };
    ask();
    expect(agentMock.state.send).toHaveBeenCalledWith(
      expect.stringMatching(/deep research[\s\S]*Does sleep help\?$/),
      {
        displayText: "Does sleep help?",
        question: "Does sleep help?",
        deep: true,
      },
    );
    expect(getWaiting()[0]).toMatchObject({ state: "running", kind: "research" });
    // For that question only.
    expect(screen.queryByRole("button", { name: "Deep research" })).toBeNull();
    const answer = (text: string): UiMessage[] => [
      { id: "a", role: "assistant", text, activity: [] },
    ];
    run({ isRunning: true });
    run({ isRunning: false, messages: answer("The report.") });
    expect(getWaiting()[0]!.state).toBe("ready");

    // Stopped by the person: nothing waits. An error: it says so.
    forgetWaiting();
    ask();
    run({ isRunning: true });
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(agentMock.state.abort).toHaveBeenCalled();
    run({ isRunning: false });
    expect(getWaiting()).toEqual([]);
    ask();
    run({ isRunning: true });
    run({ isRunning: false, messages: answer("\u26A0\uFE0E No connection") });
    expect(getWaiting()[0]!.state).toBe("failed");
    forgetWaiting();
  });

  it("offers no online research when it is off in the settings", () => {
    renderSidebar(
      makeConfig({ access: { ...defaultAiConfig.access, onlineResearch: false } }),
    );
    fireEvent.change(screen.getByPlaceholderText(/Ask the AI/), {
      target: { value: "@" },
    });
    expect(screen.queryByRole("option", { name: /research/i })).toBeNull();
  });

  it("holds research as a tag in the box, and takes it away again", () => {
    renderSidebar(
      makeConfig({ provider: "cloud", cloud: { credentialConfigured: true } }),
    );
    const box = screen.getByPlaceholderText<HTMLTextAreaElement>(/Ask the AI/);
    fireEvent.change(box, { target: { value: "Sleep and memory @deep" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(box).toHaveValue("Sleep and memory ");
    expect(screen.getByRole("button", { name: "Deep research" })).toBeVisible();
    expect(screen.getByRole("button", { name: "All sources" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Remove Deep research" }));
    expect(screen.queryByRole("button", { name: "Deep research" })).toBeNull();
    expect(screen.queryByRole("button", { name: "All sources" })).toBeNull();

    fireEvent.change(box, { target: { value: "" } });
    chooseWithAt("Research");
    fireEvent.keyDown(box, { key: "Backspace" });
    expect(screen.queryByRole("button", { name: "Research" })).toBeNull();
  });

  it("explains desktop-only local setup in the browser", () => {
    renderSidebar(makeConfig({ provider: "local", modelDownloaded: true }), false);

    expect(screen.getAllByText("LatexDo AI Plus")[0]).toBeVisible();
    expect(
      screen.getByRole("heading", { name: "This model needs the desktop app" }),
    ).toBeVisible();
  });

  it("sends trimmed prompts and shows approval-required edit safety", () => {
    const config = makeConfig({
      provider: "ollama",
      ollamaModel: "qwen2.5-coder:3b",
    });
    const { onOpenSettings, onToggleExpanded } = renderSidebar(config);

    // Header label in a narrow panel, composer chip when expanded (CSS decides).
    expect(screen.getAllByText("Ollama · qwen2.5-coder:3b")).toHaveLength(2);
    expect(
      screen.getByRole("button", {
        name: "Model: Ollama · qwen2.5-coder:3b. Change model",
      }),
    ).toBeVisible();
    expect(
      screen.getByRole("heading", { name: "What are we writing today?" }),
    ).toBeVisible();
    expect(
      screen.getByRole("button", {
        name: "AI settings",
        description:
          /Private and secure.*never leave this computer.*asks before it changes any file/,
      }),
    ).toBeVisible();
    expect(screen.queryByText("Ask me to…")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "AI settings" }));
    expect(onOpenSettings).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTitle("Open the chat in a tab"));
    expect(onToggleExpanded).toHaveBeenCalledTimes(1);

    expect(screen.queryByTitle("New chat")).not.toBeInTheDocument();
    expect(screen.queryByTitle("Clear chat")).toBeNull();

    expect(
      screen.queryByRole("button", { name: /Autonomous/i }),
    ).not.toBeInTheDocument();

    const input = screen.getByPlaceholderText(/Ask the AI/i);
    fireEvent.change(input, {
      target: { value: "  Fix the compile errors  " },
    });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(agentMock.state.send).toHaveBeenCalledWith("Fix the compile errors");
    expect(input).toHaveValue("");
  });

  it("offers quick command suggestions and accepts them from the keyboard", () => {
    renderSidebar(
      makeConfig({
        provider: "ollama",
        ollamaModel: "qwen2.5-coder:3b",
      }),
    );

    const input = typeInAiInput("\\f");

    expect(screen.getByRole("listbox")).toBeVisible();
    expect(screen.getByText("Quick commands")).toBeVisible();
    expect(screen.getByRole("option", { name: /\\fix/i })).toBeVisible();

    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(input).toHaveValue("\\fix ");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("closes quick command suggestions with Escape or blur", () => {
    renderSidebar(
      makeConfig({
        provider: "ollama",
        ollamaModel: "qwen2.5-coder:3b",
      }),
    );

    const input = typeInAiInput("\\c");
    expect(screen.getByRole("listbox")).toBeVisible();

    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();

    typeInAiInput("\\r");
    expect(screen.getByRole("listbox")).toBeVisible();

    fireEvent.blur(input);
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("loads project file suggestions and accepts them with the mouse", async () => {
    vi.mocked(ctx.listFiles).mockResolvedValue([
      "main.tex",
      "sections/intro.tex",
      "refs/bibliography.bib",
    ]);
    renderSidebar(
      makeConfig({
        provider: "ollama",
        ollamaModel: "qwen2.5-coder:3b",
      }),
    );

    const input = typeInAiInput("@m");

    await waitFor(() => expect(ctx.listFiles).toHaveBeenCalledTimes(1));
    await Promise.resolve();
    typeInAiInput("@ma");

    expect(screen.getByRole("listbox")).toBeVisible();
    expect(screen.getByText("Add to your question")).toBeVisible();
    const mainOption = screen.getByRole("option", { name: /@main\.tex/i });

    fireEvent.mouseEnter(mainOption);
    expect(mainOption).toHaveAttribute("aria-selected", "true");

    fireEvent.mouseDown(mainOption);

    expect(input).toHaveValue("@main.tex ");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("keeps file suggestions closed when project files cannot be listed", async () => {
    vi.mocked(ctx.listFiles).mockRejectedValueOnce(new Error("No project"));
    renderSidebar(
      makeConfig({
        provider: "ollama",
        ollamaModel: "qwen2.5-coder:3b",
      }),
    );

    typeInAiInput("@m");

    await waitFor(() => expect(ctx.listFiles).toHaveBeenCalledTimes(1));
    await Promise.resolve();
    typeInAiInput("@ma");

    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("renders activity, running status, abort, and edit approval controls", () => {
    resetAgent({
      messages: [
        {
          id: "assistant-1",
          role: "assistant",
          text: "I found a problem.",
          activity: [
            { name: "read_file", ok: true, summary: "Read main.tex" },
            { name: "compile", ok: false, summary: "Compile failed" },
          ],
        },
      ],
      isRunning: true,
      status: "Waiting for your approval...",
      pendingApproval: {
        path: "main.tex",
        kind: "replace-selection",
        oldText: "old text",
        newText: "new text",
      },
    });

    renderSidebar(makeConfig({ provider: "local", modelDownloaded: true }));

    expect(screen.getByText("I found a problem.")).toBeVisible();
    expect(screen.getByText("read_file")).toBeVisible();
    expect(screen.getByText("compile")).toBeVisible();
    expect(screen.getByText("Waiting for your approval...")).toBeVisible();
    expect(screen.getByText(/Replace selection/)).toBeVisible();
    expect(screen.getByText("old text")).toBeVisible();
    expect(screen.getByText("new text")).toBeVisible();

    fireEvent.click(screen.getByTitle("Stop"));
    expect(agentMock.state.abort).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: /Approve/i }));
    fireEvent.click(screen.getByRole("button", { name: /Decline/i }));
    expect(agentMock.state.resolveApproval).toHaveBeenNthCalledWith(1, true);
    expect(agentMock.state.resolveApproval).toHaveBeenNthCalledWith(2, false);
  });

  it("shows only the lines that a change to a whole file touches", () => {
    const paper = (end: string) => `${"line\n".repeat(300)}${end}\n\\end{document}\n`;
    const pendingApproval = (newText: string) => ({
      path: "main.tex",
      kind: "replace-file" as const,
      oldText: paper("Old sentence."),
      newText,
    });
    resetAgent({ pendingApproval: pendingApproval(paper("New sentence.")) });
    renderSidebar(makeConfig({ provider: "local", modelDownloaded: true }));
    expect(screen.getByText("Change file · main.tex, line 301")).toBeVisible();
    expect(screen.getByText("Old sentence.")).toBeVisible();
    expect(screen.getByText("New sentence.")).toBeVisible();
    cleanup();
    resetAgent({
      pendingApproval: pendingApproval(
        paper("Old sentence.").replace("Old sentence.\n", ""),
      ),
    });
    renderSidebar(makeConfig({ provider: "local", modelDownloaded: true }));
    expect(screen.getByText("These lines are removed.")).toBeVisible();
  });

  it("labels reformulate proposals distinctly from agent edits", () => {
    resetAgent({
      pendingApproval: {
        path: "main.tex",
        kind: "replace-selection",
        oldText: "Original prose.",
        newText: "Refined prose.",
        source: "reformulate",
      },
    });

    renderSidebar(makeConfig({ provider: "local", modelDownloaded: true }));

    expect(screen.getByText(/Reformulate selection/)).toBeVisible();
    expect(screen.getByText("Original prose.")).toBeVisible();
    expect(screen.getByText("Refined prose.")).toBeVisible();
  });

  it("attaches a selection context via apiRef and sends it with the next message", async () => {
    resetAgent();
    const apiRef = renderSidebarWithApi(
      makeConfig({
        provider: "ollama",
        ollamaModel: "qwen2.5-coder:3b",
      }),
    );

    apiRef.current?.appendSelectionContext({
      type: "editor-selection",
      filePath: "main.tex",
      text: "The method reduces complexity from $O(n^2)$ to $O(n \\log n)$.",
      startLine: 42,
      endLine: 44,
    });

    expect(await screen.findByText(/Selection: main\.tex · lines 42–44/)).toBeVisible();
    expect(await screen.findByText(/The method reduces complexity/)).toBeVisible();

    const input = screen.getByPlaceholderText(/Ask about the selection/);
    fireEvent.change(input, { target: { value: "Explain this claim." } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(agentMock.state.send).toHaveBeenCalledTimes(1);
    const sent = agentMock.state.send.mock.calls[0][0];
    expect(sent).toContain("Selection from main.tex (lines 42–44)");
    expect(sent).toContain("$O(n^2)$");
    expect(sent).toContain("Explain this claim.");
  });

  it("removes the selection context chip without sending anything", async () => {
    const apiRef = renderSidebarWithApi(
      makeConfig({
        provider: "ollama",
        ollamaModel: "qwen2.5-coder:3b",
      }),
    );

    apiRef.current?.appendSelectionContext({
      type: "editor-selection",
      filePath: "main.tex",
      text: "Some prose.",
      startLine: 1,
      endLine: 2,
    });
    expect(await screen.findByText(/Selection: main\.tex/)).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: /Remove selection context/i }));
    await waitFor(() =>
      expect(screen.queryByText(/Selection: main\.tex/)).not.toBeInTheDocument(),
    );
    expect(agentMock.state.send).not.toHaveBeenCalled();
  });

  it("enables Send when only the selection is attached", async () => {
    const apiRef = renderSidebarWithApi(
      makeConfig({
        provider: "ollama",
        ollamaModel: "qwen2.5-coder:3b",
      }),
    );

    const sendButton = screen.getByTitle("Send") as HTMLButtonElement;
    expect(sendButton).toBeDisabled();

    apiRef.current?.appendSelectionContext({
      type: "editor-selection",
      filePath: "main.tex",
      text: "Selected.",
      startLine: 1,
      endLine: 2,
    });
    await waitFor(() => expect(screen.getByTitle("Send")).toBeEnabled());

    fireEvent.click(screen.getByTitle("Send"));
    expect(agentMock.state.send).toHaveBeenCalledTimes(1);
    expect(agentMock.state.send.mock.calls[0][0]).toContain("Selected.");
  });

  it("exposes proposeEdit through apiRef for reformulation approval", () => {
    resetAgent({
      proposeEdit: vi.fn(),
    });
    const apiRef = renderSidebarWithApi(
      makeConfig({
        provider: "ollama",
        ollamaModel: "qwen2.5-coder:3b",
      }),
    );

    expect(apiRef.current?.proposeEdit).toBeDefined();
    expect(typeof apiRef.current?.proposeEdit).toBe("function");
  });

  it("switches models from the chat's model menu, and says why some cannot be used", () => {
    const onSelectModel = vi.fn();
    const onOpenSettings = vi.fn();
    render(
      <AiSidebar
        config={makeConfig({
          provider: "cloud",
          cloud: {
            credentialConfigured: true,
            providerId: "anthropic",
            model: "claude-opus-5-5",
          },
        })}
        ctx={ctx}
        isDesktop
        expanded={false}
        onToggleExpanded={vi.fn()}
        onOpenSettings={onOpenSettings}
        onSelectModel={onSelectModel}
        modelOptions={[
          {
            id: "tier:latexdo-ai",
            group: "LatexDo AI · on this computer",
            label: "LatexDo AI",
            available: false,
            reason: "1.0 GB to download",
            download: true,
            active: false,
          },
          {
            id: "cloud:claude-opus-5-5",
            group: "Anthropic",
            label: "claude-opus-5-5",
            available: true,
            active: true,
          },
          {
            id: "cloud:claude-sonnet-5-5",
            group: "Anthropic",
            label: "claude-sonnet-5-5",
            available: true,
            active: false,
          },
        ]}
      />,
    );

    expect(
      screen.getByRole("button", { name: "AI settings", description: /sent only to/ }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: /Change model/ })[0]!);
    const menu = screen.getByRole("dialog", { name: "Choose a model" });
    expect(
      within(menu).getByRole("radio", { name: /claude-opus-5-5/ }),
    ).toHaveAttribute("aria-checked", "true");
    expect(within(menu).getByText("1.0 GB to download")).toBeVisible();

    fireEvent.click(within(menu).getByRole("radio", { name: /claude-sonnet-5-5/ }));
    expect(onSelectModel).toHaveBeenCalledWith("cloud:claude-sonnet-5-5");
    expect(
      screen.queryByRole("dialog", { name: "Choose a model" }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getAllByRole("button", { name: /Change model/ })[0]!);
    fireEvent.click(screen.getByRole("button", { name: "Manage models" }));
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
  });
});
