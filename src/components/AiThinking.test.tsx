import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { UiMessage } from "../features/ai/useAiAgent";
import { AiSources, AiThinking } from "./AiThinking";

const found = Array.from({ length: 6 }, (_, index) => ({
  title: `Paper ${index}`,
  url: `https://doi.org/10.1/${index}`,
  about: "Ada · 2024",
}));
const message = (change: Partial<UiMessage>): UiMessage => ({
  id: "m",
  role: "assistant",
  text: "",
  activity: [],
  ...change,
});
const searching = {
  id: "s",
  kind: "search" as const,
  subject: "sleep memory",
  why: "To find experiments.",
  startedAt: 0,
  sources: [
    { name: "OpenAlex", state: "answered" as const, count: 20 },
    { name: "arXiv", state: "failed" as const },
    { name: "HAL", state: "asking" as const },
  ],
};

it("shows where it searches and why, while it does", () => {
  render(<AiThinking message={message({ pending: true, steps: [searching] })} />);
  expect(screen.getByRole("status")).toHaveTextContent("Searching “sleep memory”");
  expect(screen.getByText("To find experiments.")).toBeVisible();
  const places = within(screen.getByRole("list", { name: "Where it looked" }));
  expect(places.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
    "OpenAlex20",
    "arXivno answer",
    "HAL",
  ]);
});

it("steps back once the answer is there, and opens again", () => {
  const onOpenExternal = vi.fn();
  render(
    <AiThinking
      message={message({
        text: "Yes.",
        steps: [{ ...searching, ms: 3000, ok: true, found, total: 90 }],
      })}
      onOpenExternal={onOpenExternal}
    />,
  );
  expect(screen.queryByText("To find experiments.")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "1 search · 6 sources · 3 s" }));
  fireEvent.click(screen.getByText("Paper 0"));
  expect(onOpenExternal).toHaveBeenCalledWith("https://doi.org/10.1/0");
  expect(screen.queryByText("Paper 5")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "2 more of 90 found" }));
  expect(screen.getByText("Paper 5")).toBeVisible();
});

it("lists only the papers the answer rests on", () => {
  render(
    <AiSources
      message={message({
        text: "It helps [1](https://doi.org/10.1/3).",
        steps: [{ ...searching, ms: 1, found }],
      })}
    />,
  );
  expect(screen.getAllByRole("listitem")).toHaveLength(1);
  expect(screen.getByText("Paper 3")).toBeVisible();
});

it("says so when a model keeps its thoughts to itself", () => {
  render(
    <AiThinking
      message={message({
        text: "Yes.",
        steps: [{ id: "t", kind: "think", startedAt: 0, ms: 4000 }],
      })}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Thought for 4 s" }));
  expect(screen.getByText("This model does not tell its thoughts.")).toBeVisible();
});
