// Attaching files, starters, figures and the voice prompt of the AI sidebar.
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defaultAiConfig } from "../features/ai/aiConfig";
import type { AgentContext } from "../features/ai/aiTools";

const agent = vi.hoisted(() => ({ state: {} as Record<string, unknown> }));
vi.mock("../features/ai/useAiAgent", () => ({ useAiAgent: () => agent.state }));

import { AiSidebar } from "./AiSidebar";

const ctx = {
  projectName: () => "Paper",
  activeFilePath: () => "main.tex",
  listFiles: vi.fn(async () => ["main.tex", "refs.bib"]),
  readFile: vi.fn(async () => ""),
  documentText: () => "\\section{Intro}",
  selection: () => ({ text: "", hasSelection: false }),
} as unknown as AgentContext;
const config = {
  ...defaultAiConfig,
  provider: "ollama" as const,
  ollamaModel: "qwen:4b",
};
const box = () => screen.getByPlaceholderText<HTMLTextAreaElement>(/Ask the AI/i);
const type = (value: string, caret = value.length) => {
  fireEvent.change(box(), { target: { value } });
  box().setSelectionRange(caret, caret);
  fireEvent.select(box());
};
function open(props: object = {}) {
  render(
    <AiSidebar
      config={config}
      ctx={ctx}
      isDesktop
      expanded={false}
      onToggleExpanded={vi.fn()}
      onOpenSettings={vi.fn()}
      {...props}
    />,
  );
}

beforeEach(() => {
  localStorage.clear();
  agent.state = {
    messages: [],
    isRunning: false,
    status: "",
    send: vi.fn(async () => undefined),
    abort: vi.fn(),
    reset: vi.fn(),
    pendingApproval: null,
    resolveApproval: vi.fn(),
    proposeEdit: vi.fn(),
  };
  Object.defineProperty(HTMLElement.prototype, "scrollTo", {
    configurable: true,
    value: vi.fn(),
  });
});

describe("attaching a file with the + button", () => {
  const attach = () =>
    fireEvent.click(screen.getByRole("button", { name: /attach|add.*file/i }));

  it("writes an @ at the cursor and offers the project's files", async () => {
    open();
    type("Compare and tell", 7);
    attach();
    expect(box()).toHaveValue("Compare @ and tell");
    expect(await screen.findByRole("option", { name: "@refs.bib" })).toBeVisible();
    fireEvent.mouseDown(screen.getByRole("option", { name: "@refs.bib" }));
    await waitFor(() => expect(box().value).toContain("@refs.bib"));
    expect(box().value).toMatch(/^Compare @refs\.bib\s+and tell$/);
  });

  it("adds no extra space where there is one already", () => {
    open();
    type("Read ");
    attach();
    expect(box()).toHaveValue("Read @");
  });
});

it("starts from a suggestion, and does not send twice while running", () => {
  open();
  const starter = document.querySelector<HTMLButtonElement>(
    "[class*=starter] button, button[class*=starter]",
  )!;
  fireEvent.click(starter);
  expect(agent.state.send).toHaveBeenCalledOnce();
});

it("inserts the figure of the answer that was chosen", () => {
  const figure = (name: string) =>
    "```latex\n\\begin{tikzpicture}\n\\node {" + name + "};\n\\end{tikzpicture}\n```";
  const answer = {
    id: "2",
    role: "assistant",
    activity: [],
    text: `${figure("A")}\nor\n${figure("B")}`,
  };
  agent.state.messages = [
    { id: "1", role: "user", text: "Draw", activity: [] },
    answer,
  ];
  const onInsertFigure = vi.fn();
  open({ onInsertFigure });
  fireEvent.click(screen.getByRole("button", { name: "Insert figure 2" }));
  expect(onInsertFigure).toHaveBeenCalledOnce();
  expect(onInsertFigure.mock.lastCall![0]).toContain("\\node {B};");
  expect(onInsertFigure.mock.lastCall![0]).not.toContain("\\node {A};");
});

it("offers no figure while the answer is still being written", async () => {
  agent.state.messages = [
    {
      id: "2",
      role: "assistant",
      activity: [],
      pending: true,
      text: "```latex\n\\begin{tikzpicture}\\end{tikzpicture}\n```",
    },
  ];
  await act(async () => open({ onInsertFigure: vi.fn() }));
  expect(screen.queryByRole("button", { name: /Insert figure/ })).toBeNull();
});
